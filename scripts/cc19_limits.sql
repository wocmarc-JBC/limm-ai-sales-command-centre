-- Roll back this entire exercise. No paid calls or messages. Run only against disabled staging.
do $$
declare s cc19.runtime%rowtype; k record;
begin
 select * into strict s from cc19.runtime where id;
 if s.enabled or s.activated_at is not null then raise exception 'disabled staging only'; end if;
 update cc19.runtime set staging=true where id;
 if has_function_privilege('authenticated','public.cc19_claim_trial()','execute')
 or has_function_privilege('anon','public.cc19_pause_ai()','execute')
 or has_function_privilege('service_role','cc19.reserve_inner(uuid,text)','execute')
 or has_function_privilege('service_role','cc19.todo_inner()','execute')
 or not has_function_privilege('service_role','public.cc19_claim_trial()','execute') then raise exception 'privilege';end if;
 select * into strict k from cc19.cases where lane not in ('hold','closed') limit 1;
 update cc19.runtime set trial_used_at=null, trial_until=null, ai_paused=true;
 if public.cc19_claim_trial() or public.cc19_reserve(k.id,k.version) or public.cc19_todo()<>'[]'::jsonb then raise exception 'unfunded'; end if;
 update cc19.runtime set trial_until=now()+interval '50 minutes';
 if public.cc19_claim_trial() then raise exception 'unbounded';end if;
 update cc19.runtime set trial_until=now()+interval '8 minutes';
 if not public.cc19_claim_trial() or public.cc19_claim_trial() then raise exception 'not one time'; end if;
 update cc19.runtime set trial_until=now()+interval '8 minutes';
 if public.cc19_claim_trial() then raise exception 'cooldown'; end if;
 update cc19.runtime set ai_paused=false;
 if not public.cc19_pause_ai() then raise exception 'pause call';end if;
 if (select not ai_paused or trial_until is not null from cc19.runtime) then raise exception 'pause';end if;
 -- Prove stale evidence blocks activation even with a passing aggregate.
 update cc19.plans set version='deliberately-stale' where lead_id=k.id;
 begin
   update cc19.runtime set enabled=true,staging=false,ai_paused=false,score=9.2,activated_at=now();
   raise exception 'unexpected activation';
 exception when raise_exception then if sqlerrm<>'release evidence incomplete' then raise;end if; end;
 begin
   update cc19.plans set material=jsonb_set(material,'{grade}','8'::jsonb) where lead_id=(select lead_id from cc19.plans limit 1);
   raise exception 'unsafe review accepted';
 exception when check_violation then null; end;
end $$;
select true as guard_passed;
