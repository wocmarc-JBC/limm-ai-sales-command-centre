-- Run in a rollback transaction after inserting isolated, verified test evidence.
-- Uses the existing active owner for the scoped RPC checks, no profile writes.
set local jit=off;
do $$
declare lead uuid; current_task record; saved jsonb; proof jsonb; key text; other uuid:=gen_random_uuid();
 who uuid; original_count integer; fresh record; event record; ev record;
begin
 if has_function_privilege('anon','public.cc18_board()','execute') or has_function_privilege('anon','public.cc18_change(uuid,text,bigint,text,text)','execute')
 or has_table_privilege('authenticated','cc18.work','select') or has_table_privilege('authenticated','cc18.signals','insert')
 or has_function_privilege('authenticated','cc18.observe(uuid,text,text,text,timestamptz,text,timestamptz)','execute')
 or has_function_privilege('service_role','public.cc18_board()','execute') then raise exception 'unsafe grants'; end if;
 if exists(select from cc18.queue where nullif(btrim(owner_name),'') is null or due_at is null or not visible or (restricted and reason<>'verify_route')) then raise exception 'unowned or ineligible';end if;
 if exists(select from cc18.queue group by id having count(*)>1) then raise exception 'duplicate tasks'; end if;
 if (select count(*) from cc18.decisions)<>(select count(*) from cc18.base) then raise exception 'scope changed';end if;
 perform set_config('request.jwt.claim.sub',other::text,true);
 begin perform public.cc18_board(); raise exception 'foreign profile'; exception when insufficient_privilege then null; end;
 select p.id into strict who from public.profiles p join public.company_memberships m on p.id=m.profile_id join public.companies c on c.id=m.company_id where c.slug='limm-works' and m.role='OWNER' and m.status='ACTIVE' and p.active limit 1;
 perform set_config('request.jwt.claim.sub',who::text,true);
 select * into strict current_task from cc18.queue where reason='client_chasing' and revision=0 limit 1;
 lead:=current_task.id;
 select count(*) into original_count from public.audit_logs where entity_id=lead::text and action like 'cc18_%';
 if not exists(select from jsonb_array_elements(public.cc18_board()->'items') j where j->>'id'=lead::text and j->>'reason'='client_chasing') then raise exception 'missing from UI'; end if;
 begin perform public.cc18_change(other,current_task.fingerprint,0,'close','handled'); raise exception 'foreign id';exception when serialization_failure then null;end;
 begin perform public.cc18_change(lead,current_task.fingerprint,0,'assign',' '); raise exception 'accepted bad owner';exception when raise_exception then if sqlerrm<>'invalid owner' then raise; end if;end;
 begin perform public.cc18_change(lead,current_task.fingerprint,0,'deadline','2020-01-01T11:00:00+08');raise exception 'accepted old date';exception when raise_exception then if sqlerrm<>'invalid date' then raise; end if;end;
 saved:=public.cc18_change(lead,current_task.fingerprint,0,'assign','Test Owner');
 if saved->>'revision'<>'1' or not exists(select from cc18.queue where id=lead and owner_name='Test Owner') then raise exception 'owner';end if;
 begin perform public.cc18_change(lead,current_task.fingerprint,0,'close','handled'); raise exception 'stale edit'; exception when serialization_failure then null;end;
 perform public.cc18_change(lead,current_task.fingerprint,1,'deadline',(now()+interval '1 hour')::text);
 if not exists(select from cc18.queue where id=lead and due_at=now()+interval '1 hour' and tier='soon') then raise exception 'deadline';end if;
 select tag into strict key from cc18.alerts where id=lead;
 if not cc18.ack(lead,key) then raise exception 'missing alert';end if;
 if cc18.ack(lead,key) or exists(select from cc18.alerts where id=lead) then raise exception 'duplicate alert';end if;
 perform public.cc18_change(lead,current_task.fingerprint,2,'close','handled');
 if not exists(select from cc18.queue where id=lead and tier='closed') then raise exception 'close';end if;
 perform public.cc18_change(lead,current_task.fingerprint,3,'reopen','');
 if not exists(select from cc18.queue where id=lead and tier='overdue' and result is null) then raise exception 'reopen';end if;
 perform public.cc18_change(lead,current_task.fingerprint,4,'close','no_action');
 if (select count(*) from public.audit_logs where entity_id=lead::text and action like 'cc18_%')<>original_count+5 then raise exception 'audit mismatch';end if;
 select * into strict event from cc18.turns where lead_id=lead and direction='inbound' order by at desc limit 1;
 if not cc18.observe(lead,'quality',event.id::text,'missed_question',event.at,'') then raise exception 'no internal review'; end if;
 if cc18.observe(lead,'quality',event.id::text,'missed_question',event.at,'') then raise exception 'duplicate review'; end if;
 select * into strict fresh from cc18.queue where id=lead;
 if fresh.result is not null or fresh.owner_name<>'Test Owner' or fresh.fingerprint=current_task.fingerprint then raise exception 'new evidence failed to reopen';end if;
 if cc18.observe(lead,'gmail','unmatched18','quote_sent',now(),'wrong') or cc18.observe(other,'gmail','unknown18','client_email',now(),'wrong') then raise exception 'bad anchor';end if;
 if not exists(select from cc18.queue where reason='check_issuer' and visited is not null and quoted is null and not won and paid=0) then raise exception 'partner isolation'; end if;
 if exists(select from cc18.decisions where booked is not null and visited is not null and visible) then raise exception 'booking inflated a visit';end if;
 if not exists(select from cc18.decisions where reason='quote_promise' and promised_by is not null and waiting) then raise exception 'acknowledgement lost quote promise'; end if;
 update cc18.runtime set enabled=false where id=true and enabled;
 begin perform public.cc18_board();raise exception 'switch ignored';exception when insufficient_privilege then null;end;
end $$;
select true as integrity_passed;
