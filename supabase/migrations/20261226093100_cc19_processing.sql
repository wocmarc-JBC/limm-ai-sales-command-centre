-- Server side reservations prevent concurrent analysis of a single evidence version.
create table cc19.runs(lead_id uuid primary key references public.leads on delete cascade,version text not null,started timestamptz not null);
alter table cc19.runs enable row level security;
create policy private_runs on cc19.runs as restrictive for all to anon,authenticated using(false) with check(false);
revoke all on cc19.runs from public,anon,authenticated,service_role;
create function cc19.reserve(target uuid, stamp text) returns boolean language sql security definer
 set search_path='' set timezone='UTC' set jit=off as $$
 with fresh as (
 insert into cc19.runs as r(lead_id,version,started)
 select c.id,c.version,now() from cc19.cases c
 where c.id=target and c.version=stamp and c.lane not in ('closed','hold')
 and exists(select from cc19.runtime where enabled) and exists(select from cc18.runtime where enabled)
 and not exists(select from cc19.plans p where p.lead_id=c.id and p.version=c.version)
 on conflict(lead_id) do update set started=now(), version=excluded.version
 where r.version<>excluded.version or r.started<now()-interval '10 minutes' returning lead_id)
 select exists(select from fresh)
$$;
create function public.cc19_reserve(target uuid,stamp text) returns boolean language sql security invoker set search_path='' as $$select cc19.reserve(target,stamp)$$;
revoke all on function cc19.reserve(uuid,text),public.cc19_reserve(uuid,text) from public,anon,authenticated,service_role;
grant execute on function cc19.reserve(uuid,text),public.cc19_reserve(uuid,text) to service_role;
-- Isolate active handoffs from historical failures. A flag change cannot erase a delivery failure.
create view cc19.pending as
 select m.id,m.lead_id,m.state,m.created_at,m.sent_at,m.marker,
 case when m.state='failed' then 'recover' when m.state='unverified' then 'verify' else 'check' end as action
 from cc19.mail m cross join cc19.runtime r
 where r.enabled and m.created_at>=r.activated_at and m.state<>'received'
 and m.created_at<=now()-interval '2 minutes';
revoke all on cc19.pending from public,anon,authenticated,service_role;
