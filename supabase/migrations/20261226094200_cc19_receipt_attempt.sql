-- A cooldown key can be reserved again. Keep each verified attempt distinct.
alter table cc19.receipts add column attempt integer not null default 1 check(attempt>0);
alter table cc19.receipts drop constraint receipts_pkey;
alter table cc19.receipts add primary key(event_id,attempt);
create or replace view cc19.mail as
select h.id,h.lead_id,h.company_id,h.status,h.error_code,h.last_triggered_at as created_at,h.sent_at,h.provider_message_id,
 r.route,r.arrived, case when r.event_id is not null then 'received'
 when h.status='sent' then 'unverified' when h.status in ('delivery_failed','provider_not_configured','disabled') then 'failed' else 'pending' end as state,
 'LIMM CC backup '||left(h.lead_id::text,8)||' '||left(h.id::text,8)||case when h.attempt_count=1 then '' else ' A'||h.attempt_count::text end as marker,h.attempt_count
from public.human_handoff_events h join cc18.base l on (l.id,l.company_id)=(h.lead_id,h.company_id)
left join cc19.receipts r on (r.event_id,r.lead_id,r.attempt)=(h.id,h.lead_id,h.attempt_count)
where l.visible;
drop function cc19.receive(uuid,uuid,text,text,timestamptz);
create function cc19.receive(event uuid,lead uuid,expected integer,msg text,via text,at_time timestamptz) returns boolean
language plpgsql set search_path='' as $$
declare m record;
begin
 select * into m from cc19.mail where id=event and lead_id=lead and attempt_count=expected;
 if not found or at_time is null or at_time<m.created_at-interval '1 minute' or at_time>now()+interval '2 minutes'
 or (via='primary' and (m.status<>'sent' or m.sent_at is null or at_time<m.sent_at-interval '1 minute'))
 then return false; end if;
 insert into cc19.receipts(event_id,lead_id,attempt,message_id,route,arrived) values(event,lead,expected,msg,via,at_time)
 on conflict do nothing;
 if found then
 insert into public.audit_logs(company_id,action,entity_type,entity_id,summary,metadata)
 values(m.company_id,'cc19_receipt','handoff',event::text,'Owner mailbox receipt verified',jsonb_build_object('route',via,'attempt',expected));
 end if;
 return exists(select from cc19.receipts where event_id=event and attempt=expected and message_id=msg and lead_id=lead and route=via);
end $$;
revoke all on function cc19.receive(uuid,uuid,integer,text,text,timestamptz) from public,anon,authenticated,service_role;
create or replace view cc19.pending as
select m.id,m.lead_id,m.state,m.created_at,m.sent_at,m.marker,
 case when m.state='failed' then 'recover' when m.state='unverified' then 'verify' else 'check' end as action,m.attempt_count
 from cc19.mail m cross join cc19.runtime r
 where r.enabled and m.created_at>=r.activated_at and m.state<>'received'
 and m.created_at<=now()-interval '2 minutes';

-- Priority, bounded background review. Manual refresh uses the same reservation and evidence checks.
create function cc19.todo() returns jsonb language sql stable security definer set jit=off set timezone='UTC' set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(queue)),'[]'::jsonb) from (
 select c.id,c.version from cc19.cases c join cc19.runtime r on r.enabled
 where c.lane not in ('hold','closed') and exists(select from cc18.runtime where enabled)
 and not exists(select from cc19.plans p where p.lead_id=c.id and p.version=c.version)
 and not exists(select from cc19.runs t where t.lead_id=c.id and t.version=c.version and t.started>now()-interval '10 minutes')
 order by c.chasing desc,c.activity desc limit 6) queue
$$;
create function public.cc19_todo() returns jsonb language sql stable security invoker set search_path='' as $$select cc19.todo()$$;
revoke all on function cc19.todo(),public.cc19_todo() from public,anon,authenticated,service_role;
grant execute on function cc19.todo(),public.cc19_todo() to service_role;
