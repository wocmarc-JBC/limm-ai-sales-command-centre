-- Private integration exercise. Always execute in a rollback transaction.
set local jit=off;
set local timezone='UTC';
do $$
declare own uuid; k record; h record; lead uuid; n integer; body jsonb; old integer; snapshot record; v text;
begin
 if exists(select from cc19.runtime where enabled) then raise exception 'staging only'; end if;
 if has_function_privilege('anon','public.cc19_board()','execute') or has_function_privilege('authenticated','public.cc19_input(uuid)','execute')
 or has_function_privilege('authenticated','public.cc19_store(jsonb)','execute') or has_function_privilege('authenticated','cc19.receive(uuid,uuid,integer,text,text,timestamptz)','execute')
 or has_function_privilege('service_role','public.cc19_record(uuid,text,integer,text,text)','execute')
 or has_table_privilege('authenticated','cc19.plans','SELECT') or has_table_privilege('anon','cc19.mail','SELECT')
 then raise exception 'role privilege';end if;
 select p.id into strict own from public.profiles p join public.company_memberships m on m.profile_id=p.id join public.companies c on c.id=m.company_id where c.slug='limm-works' and p.role='boss' and p.active and m.status='ACTIVE' limit 1;
 perform set_config('request.jwt.claim.sub',own::text,true);
 if public.cc19_board() is not null or public.cc19_todo()<>'[]'::jsonb then raise exception 'deactivated exposure';end if;
 select * into strict snapshot from cc19.calendar;
 if cc19.refresh(now(),now()+interval '2 days',array[snapshot.sources[1]],'[]','{}') or cc19.refresh(now()-interval '1 day',now()+interval '2 days',snapshot.sources,'[]','{}')
 or cc19.refresh(now(),now()+interval '2 days',snapshot.sources,'[["2030-10-01","2029-10-01"]]','{}') then raise exception 'invalid coverage accepted'; end if;
 -- After the budget migration this positive test requires the genuine complete set and a recent trial.
 if to_regprocedure('cc19.claim_trial()') is not null then
   execute 'update cc19.runtime set enabled=true,staging=false,ai_paused=false,score=9.1,activated_at=now() where id=true';
 else
   update cc19.runtime set enabled=true,staging=false,score=9.1,activated_at=now() where id=true;
 end if;
 perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
 begin perform public.cc19_board(); raise exception 'unauthorized read'; exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claim.sub',own::text,true);
 body:=public.cc19_board();
 if jsonb_array_length(body->'items')<>(select count(*) from cc19.cases) or body->'rules'->>'zone'<>'Asia/Singapore' or body::text like '%storage_path%' or body::text like '%provider_message_id%' then raise exception 'bad board';end if;
 update cc19.calendar set checked=now()-interval '2 hours 10 minutes' where id;
 if (public.cc19_board()->'calendar') is distinct from 'null'::jsonb then raise exception 'stale calendar used';end if;
 if not cc19.refresh(now(),now()+interval '7 days',snapshot.sources,'[]','{}') then raise exception 'good calendar lost';end if;
 select * into strict k from cc19.cases where lane='hold' limit 1;
 if public.cc19_input(k.id)<>'[]'::jsonb or public.cc19_reserve(k.id,k.version) then raise exception 'sender hold';end if;
 begin perform public.cc19_record(k.id,k.version,k.rev,'declined','client'); raise exception 'hold updated';exception when serialization_failure then null; end;
 select * into strict k from cc19.cases where lane='watch' order by activity desc limit 1;
 select count(*) into old from public.audit_logs where entity_id=k.id::text and action='cc19_outcome';
 begin perform public.cc19_record(k.id,k.version,k.rev,'other_builder','unverified');raise exception 'invented loss';exception when raise_exception then if sqlerrm<>'invalid evidence' then raise;end if;end;
 n:=public.cc19_record(k.id,k.version,k.rev,'no_reply','unverified');
 if n<>k.rev+1 or not exists(select from cc19.cases where id=k.id and lane='closed' and outcome='no_reply' and not finished) then raise exception 'silence status';end if;
 begin perform public.cc19_record(k.id,k.version,k.rev,'declined','client'); raise exception 'stale decision accepted';exception when serialization_failure then null;end;
 n:=public.cc19_record(k.id,k.version,n,'reopened','staff');
 if n<>k.rev+2 or not exists(select from cc19.cases where id=k.id and lane='watch' and outcome='reopened') then raise exception 'reopen'; end if;
 if (select count(*) from public.audit_logs where entity_id=k.id::text and action='cc19_outcome')<>old+2 then raise exception 'audit';end if;
 update cc19.plans set version='test-version-expired' where lead_id=k.id;
 if not public.cc19_reserve(k.id,k.version) or public.cc19_reserve(k.id,k.version) then raise exception 'duplicate review';end if;
 if public.cc19_store(jsonb_build_array(jsonb_build_object('id',k.id,'version','expired','material',jsonb_build_object('next','stale version','lines','[]'::jsonb))))<>0 then raise exception 'stale result';end if;
 select * into strict h from cc19.mail where state='failed' order by created_at desc limit 1;
 v:='synthetic_mail_'||left(gen_random_uuid()::text,8);
 if cc19.receive(h.id,h.lead_id,h.attempt_count+1,v,'backup',now()) or cc19.receive(h.id,h.lead_id,h.attempt_count,v,'primary',now())
 or cc19.receive(h.id,h.lead_id,h.attempt_count,v,'backup',h.created_at-interval '1 hour') or cc19.receive(h.id,gen_random_uuid(),h.attempt_count,v,'backup',now()) then raise exception 'false receipt';end if;
 if not cc19.receive(h.id,h.lead_id,h.attempt_count,v,'backup',now()) or not cc19.receive(h.id,h.lead_id,h.attempt_count,v,'backup',now())
 then raise exception 'receipt insert';end if;
 if (select count(*) from cc19.receipts where message_id=v)<>1 then raise exception 'receipt dedupe';end if;
 if not exists(select from cc19.mail where id=h.id and state='received' and status=h.status and route='backup') then raise exception 'truth lost';end if;
 if exists(select from cc19.cases c left join cc18.base b on c.id=b.id where (not b.visible or b.is_test) or (c.restricted and c.lane<>'hold')) then raise exception 'leakage';end if;
end $$;
select true as integrity_passed;
