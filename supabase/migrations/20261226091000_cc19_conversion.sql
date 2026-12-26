-- Additive only. This schema never changes lead eligibility, messaging or calendar events.
create schema cc19;
revoke all on schema cc19 from public,anon,authenticated,service_role;
grant usage on schema cc19 to authenticated,service_role;
alter default privileges in schema cc19 revoke execute on functions from public;
create table cc19.runtime(
 id boolean primary key default true check(id), enabled boolean not null default false,
 staging boolean not null default true, activated_at timestamptz, score numeric,
 check(not enabled or (not staging and score is not null and score between 9 and 10 and activated_at is not null)));
insert into cc19.runtime(id) values(true);
create table cc19.plans(
 lead_id uuid primary key references public.leads on delete cascade,
 version text not null, material jsonb not null, updated timestamptz not null default now());
create table cc19.outcomes(
 lead_id uuid primary key references public.leads on delete cascade, version text not null,
 reason text not null check(reason in ('other_builder','budget','timing','outside_scope','declined','no_reply','postponed','reopened','incorrect_contact','cleared')),
 evidence text not null check(evidence in ('client','staff','unverified')), actor uuid not null, updated timestamptz not null default now(), rev int not null default 1);
create table cc19.receipts(
 event_id uuid primary key references public.human_handoff_events on delete cascade, lead_id uuid not null references public.leads on delete cascade,
 message_id text not null unique check(message_id ~ '^[0-9a-zA-Z_-]{6,128}$'),
 route text not null check(route in ('primary','backup')), arrived timestamptz not null, verified timestamptz not null default now());
create table cc19.calendar(
 id boolean primary key default true check(id), checked timestamptz not null, until_at timestamptz not null,
 sources uuid[] not null, busy jsonb not null, holidays date[] not null);
do $$
declare t text;
begin
 foreach t in array array['runtime','plans','outcomes','receipts','calendar'] loop
  execute format('alter table cc19.%I enable row level security',t);
  execute format('create policy staff_only on cc19.%I as restrictive for all to anon,authenticated using(false) with check(false)',t);
 end loop;
end $$;
revoke all on all tables in schema cc19 from public,anon,authenticated,service_role;

-- Provider acceptance, verified mailbox delivery and sales follow-through are distinct.
create view cc19.mail as
select h.id,h.lead_id,h.company_id,h.status,h.error_code,h.created_at,h.sent_at,h.provider_message_id,
 r.route,r.arrived, case when r.event_id is not null then 'received'
 when h.status='sent' then 'unverified'
 when h.status in ('delivery_failed','provider_not_configured','disabled') then 'failed' else 'pending' end as state,
 'LIMM CC backup '||left(h.lead_id::text,8)||' '||left(h.id::text,8) as marker
from public.human_handoff_events h join cc18.base l on (l.id,l.company_id)=(h.lead_id,h.company_id)
left join cc19.receipts r on (r.event_id,r.lead_id)=(h.id,h.lead_id)
where l.visible;
-- This procedure is database-owner only. Read the actual owner's mailbox before calling.
create function cc19.receive(event uuid,lead uuid,msg text,via text,at_time timestamptz) returns boolean
language plpgsql set search_path='' as $$
declare m record;
begin
 select * into m from cc19.mail where id=event and lead_id=lead;
 if not found or at_time is null or at_time<m.created_at-interval '1 minute' or at_time>now()+interval '2 minutes'
 or (via='primary' and m.status<>'sent') then return false; end if;
 insert into cc19.receipts(event_id,lead_id,message_id,route,arrived) values(event,lead,msg,via,at_time)
 on conflict do nothing;
 if found then
 insert into public.audit_logs(company_id,action,entity_type,entity_id,summary,metadata)
 values(m.company_id,'cc19_receipt','handoff',event::text,'Owner mailbox receipt verified',jsonb_build_object('route',via));
 end if;
 return exists(select from cc19.receipts where event_id=event and message_id=msg and lead_id=lead and route=via);
end $$;

-- A new message, file change, suppression or milestone invalidates the associated AI advice.
create view cc19.cases as
with msgs as (
 select t.lead_id, bool_or(t.direction='inbound' and t.body ~* '(^\s*(stop|unsubscribe|opt out)\s*[.!]*$|do not (contact|call|text|message)|don.t (call|message|contact)|stop (contact|messag|call|sending)|no more (messages|follow.?ups)|not interested|no longer (need|require)|wrong number|already (engaged|appointed|signed)|不要再|不要联系|退订|不用了|不需要了)') as stopped,
 md5(string_agg(md5(concat_ws('|',t.id,t.direction,t.body,t.receipt)),'' order by t.at,t.id)) as digest from cc18.turns t group by 1
), files as (
 select f.lead_id,f.company_id,md5(string_agg(md5(concat_ws('|',f.id,f.content_sha256,f.file_status,f.integrity_status,f.file_category,f.voided_at,f.storage_path)) ,'' order by f.id)) as digest
 from public.lead_files f group by 1,2
), source as (
 select p.id,p.company_id,p.client_name,p.source,p.created_at,p.activity,p.incoming,p.outgoing,p.received,p.chasing,p.broken,
 p.quoted,p.accepted,p.visited,p.booked,p.issuer,p.won,p.sales_stage,p.lost_date,p.files,p.detail,p.job,p.commitment,
 p.restricted,p.bot_paused,p.needs_marcus,p.check_at,p.fingerprint,p.qa,p.question,p.quotation_status,
 coalesce(w.owner_name,p.crm_owner) as owner_name,case when w.fingerprint=p.fingerprint then w.result end as closed,
 coalesce(case when w.fingerprint=p.fingerprint then w.deadline end,p.check_at) as due,
 coalesce(m.stopped,false) or coalesce(cons.status in ('revoked','declined','withdrawn','opted_out','denied','refused'),false) as stopped,
 coalesce(cons.status,'unknown') as consent,
 p.sales_stage in ('Lost','Won','Archived') or p.lost_date is not null or b.project_id is not null or p.won or b.won_date is not null or b.status in ('Lost','Won') as finished,
 b.property_type,b.scope_summary,b.preferred_contact_time,
 md5(concat_ws('|',p.id,p.fingerprint,p.job,p.restricted,p.bot_paused,p.issuer,p.won,p.lost_date,b.status,p.sales_stage,b.won_date,b.project_id,b.property_type,b.scope_summary,b.preferred_contact_time,cons.status,m.digest,f.digest)) as version
 from cc18.plans p join cc18.base b on b.id=p.id
 left join msgs m on m.lead_id=p.id left join files f on (f.lead_id,f.company_id)=(p.id,p.company_id)
 left join cc18.work w on w.lead_id=p.id
 left join lateral (select lower(c.status) status from public.whatsapp_followup_consents c where c.lead_id=p.id and c.company_id=p.company_id order by c.updated_at desc limit 1) cons on true
 where p.visible
)
select s.*,case when o.version=s.version then o.reason end as outcome,
 case when o.version=s.version then o.evidence end as evidence, coalesce(o.rev,0) rev,
 case when s.restricted then 'hold'
 when s.finished or s.closed is not null or s.stopped or o.version=s.version and o.reason not in ('reopened','cleared') then 'closed'
 when s.job is null then 'watch'
 when s.issuer or s.job in ('quote_promise','check_files','prepare_quote','verify_quote','quote_followup','check_issuer','verify_contract','verify_win') then 'quote'
 when s.booked is not null and (s.visited is null or s.visited<s.booked) or s.job in ('visit_check','confirm_timing') then 'visit'
 when s.broken then 'delivery'
 when s.files>0 then 'quote'
 when concat_ws(' ',s.detail,s.question) ~* '(site discussion|agreed to a saturday|visit timing|proposed a time|site meeting|site appointment|appointment timing)' then 'visit'
 else 'staff' end as lane
from source s left join cc19.outcomes o on o.lead_id=s.id;

-- Validated availability from every required connection. No titles, attendees or OAuth data.
create function cc19.sources() returns uuid[] language sql stable set search_path='' as $$
 select array_agg(c.id order by c.id) from public.calendar_connections c join public.companies p on p.id=c.company_id
 where p.slug='limm-works' and c.required_for_booking and c.is_enabled and c.disconnected_at is null
$$;
create function cc19.refresh(checked_at timestamptz,through_at timestamptz,covered uuid[],blocks jsonb,hols date[]) returns boolean
language plpgsql set search_path='' as $$
declare expected uuid[]:=cc19.sources();
begin
 if checked_at is null or checked_at>now()+interval '30 seconds' or checked_at<now()-interval '20 minutes' or through_at is null
 or through_at<=checked_at+interval '1 day' or through_at>checked_at+interval '21 days' or cardinality(expected)<2
 or expected is null or (select array_agg(x order by x) from unnest(covered) x) is distinct from expected
 or hols is null or jsonb_typeof(blocks) is distinct from 'array' or jsonb_array_length(blocks)>600
 or exists(select from jsonb_array_elements(blocks) x where jsonb_typeof(x)<>'array' or jsonb_array_length(x)<>2 or
 coalesce((x->>0)::timestamptz<(x->>1)::timestamptz and (x->>1)::timestamptz>checked_at and (x->>0)::timestamptz<through_at,false)=false)
 then return false; end if;
 insert into cc19.calendar as t(id,checked,until_at,sources,busy,holidays) values(true,checked_at,through_at,expected,blocks,hols)
 on conflict(id) do update set checked=excluded.checked,until_at=excluded.until_at,sources=excluded.sources,busy=excluded.busy,holidays=excluded.holidays
 where t.checked<excluded.checked;
 return found;
end $$;

-- These server-only procedures provide bounded, evidence-checked material for the project reviewer.
create function cc19.input(target uuid) returns jsonb language sql stable security definer set search_path='' set jit=off set timezone='UTC' as $$
 with cases as materialized (select * from cc19.cases where lane not in ('hold','closed') and (target is null or id=target)
 and exists(select from cc19.runtime where staging or enabled) and exists(select from cc18.runtime where enabled))
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'version',c.version,'company',c.company_id,'lane',c.lane,'detail',c.detail,'task',c.job,
 'paused',c.bot_paused,'commitment',c.commitment,'property',c.property_type,'scope',case when source='Website' then left(c.scope_summary,1200) end,
 'booking',c.booked,'visited',c.visited,'partner',c.issuer,'quoted',c.quoted,'activity',c.activity,
 'transcript',coalesce((select jsonb_agg(jsonb_build_array(t.direction,t.at,t.receipt,left(t.body,900),t.media) order by t.at,t.id)
 from cc18.turns t where lead_id=c.id),'[]'::jsonb),
 'attachments',coalesce((select jsonb_agg(to_jsonb(f) order by f.created_at,f.id)
 from (select lf.id,lf.company_id,lf.lead_id,lf.source,lf.whatsapp_message_id,lf.storage_bucket,lf.storage_path,lf.content_sha256,lf.file_size_bytes,
 lf.file_category,lf.file_status,lf.integrity_status,lf.voided_at,lf.mime_type,lf.original_file_name,lf.created_at
 from public.lead_files lf where lf.lead_id=c.id and lf.company_id=c.company_id and lf.voided_at is null and lf.integrity_status='verified'
 and exists(select from public.lead_messages m where (m.lead_id,m.company_id,m.provider_message_id)=(lf.lead_id,lf.company_id,lf.whatsapp_message_id)
 and m.direction='inbound')) f),'[]'::jsonb),
 'saved',p.material) order by c.activity desc),'[]'::jsonb)
 from cases c left join cc19.plans p on (p.lead_id,p.version)=(c.id,c.version)
$$;
create function cc19.store(batch jsonb) returns int language sql security definer set search_path='' set jit=off set timezone='UTC' as $$
 with pending as (select x.* from jsonb_to_recordset(batch) x(id uuid,version text,material jsonb) where jsonb_array_length(batch) between 1 and 100),
 saved as (
 insert into cc19.plans as p(lead_id,version,material)
 select c.id,c.version,x.material from pending x join cc19.cases c on (x.id,x.version)=(c.id,c.version)
 where c.lane not in ('closed','hold') and exists(select from cc18.runtime where enabled)
 and exists(select from cc19.runtime where enabled or staging)
 and octet_length(x.material::text)<16000 and jsonb_typeof(x.material->'lines')='array' and jsonb_typeof(x.material->'next')='string'
 and length(x.material->>'next') between 8 and 360 and x.material::text !~* 'https?://|[<>@]|[0-9]{7,}|[$€£]'
 on conflict(lead_id) do update set version=excluded.version,material=excluded.material,updated=now()
 where p.version<>excluded.version or (select staging from cc19.runtime where id)
 returning lead_id
 ), trail as (
 insert into public.audit_logs(company_id,action,entity_type,entity_id,summary,metadata)
 select b.company_id,'cc19_analysis','lead',s.lead_id::text,'Internal sales review recorded',jsonb_build_object('release',19)
 from saved s join cc18.base b on b.id=s.lead_id)
 select count(*)::int from saved
$$;
create function cc19.record(target uuid,stamp text,expected int,why text,proof text) returns int
language plpgsql security definer set search_path='' set jit=off set timezone='UTC' as $$
declare cid uuid:=cc18.authorize(true,false); changed int;
begin
 if not exists(select from cc19.runtime where enabled) or length(stamp)<>32 or expected<0
 or (why in ('other_builder','budget','timing','declined','postponed') and proof<>'client')
 or (why='no_reply' and proof<>'unverified') or (why in ('incorrect_contact','cleared','reopened','outside_scope') and proof='unverified')
 then raise exception 'invalid evidence'; end if;
 insert into cc19.outcomes as o(lead_id,version,reason,evidence,actor)
 select id,version,why,proof,auth.uid() from cc19.cases where id=target and company_id=cid and version=stamp and rev=expected and not restricted
 on conflict(lead_id) do update set version=excluded.version,reason=excluded.reason,evidence=excluded.evidence,actor=auth.uid(),rev=o.rev+1,updated=now()
 where o.rev=expected returning rev into changed;
 if changed is distinct from expected+1 or changed is null then raise exception 'obsolete case' using errcode='40001';end if;
 insert into public.audit_logs(company_id,actor_id,action,entity_type,entity_id,summary,metadata)
 values(cid,auth.uid(),'cc19_outcome','lead',target::text,'Conversion review recorded',jsonb_build_object('reason',why,'source',proof,'revision',changed));
 return changed;
end $$;

create function cc19.board() returns jsonb language plpgsql stable security definer set search_path='' set jit=off set timezone='UTC' as $$
declare cid uuid:=cc18.authorize(false,false);
begin
 if not exists(select from cc19.runtime where enabled) then return null; end if;
 return (with cards as materialized (select c.id,c.version,c.client_name as name,c.source,c.activity,c.incoming,c.outgoing,c.job,c.lane,c.commitment,c.bot_paused as paused,
 c.created_at,c.quoted,c.booked,c.visited,c.accepted,c.won,c.issuer,c.owner_name as owner,c.rev,c.outcome,c.evidence,c.due,c.consent,c.stopped,c.files,c.detail,
 c.finished,c.sales_stage,c.quotation_status,c.broken,c.chasing,c.closed,c.restricted,
 case when c.lane not in ('hold','closed') then p.material end as plan,
 m.state as mail,m.route,m.created_at as triggered,m.arrived,
 case when c.sales_stage='Lost' or c.lost_date is not null then true else false end as lost
 from cc19.cases c left join cc19.plans p on (p.lead_id,p.version)=(c.id,c.version)
 left join lateral (select * from cc19.mail where lead_id=c.id and company_id=cid order by created_at desc,id desc limit 1) m on true
 where c.company_id=cid),
 cal as (select a.checked,a.until_at,a.holidays,a.busy from cc19.calendar a where a.sources=cc19.sources()
 and checked between now()-interval '2 hours' and now()+interval '30 seconds' and until_at>now()+interval '1 day')
 select jsonb_build_object('now',now(),'items',coalesce((select jsonb_agg(to_jsonb(cards) order by activity desc,id) from cards),'[]'::jsonb),
 'calendar',(select to_jsonb(cal) from cal),'rules',(select jsonb_build_object('days',r.day_settings,'types',r.appointment_type_settings,'max',r.max_per_day,
 'notice',r.minimum_notice_hours,'buffer',r.buffer_minutes,'sameDay',r.same_day_rule,'holiday',r.public_holiday_rule,
 'approval',r.boss_approval_required,'bossRules',r.boss_approval_rules,'zone',r.timezone)
 from public.appointment_rules r where r.active and (r.company_id=cid or r.company_id is null) order by r.updated_at desc limit 1),
 'holds',coalesce((select jsonb_agg(jsonb_build_array(a.starts_at,a.ends_at)) from public.appointments a where company_id=cid and cancelled_at is null
 and lower(status) not in ('declined','cancelled','rejected','expired') and a.ends_at>now()-interval '1 day' and a.starts_at<now()+interval '22 days'),'[]'::jsonb)));
end $$;
create function cc19.health() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('enabled',r.enabled,'approved',coalesce(r.score>=9,false),'calendar',exists(select from cc19.calendar where checked>now()-interval '2 hours' and sources=cc19.sources() and until_at>now()+interval '1 day'),'desk',exists(select from cc18.runtime where enabled)) from cc19.runtime r
$$;
create function public.cc19_input(target uuid) returns jsonb language sql security invoker stable set search_path='' as $$select cc19.input(target)$$;
create function public.cc19_store(batch jsonb) returns int language sql security invoker set search_path='' as $$select cc19.store(batch)$$;
create function public.cc19_health() returns jsonb language sql security invoker stable set search_path='' as $$select cc19.health()$$;
create function public.cc19_board() returns jsonb language sql security invoker stable set search_path='' as $$select cc19.board()$$;
create function public.cc19_record(target uuid,stamp text,expected int,why text,proof text) returns int language sql security invoker set search_path='' as $$select cc19.record(target,stamp,expected,why,proof)$$;
revoke all on all tables in schema cc19 from public,anon,authenticated,service_role;
revoke all on all functions in schema cc19 from public,anon,authenticated,service_role;
revoke all on function public.cc19_input(uuid),public.cc19_store(jsonb),public.cc19_board(),public.cc19_health(),public.cc19_record(uuid,text,int,text,text) from public,anon,authenticated,service_role;
grant execute on function cc19.input(uuid),cc19.store(jsonb),cc19.health(),public.cc19_input(uuid),public.cc19_store(jsonb),public.cc19_health() to service_role;
grant execute on function cc19.board(),cc19.record(uuid,text,int,text,text),public.cc19_board(),public.cc19_record(uuid,text,int,text,text) to authenticated;
