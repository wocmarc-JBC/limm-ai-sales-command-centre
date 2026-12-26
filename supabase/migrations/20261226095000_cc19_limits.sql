-- Standing spend guard. Staging always starts closed. Only a database owner can
-- authorize a single evaluation window or clear the internal AI pause.
alter table cc19.runtime
  add column ai_paused boolean not null default true,
  add column trial_until timestamptz,
  add column trial_used_at timestamptz;

create function cc19.claim_trial() returns boolean language sql security definer
 set search_path='' as $$
 with attempt as (
   update cc19.runtime set trial_used_at=now(), trial_until=null
   where id and not enabled and staging and trial_until>now()
     and trial_until<=now()+interval '30 minutes'
     and (trial_used_at is null or trial_used_at<now()-interval '30 minutes')
     and exists(select from cc18.runtime where enabled)
   returning id
 ) select exists(select from attempt)
$$;
create function public.cc19_claim_trial() returns boolean language sql security invoker
 set search_path='' as $$select cc19.claim_trial()$$;

create function cc19.pause_ai() returns boolean language sql security definer set search_path='' as $$
 with off_switch as (
   update cc19.runtime set ai_paused=true,trial_until=null where id returning id
 ) select exists(select from off_switch)
$$;
create function public.cc19_pause_ai() returns boolean language sql security invoker
 set search_path='' as $$select cc19.pause_ai()$$;

create or replace function cc19.health() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('enabled',r.enabled,'approved',coalesce(r.score>=9,false),'ai_paused',r.ai_paused,
 'calendar',exists(select from cc19.calendar where checked>now()-interval '2 hours' and sources=cc19.sources() and until_at>now()+interval '1 day'),
 'desk',exists(select from cc18.runtime where enabled)) from cc19.runtime r
$$;

-- The public wrappers already call these functions. Keep the original eligibility,
-- version and duplicate rules inside them. Do not let service calls lift a pause.
alter function cc19.reserve(uuid,text) rename to reserve_inner;
alter function cc19.todo() rename to todo_inner;
revoke execute on function cc19.reserve_inner(uuid,text),cc19.todo_inner() from public,anon,authenticated,service_role;
create function cc19.reserve(target uuid, stamp text) returns boolean language plpgsql security definer
 set search_path='' set timezone='UTC' set jit=off as $$
begin
 if not exists(select from cc19.runtime where enabled and not ai_paused) then return false;end if;
 return cc19.reserve_inner(target,stamp);
end $$;
create function cc19.todo() returns jsonb language plpgsql stable security definer set search_path='' set jit=off set timezone='UTC' as $$
begin
 if not exists(select from cc19.runtime where enabled and not ai_paused) then return '[]'::jsonb;end if;
 return cc19.todo_inner();
end $$;
create or replace function public.cc19_reserve(target uuid,stamp text) returns boolean language sql security invoker set search_path='' as $$select cc19.reserve(target,stamp)$$;
create or replace function public.cc19_todo() returns jsonb language sql stable security invoker set search_path='' as $$select cc19.todo()$$;
revoke execute on function cc19.reserve(uuid,text),cc19.todo(),cc19.claim_trial(),cc19.pause_ai(),public.cc19_claim_trial(),public.cc19_pause_ai() from public,anon,authenticated,service_role;
grant execute on function cc19.reserve(uuid,text),cc19.todo(),cc19.claim_trial(),cc19.pause_ai(),public.cc19_claim_trial(),public.cc19_pause_ai() to service_role;

-- Release is blocked if even one eligible record is missing a current accepted plan.
alter table cc19.plans add constraint reviewed_grade check (
  coalesce(jsonb_typeof(material->'grade')='number' and material->>'grade' in ('9','10'),false)
);
create function cc19.guard_activation() returns trigger language plpgsql
 set search_path='' set jit=off set timezone='UTC' as $$
begin
 if new.enabled and not old.enabled then
   if new.ai_paused or new.trial_until is not null or new.trial_used_at is null
      or new.trial_used_at<now()-interval '60 minutes'
      or not exists(select from cc18.runtime where enabled)
      or not exists(select from cc19.calendar where sources=cc19.sources() and checked>now()-interval '2 hours' and until_at>now()+interval '1 day')
      or not exists(select from cc19.cases where lane not in ('closed','hold'))
      or exists(select from cc19.cases c where c.lane not in ('closed','hold')
       and not exists(select from cc19.plans p where p.lead_id=c.id and p.version=c.version and p.material->>'grade' in ('9','10')))
   then raise exception 'release evidence incomplete'; end if;
 end if;
 return new;
end $$;
revoke execute on function cc19.guard_activation() from public,anon,authenticated,service_role;
create trigger cc19_activation before update of enabled on cc19.runtime for each row execute function cc19.guard_activation();

-- Close the previous unrestricted staging path unless a database owner explicitly opens it.
update cc19.runtime set staging=false where id and not enabled and activated_at is null;
