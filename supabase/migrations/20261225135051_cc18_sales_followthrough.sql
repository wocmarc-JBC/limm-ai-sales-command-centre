-- Private, staff-only follow-through. No writes to customer messaging or consent.
create schema cc18;
revoke all on schema cc18 from public, anon, authenticated, service_role;
alter default privileges in schema cc18 revoke execute on functions from public;
create table cc18.runtime(
 id boolean primary key default true check(id),enabled boolean not null default false,
 activated_at timestamptz,score numeric check(score between 9 and 10),
 last_scan timestamptz,last_sync timestamptz,sync_since timestamptz,
 check(not enabled or (activated_at is not null and score is not null)));
insert into cc18.runtime default values;
create table cc18.signals(
 lead_id uuid not null references public.leads(id) on delete cascade,
 source text not null,ref text not null check(ref ~ '^[A-Za-z0-9_.-]{5,180}$'),kind text not null,
 happened timestamptz not null,observed timestamptz not null default now(),source_version timestamptz not null,
 primary key(source,ref,kind),
 check ((source='gmail' and kind in ('visit_done','quote_sent','quote_partner','client_email','email_sent'))
 or (source='calendar' and kind in ('scheduled','cancelled'))
 or (source='quality' and kind in ('missed_question','missed_promise','wrong_route','weak_reply','clean'))));
create index cc18_by_lead on cc18.signals(lead_id,happened);
create table cc18.work(
 lead_id uuid primary key references public.leads(id) on delete cascade,
 owner_name text check(length(owner_name) between 1 and 64 and owner_name !~ '[[:cntrl:]]'),
 fingerprint text not null,deadline timestamptz,result text check(result in ('handled','no_action','duplicate','not_client')),
 revision bigint not null default 1,updated timestamptz not null default now(),actor uuid);
create table cc18.notifications(
 lead_id uuid primary key references public.leads(id) on delete cascade,tag text not null,noted timestamptz not null default now());
create table cc18.snapshots(
 lead_id uuid primary key references public.leads(id) on delete cascade,owner_name text not null,
 due_at timestamptz not null,reason text not null,tier text not null,fingerprint text not null,checked timestamptz not null default now());
alter table cc18.runtime enable row level security;
alter table cc18.signals enable row level security;
alter table cc18.work enable row level security;
alter table cc18.snapshots enable row level security;
alter table cc18.notifications enable row level security;

create function cc18.promise(b text) returns text language sql immutable strict set search_path='' as $$
 select case
 when b ~* '(will not |won.t |cannot promise|can.t promise|cannot confirm|can.t confirm|will you |will need your|will clearly state in|let me know|the contractor will|we can help check|no need to|不用再|无法确认)' then null
 when b ~* '(if you|once you|when you|after you|please (send|share)|could you send|can you send|may you send)' and b !~* '(get back to you|i.ll check|let me check).{0,26}(tomorrow|tmr|days?)' then null
 when b ~* '(let me check (on )?(the )?(cost|price|pricing)|check.{0,25}price.{0,40}get back|will review.{0,68}coming back to you)' then 'callback'
 when b ~* '((let me|we.ll|we will|i.?ll|i will|will send|will get|will give|will provide|shall send|sending you|getting).{0,65}(quot(e|ation)|pricing|price|costing|estimate)|报价.{0,12}(给你|给您)|会.{0,10}报价)' then 'quote'
 when b ~* '(let me confirm|confirm.{0,18}(timing|time slot|availability|the slot)|check.{0,30}(availability|available timing)|will (arrange|schedule).{0,12}(visit|appointment)|我.{0,4}确认时间)' then 'timing'
 when b ~* '((i.?ll|i will|we will|we.ll|let me|marcus.{0,30}will|team will|will).{0,30}(get back|follow[ -]?up|contact you|call you|pass this|reach out|update you|come back to you|text you|whatsapp you|hand you off|check (with|and)|advise you)|we will review|will revert|会.{0,8}(回复|跟进|联系)|给您答复)' then 'callback'
 end
$$;
create function cc18.by_when(t timestamptz,b text,hrs integer) returns timestamptz language sql immutable strict set search_path='' as $$
 with x as (select t at time zone 'Asia/Singapore' as lt,
 regexp_match(replace(replace(replace(lower(b),' two ',' 2 '),' one ',' 1 '),' three ',' 3 '),'\m(?:within|in|by) ([1-9][0-9]?) (minutes?|mins?|h(?:ou)?rs?|hours?|days?)\M') as n,
 regexp_match(lower(b),'\m(1[0-2]|0?[1-9])(?:[.:]([0-5][0-9]))? *(am|pm|noon)\M') as clock,
 array_position(array['mon','tue','wed','thu','fri','sat','sun'],(regexp_match(lower(b),'\m(?:by |on |before |next )?(mon|tue|wed|thu|fri|sat|sun)(?:day|sday|nesday|rsday|urday)?\M'))[1]) as weekday),
 d as (select *,
 case when b ~* '\m(tmr|tmrw|tomorrow|tml)\M|明天' then lt::date+1
 when b ~* '\m(today|tonight|eod)\M|今天' then lt::date
 when weekday is not null then lt::date+case when weekday=extract(isodow from lt)::integer and b ~* 'next ' then 7 else (7+weekday-extract(isodow from lt)::integer)%7 end end as onday,
 case when clock is not null then make_time(clock[1]::integer%12+case when clock[3]='am' then 0 else 12 end,coalesce(clock[2]::integer,0),0) end as tm from x)
 select (case
 when n[2] like 'm%' then lt+make_interval(mins=>n[1]::integer)
 when n[2] like 'h%' then lt+make_interval(hours=>n[1]::integer)
 when n[2] like 'd%' then lt::date+n[1]::integer+coalesce(tm,time '17:00')
 when onday is not null or tm is not null then greatest(lt,coalesce(onday,lt::date)+coalesce(tm,case when b ~* 'morning|早上' then time '10:00' else time '17:00' end))
 when b ~* 'shortly|soon|right away|马上' then lt+interval '1 hour'
 when lt::time >= time '18:00' then lt::date+1+time '10:00'
 when lt::time < time '08:00' then lt::date+time '10:00'
 else lt+make_interval(hours=>hrs) end) at time zone 'Asia/Singapore' from d
$$;
create function cc18.chase(b text) returns boolean language sql immutable set search_path='' as $$
 select coalesce(b ~* '(any (news|updates?|progress)|still waiting|waiting for (your|the) (quote|reply)|when (will|can) (i|we) (get|expect|receive)|following up|no (news|reply|response)|有进展|有消息|有更新|还没回复)',false)
$$;
create view cc18.base as
select l.*,coalesce(l.deleted_at is null and l.archived_at is null and l.duplicate_of is null and not l.is_test and not l.is_spam
 and l.source !~* '(browser-write QA|live verifier|qa test|test fixture)' and l.desk_section='client' and l.status<>'Not Suitable'
 and l.sales_stage<>'Archived',false) as visible,coalesce(l.lead_eligible and l.conversation_route='sales_lead',false) as eligible
from public.leads l join public.companies c on c.id=l.company_id and c.slug='limm-works';
create view cc18.turns as
select m.id,m.lead_id,m.created_at as at,m.body,m.direction,
 coalesce(m.metadata->>'messageType',m.message_type,'text') as media,
 m.whatsapp_status as receipt,
 coalesce(m.direction='outbound' and m.whatsapp_status in ('read','delivered','sent','accepted'),false) as submitted,
 coalesce(m.direction='outbound' and m.whatsapp_status in ('read','delivered'),false) as delivered,
 case when m.direction='outbound' and m.whatsapp_status in ('read','delivered','sent','accepted') then cc18.promise(m.body) end as pledge
from public.lead_messages m join cc18.base b on (b.id,b.company_id)=(m.lead_id,m.company_id)
where m.direction in ('inbound','outbound');
create view cc18.history as
with t as materialized (
 select *,direction='inbound' and media not in ('reaction','sticker') and coalesce(body,'') !~* '^\[.*(reaction|sticker) received\]' as meaningful,
 direction='outbound' and receipt in ('failed','disabled') as broken from cc18.turns
)
select lead_id,count(*) filter(where direction='inbound') as inbound_count,count(*) filter(where direction='outbound') as outbound_count,
 count(*) filter(where delivered) as delivered_count,max(at) filter(where meaningful) as incoming,max(at) filter(where submitted) as outgoing,
 max(at) filter(where broken) as failed,max(at) filter(where delivered) as received,
 (array_agg(body order by at desc,id) filter(where meaningful))[1] as question,
 (array_agg(media order by at desc,id) filter(where meaningful))[1] as format,
 (array_agg(body order by at desc,id) filter(where submitted))[1] as answer,
 (array_agg(id order by at desc,id) filter(where meaningful or submitted or broken))[1] as last_id,
 max(at) filter(where meaningful and cc18.chase(body)) as chased,
 bool_or(meaningful and body ~* '((arrange.{0,20}safety training|help you.{0,24}bizsafe certificate|do bizsafe certificate kindly|business growth audit)|our marketing (services|agency)|our audit shows|i.{0,10}founder of .{0,60}(exploring your website|came across)|we (offer|provide) (seo|digital marketing|lead generation)|exploring your website.*xiaohongshu)') as pitch,
 (array_agg(pledge order by at desc,id) filter(where pledge is not null))[1] as pledged,
 (array_agg(body order by at desc,id) filter(where pledge is not null))[1] as pledged_text,
 max(at) filter(where pledge is not null) as pledged_at,max(at) filter(where pledge='quote') as promised_quote,
 (array_agg(body order by at desc,id) filter(where pledge='quote'))[1] as quote_text,
 max(at) filter(where submitted and body ~* '(quote|quotation|costing) (has been |was )?sent|sent (you |the |my )*(quotation|quote|costing)|attached (is |the |our )*(quotation|quote)|报价已发') as quote_claim,
 max(at) filter(where delivered and pledge is null and body ~* '(confirmed (your|the|for)|see you (on|at|tomorrow|tmr)|i.ve (checked|spoken)|we.ve (checked|spoken)|i have checked|as discussed on the phone)') as contact_proof
from t group by lead_id;

-- Aggregate each evidence source before joining. A payment belongs to one project.
create view cc18.facts as
with msg as materialized (select * from cc18.history), evidence as (
 select lead_id,max(happened) filter(where kind='client_email') as mail_in,max(happened) filter(where kind='email_sent') as mail_out,
 max(happened) filter(where kind='quote_sent') as mail_quote,max(happened) filter(where kind='quote_partner') as partner_quote,
 max(happened) filter(where kind='visit_done') as visited,max(happened) filter(where kind='scheduled') as scheduled,
 (array_agg(kind order by happened desc,observed desc) filter(where source='quality'))[1] as review,
 max(happened) filter(where source='quality') as reviewed,max(observed) filter(where source<>'quality' or kind<>'clean') as signal_at
 from cc18.signals group by 1
), quotes as (
 select lead_id,company_id,max(sent_at) as sent,max(accepted_at) filter(where status='Accepted' and accepted_at>=sent_at and accepted_at<=now()) as accepted
 from public.quotation_packages where not is_test and voided_at is null and qa_run_id is null and sent_at<=now() group by 1,2
), visits as (
 select lead_id,company_id,max(starts_at) filter(where lower(status) in ('confirmed','booked','scheduled','completed') and (provider_event_id is not null or customer_accepted_at is not null)) as booked,
 max(starts_at) filter(where lower(status)='completed' and starts_at<=now()) as visited
 from public.appointments where cancelled_at is null group by 1,2
), projects as (
 select coalesce(nullif(source_lead_id,''),lead_id) as lead_id,company_id,id,confirmed_value from public.project_accounts
 where not is_test and status not in ('Cancelled','Disputed')
), ledger as (
 select p.lead_id,p.company_id,sum(p.confirmed_value) filter(where p.confirmed_value>0) as contracted,sum(r.paid) as paid
 from projects p left join lateral (
 select sum(amount) as paid from public.payment_records
 where not is_test and voided_at is null and received_date<=(now() at time zone 'Asia/Singapore')::date and status in ('Deposit Received','Progress Payment Received','Fully Paid')
 and project_id=p.id and company_id=p.company_id and (nullif(lead_id,'') is null or lead_id=p.lead_id)
 ) r on true group by 1,2
), quality as (
 select lead_id,company_id,count(*) as n,(array_agg(case when quality_scores->>'overall' ~ '^[0-9]+([.][0-9]+)?$' then (quality_scores->>'overall')::numeric end order by created_at desc,id))[1] as score,max(created_at) as scored_at
 from public.ai_reply_quality_events group by 1,2
), files as (
 select lead_id,company_id,count(*) n,max(created_at) as file_at from public.lead_files where voided_at is null and integrity_status='verified' and file_status in ('received','reviewed') group by 1,2
)
select b.id,b.company_id,b.client_name,b.source,b.visible,b.eligible,b.bot_paused,b.needs_marcus,b.status,b.sales_stage,b.quotation_status,b.created_at,
 coalesce(nullif(btrim(b.lead_owner),''),nullif(btrim(b.assigned_to),''),'Marcus') as crm_owner,
 least(b.follow_up_date,b.quote_follow_up_date) as crm_due,b.won_date,b.lost_date,
 h.inbound_count,h.outbound_count,h.delivered_count,h.incoming,h.outgoing,h.received,h.failed,h.question,h.answer,h.format,h.last_id,h.chased,h.pitch,h.pledged,h.pledged_text,h.pledged_at,h.promised_quote,h.quote_text,h.quote_claim,h.contact_proof,
 e.mail_in,e.mail_out,e.partner_quote,e.review,e.reviewed,e.signal_at,
 greatest(e.scheduled,v.booked) as booked,greatest(e.visited,v.visited) as visited,
 greatest(q.sent,e.mail_quote,case when b.quote_sent_date <= (now() at time zone 'Asia/Singapore')::date and b.quotation_status in ('Sent','Client Reviewing','Revision Requested','Accepted','Rejected','Expired')
 then (b.quote_sent_date+time '00:00') at time zone 'Asia/Singapore' end) as quoted,
 q.accepted,coalesce(b.sales_stage='Won' and b.won_date<=now() and b.lost_date is null,false) as won,
 coalesce(l.contracted,b.confirmed_value,0) as contract_value,coalesce(l.paid,0) as paid,
 f.n as files,f.file_at,z.n as assessments,z.score,z.scored_at
from cc18.base b left join msg h on h.lead_id=b.id left join evidence e on e.lead_id=b.id
left join quotes q on (q.lead_id,q.company_id)=(b.id,b.company_id)
left join visits v on (v.lead_id,v.company_id)=(b.id,b.company_id)
left join ledger l on (l.lead_id,l.company_id)=(b.id::text,b.company_id)
left join quality z on (z.lead_id,z.company_id)=(b.id,b.company_id)
left join files f on (f.lead_id,f.company_id)=(b.id,b.company_id);

create view cc18.decisions as
with a as materialized (
 select f.*,greatest(incoming,mail_in) as last_in,greatest(outgoing,mail_out,quoted,partner_quote) as last_out,
 greatest(incoming,outgoing,failed,created_at,mail_in,mail_out,quoted,partner_quote,file_at,visited) as activity,
 case when promised_quote>coalesce(greatest(quoted,partner_quote,accepted),'-infinity') then 'quote'
 when pledged_at>coalesce(greatest(quoted,partner_quote,mail_out,visited,contact_proof),'-infinity')
 and (pledged<>'timing' or booked is null or booked<pledged_at) then pledged end as commitment,
 (coalesce(pitch,false) or not eligible) as restricted,
 case when review<>'clean' and reviewed>=coalesce(incoming,created_at) then review end as qa
 from cc18.facts f
), b as materialized (
 select a.*,coalesce(last_in>coalesce(last_out,'-infinity'),false) as waiting,
 coalesce(chased>coalesce(last_out,'-infinity'),false) as chasing,
 coalesce(failed>coalesce(greatest(received,mail_out,quoted,partner_quote),'-infinity'),false) as broken,
 coalesce(partner_quote>coalesce(quoted,'-infinity'),false) as issuer,
 case when commitment='quote' then cc18.by_when(promised_quote,quote_text,24)
 when commitment is not null then cc18.by_when(pledged_at,pledged_text,4) end as promised_by,
 coalesce(score<90 and scored_at>=coalesce(incoming,created_at),false) as low_score
 from a
), d as materialized (
 select b.*,case
 when not visible or sales_stage in ('Lost','Archived') or lost_date is not null then null
 when restricted then case when pitch or needs_marcus or waiting or broken then 'verify_route' end
 when chasing then 'client_chasing'
 when broken then 'delivery_failure'
 when issuer then 'check_issuer'
 when qa is not null then 'quality_review'
 when commitment='quote' and quote_claim>=promised_quote then 'verify_quote'
 when commitment='quote' then 'quote_promise'
 when waiting and last_in=mail_in then 'client_email'
 when waiting and (format in ('image','document','video','audio') or question ~* '^\[.*(document|image|video|audio|voice|file)') then 'check_files'
 when booked is not null and booked>=last_in and (visited is null or visited<booked) then 'visit_check'
 when waiting and coalesce(question,'') !~* '^\s*(thanks|thank you|sure thank you|ok|okay|noted|谢谢)[. !🙏]*$' then 'client_waiting'
 when commitment='timing' then 'confirm_timing'
 when commitment='callback' then 'callback'
 when needs_marcus then 'escalation'
 when sales_stage='Won' and not won then 'verify_win'
 when won then null
 when accepted is not null or quotation_status='Accepted' then 'verify_contract'
 when quoted is not null and quotation_status not in ('Rejected','Expired') then 'quote_followup'
 when booked is not null and (visited is null or visited<booked) then 'visit_check'
 when visited is not null or sales_stage='Quotation Needed' then 'prepare_quote'
 when crm_due is not null or status='Follow Up Due' then 'followup'
 when last_in is null and last_out is null then 'new_enquiry'
 when answer ~* '(team needs to review|will then advise|not want to guess|don.t want to guess)' or (question ~* '(request a quot|how much|quotation for|cost estimate)' and answer ~* 'can review and coordinate') then 'review_answer'
 when low_score then 'quality_review'
 else null end as reason from b
)
select d.*,case when reason is null then null else
 least(promised_by,(crm_due+time '10:00') at time zone 'Asia/Singapore',
 case when reason='visit_check' then booked-interval '2 hours'
 when chasing or waiting and reason not in ('quote_promise','confirm_timing','callback','check_issuer') then cc18.by_when(last_in,'',case when chasing then 1 else 2 end)
 when reason='delivery_failure' then failed+interval '30 minutes'
 when reason='quote_followup' then quoted+interval '2 days'
 when reason='check_issuer' then partner_quote+interval '1 day'
 when promised_by is null then cc18.by_when(activity,'',4) end) end as target,
 md5(concat_ws('|',id,last_id,extract(epoch from incoming),extract(epoch from outgoing),extract(epoch from failed),extract(epoch from mail_in),extract(epoch from mail_out),extract(epoch from signal_at),extract(epoch from quoted),extract(epoch from accepted),extract(epoch from booked),extract(epoch from visited),extract(epoch from file_at),reason,status,sales_stage,crm_due,crm_owner,needs_marcus,qa)) as fingerprint
from d;
-- An AI note is scoped to a specific evidence revision. It never closes work or authorizes a send.
create table cc18.briefs(
 lead_id uuid primary key references public.leads(id) on delete cascade,
 fingerprint text not null,detail text not null check(length(detail) between 15 and 360 and detail !~ '[[:cntrl:]<>@]|https?://|[0-9]{6,}'),
 attention boolean not null,updated timestamptz not null default now());
alter table cc18.briefs enable row level security;
create policy cc18_internal_only on cc18.briefs as restrictive for all to anon,authenticated using(false) with check(false);
revoke all on cc18.briefs from public,anon,authenticated,service_role;
create function cc18.save_briefs(items jsonb) returns integer language sql set jit=off set search_path='' as $$
 with incoming as (
 select x.id,x.fingerprint,x.detail,x.attention from jsonb_to_recordset(items) x(id uuid,fingerprint text,detail text,attention boolean)
 where jsonb_array_length(items) between 1 and 100
 ), done as (
 insert into cc18.briefs as b(lead_id,fingerprint,detail,attention)
 select i.id,i.fingerprint,i.detail,i.attention from incoming i join cc18.decisions d using(id,fingerprint)
 where d.visible and d.sales_stage not in ('Lost','Archived') and d.lost_date is null
 on conflict(lead_id) do update set detail=excluded.detail,attention=excluded.attention,fingerprint=excluded.fingerprint,updated=now()
 returning lead_id)
 select count(*)::integer from done
$$;
create function cc18.stage_briefs(items jsonb) returns integer language sql security definer set jit=off set search_path='' as $$
 select case when exists(select from cc18.runtime where not enabled and activated_at is null) then cc18.save_briefs(items) else 0 end
$$;
create function public.cc18_stage_briefs(items jsonb) returns integer language sql security invoker set search_path='' as $$select cc18.stage_briefs(items)$$;
revoke all on function cc18.stage_briefs(jsonb),cc18.save_briefs(jsonb),public.cc18_stage_briefs(jsonb) from public,anon,authenticated,service_role;
grant execute on function cc18.stage_briefs(jsonb),public.cc18_stage_briefs(jsonb) to service_role;
create view cc18.plans as
select d.*,case
 when d.pitch then 'Non-sales hold. This is a supplier or marketing approach. Exclude from all sales follow-up. '||coalesce(b.detail,'')
 when d.issuer then (case when d.visited is not null then 'Site visit already verified. ' else '' end)||'A partner sent costing by email. Confirm the issuing company and record any client decision before counting a LIMM quote. Do not duplicate the visit or the quotation.'
 when d.booked is not null and (d.visited is null or d.visited<d.booked) then 'Calendar booking only. Verify attendance and the outcome with staff before arranging another visit. '||coalesce(b.detail,'')
 when d.broken then 'Check for a later successful reply or offline resolution. The failed message did not reach the client. '||coalesce(b.detail,'')
 when d.reason='review_answer' and d.question ~* '(when|send a person|chat|request a quot|cost estimates|inspection|site visit)' then 'Unanswered request escalated to the owner. Check for an offline resolution first. '||coalesce(b.detail,'')
 when d.reason='client_waiting' and d.outgoing is null then 'No successful WhatsApp response on file. Owner to investigate now and determine the appropriate permitted response. '||coalesce(b.detail,'')
 when d.chasing then 'Client is chasing an update. Check progress with the owner now. '||coalesce(b.detail,'')
 else b.detail end as detail,
 coalesce(d.reason,case when b.attention and d.visible and d.sales_stage not in ('Lost','Archived','Won') and d.lost_date is null
 then case when d.restricted then 'verify_route' else 'quality_review' end end) as job,
 coalesce(d.target,case when b.attention then cc18.by_when(d.activity,'',4) end) as check_at
from cc18.decisions d left join cc18.briefs b on (b.lead_id,b.fingerprint)=(d.id,d.fingerprint);
revoke all on cc18.plans from public,anon,authenticated,service_role;
create view cc18.queue as
with j as (
 select d.*,coalesce(w.owner_name,d.crm_owner) as owner_name,coalesce(w.revision,0) as revision,
 case when w.fingerprint=d.fingerprint then w.result end as result,
 coalesce(case when w.fingerprint=d.fingerprint then w.deadline end,d.check_at) as due_at
 from cc18.plans d left join cc18.work w on w.lead_id=d.id where d.job is not null
)
select j.id,j.company_id,j.client_name,j.source,j.visible,j.eligible,j.bot_paused,j.needs_marcus,j.status,j.sales_stage,j.quotation_status,j.created_at,j.crm_owner,j.crm_due,j.won_date,j.lost_date,j.inbound_count,j.outbound_count,j.delivered_count,j.incoming,j.outgoing,j.received,j.failed,j.question,j.answer,j.format,j.last_id,j.chased,j.pitch,j.pledged,j.pledged_text,j.pledged_at,j.promised_quote,j.quote_text,j.quote_claim,j.contact_proof,j.mail_in,j.mail_out,j.partner_quote,j.review,j.reviewed,j.signal_at,j.booked,j.visited,j.quoted,j.accepted,j.won,j.contract_value,j.paid,j.files,j.file_at,j.assessments,j.score,j.scored_at,j.last_in,j.last_out,j.activity,j.commitment,j.restricted,j.qa,j.waiting,j.chasing,j.broken,j.issuer,j.promised_by,j.low_score,j.job as reason,j.target,j.fingerprint,j.owner_name,j.revision,j.result,j.due_at,case when result is not null then 'closed' when restricted then 'review'
 when activity<now()-interval '30 days' and coalesce(booked,activity)<now()-interval '30 days' and not issuer and revision=0 and qa is null and job not in ('client_chasing','new_enquiry','client_waiting','quote_promise') and not (job='review_answer' and question ~* '(when|send a person|chat|request a quot|cost estimates|inspection|site visit)') then 'history'
 when due_at<=now() then 'overdue' when due_at<=now()+interval '2 hours' then 'soon' else 'planned' end as tier,j.detail
from j;

-- No raw correspondence in the evidence table. One exact active email or address required.
create function cc18.matches(p_id uuid,p_anchor text) returns boolean language sql stable set search_path='' as $$
 with k as (select lower(regexp_replace(trim(p_anchor),'[^[:alnum:]]+',' ','g')) as key),
 links as (
 select b.id from cc18.base b cross join k where b.visible and b.eligible and (
 (p_anchor ~ '^[^@ ]+@[^@ ]+\.[^@ ]+$' and lower(trim(b.email))=lower(p_anchor))
 or (length(k.key) between 10 and 140 and k.key ~ '^[0-9]+[a-z]? [a-z]' and
 (lower(regexp_replace(trim(b.project_address),'[^[:alnum:]]+',' ','g'))=k.key or exists (
 select 1 from public.lead_messages m where m.lead_id=b.id and m.company_id=b.company_id and m.direction='inbound'
 and position(' '||k.key||' ' in ' '||lower(regexp_replace(m.body,'[^[:alnum:]]+',' ','g'))||' ')>0)))))
 select count(*)=1 and bool_and(id=p_id) from links
$$;
-- A provider event replaces only its own previous version on the same lead.
create unique index cc18_event_identity on cc18.signals
(source,ref,(case when source='gmail' and kind in ('visit_done','client_email','email_sent') then kind else 'event' end));
create function cc18.observe(p_id uuid,p_source text,p_ref text,p_kind text,p_at timestamptz,p_anchor text,p_version timestamptz default now())
returns boolean language sql set jit=off set search_path='' as $$
with allowed as (
 select b.id,b.company_id from cc18.base b join cc18.runtime r on r.enabled
 where b.id=p_id and b.visible and b.eligible and p_version<=now()+interval '2 minutes'
 and p_at>=b.created_at-interval '30 days' and p_at<=case when p_source='calendar' then now()+interval '2 years' else now() end
 and not exists(select from cc18.signals where source=p_source and ref=p_ref and lead_id<>p_id)
 and case when p_source='quality' then exists(select from public.lead_messages m where m.company_id=b.company_id and m.lead_id=p_id and m.id::text=p_ref and m.created_at=p_at and m.direction in ('inbound','outbound'))
 else p_source in ('gmail','calendar') and cc18.matches(p_id,p_anchor) and not exists(select from cc18.history where lead_id=p_id and pitch) end
), logged as (
 insert into cc18.signals as s(lead_id,source,ref,kind,happened,source_version)
 select id,p_source,p_ref,p_kind,p_at,p_version from allowed
 on conflict(source,ref,(case when source='gmail' and kind in ('visit_done','client_email','email_sent') then kind else 'event' end))
 do update set happened=excluded.happened,kind=excluded.kind,observed=now(),source_version=excluded.source_version
 where s.lead_id=excluded.lead_id and s.source in ('calendar','quality') and s.source_version<excluded.source_version
 and (s.source='calendar' or s.kind<>excluded.kind) returning lead_id
), trail as (
 insert into public.audit_logs(company_id,action,entity_type,entity_id,summary,metadata)
 select company_id,'cc18_evidence','lead',id::text,'Cross-channel evidence recorded',jsonb_build_object('source',p_source,'kind',p_kind,'at',p_at) from allowed join logged on lead_id=id where p_kind<>'clean'
)
select exists(select from logged)
$$;

-- Always query current events. No copied queue or polling job.
create view cc18.alerts as
with due as (select q.id,q.client_name,q.owner_name,q.reason,q.tier,q.due_at,q.commitment,q.promised_by,
 md5(concat_ws('|',q.fingerprint,q.revision,q.tier,(now() at time zone 'Asia/Singapore')::date)) as tag
 from cc18.queue q where q.tier in ('soon','overdue') or (q.tier='review' and q.activity>=now()-interval '7 days'))
select due.* from due left join cc18.notifications n on n.lead_id=due.id
where n.tag is distinct from due.tag and exists(select from cc18.runtime where enabled);
create function cc18.ack(p_id uuid,p_tag text) returns boolean language sql set jit=off set search_path='' as $$
 with a as (insert into cc18.notifications as n(lead_id,tag) select id,tag from cc18.alerts where id=p_id and tag=p_tag
 on conflict(lead_id) do update set tag=excluded.tag,noted=now() where n.tag<>excluded.tag returning lead_id)
 select exists(select from a)
$$;

create function cc18.authorize(write_access boolean,assign boolean) returns uuid
language plpgsql stable set search_path='' as $$
declare cid uuid;
begin
 select c.id into cid from public.companies c join public.company_memberships m on m.company_id=c.id join public.profiles p on p.id=m.profile_id
 where c.slug='limm-works' and c.status='ACTIVE' and p.id=auth.uid() and p.active and m.status='ACTIVE'
 and p.role in ('boss','admin','sales','viewer') and public.is_active_company_member(c.id)
 and (not write_access or (public.is_active_company_writer(c.id) and p.role in ('boss','admin','sales')))
 and (not assign or (p.role in ('boss','admin') and m.role in ('OWNER','ADMIN')));
 if cid is null or not exists(select from cc18.runtime where enabled) then raise exception 'Sales desk unavailable' using errcode='42501'; end if;
 return cid;
end $$;

create function cc18.board() returns jsonb language plpgsql stable security definer set jit=off set search_path='' set timezone='UTC' as $$
declare cid uuid:=cc18.authorize(false,false); reporting boolean;
begin
 select role in ('boss','admin') into reporting from public.profiles where id=auth.uid();
 return (with stats as (
 select count(*) as enquiries,count(visited) as visits,count(booked) as bookings,count(quoted) as quotes,
 count(accepted) as accepted,count(*) filter(where won) as wins,
 case when reporting then coalesce(sum(contract_value) filter(where won),0) end as contracted,
 case when reporting then coalesce(sum(paid),0) end as cash,
 count(*) filter(where issuer) as partners,count(*) filter(where low_score or qa is not null) as flags,
 coalesce(sum(assessments),0) as assessments from cc18.decisions where company_id=cid and visible and not restricted
 ), rows as (
 select id,client_name as name,source,owner_name as owner,detail,reason,revision,fingerprint,due_at as due,promised_by,commitment,
 tier,activity,result,bot_paused as paused,restricted,issuer,waiting,broken,chasing,incoming,outgoing,received,
 files,quoted,visited,booked,partner_quote,mail_in,mail_out,score,qa,low_score,needs_marcus,pledged_at,promised_quote,
 crm_due,scored_at as quality_at from cc18.queue where company_id=cid
 )
 select jsonb_build_object('stats',(select to_jsonb(stats) from stats),'items',coalesce((select jsonb_agg(to_jsonb(rows) order by
 case tier when 'overdue' then 0 when 'soon' then 1 when 'planned' then 2 when 'review' then 3 when 'history' then 4 else 5 end,
 chasing desc,activity desc,due) from rows),'[]'::jsonb),'monitoring',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',client_name,'source',source,'owner',crm_owner,'detail',detail,'activity',activity,'paused',bot_paused,'restricted',restricted) order by activity desc) from cc18.plans where company_id=cid and visible and job is null and sales_stage not in ('Won','Lost','Archived')),'[]'::jsonb),'lastScan',now(),'lastSync',last_sync,'now',now()) from cc18.runtime);
end $$;

create function cc18.change(p_id uuid,p_fingerprint text,p_revision bigint,p_command text,p_value text) returns jsonb
language plpgsql security definer set jit=off set search_path='' set timezone='UTC' as $$
declare cid uuid:=cc18.authorize(true,p_command='assign'); q record; w cc18.work; due timestamptz; who text; outcome text;
begin
 if p_command is null or p_value is null or p_command not in ('assign','close','reopen','deadline') then raise exception 'invalid action'; end if;
 select * into q from cc18.queue where id=p_id and company_id=cid;
 if not found or q.fingerprint is distinct from p_fingerprint or q.revision is distinct from p_revision then raise exception 'refresh the desk' using errcode='40001'; end if;
 if (q.result is not null)<>(p_command='reopen') then raise exception 'stale state'; end if;
 select * into w from cc18.work where lead_id=p_id;
 who:=w.owner_name; due:=case when w.fingerprint=p_fingerprint then w.deadline end;
 if p_command='assign' then
   who:=btrim(p_value);
   if who!~ '^[[:alpha:]][[:alpha:] .''-]{0,63}$' or lower(who) in ('unknown','none','unassigned','n/a') then raise exception 'invalid owner'; end if;
 elsif p_command='deadline' then
   due:=p_value::timestamptz;
   if not isfinite(due) or due<=now() or due>now()+interval '1 year' then raise exception 'invalid date'; end if;
 elsif p_command='close' then
   if p_value not in ('handled','no_action','duplicate','not_client') then raise exception 'provide an outcome'; end if;
   outcome:=p_value;
 else due:=null;
 end if;
 insert into cc18.work as x(lead_id,owner_name,fingerprint,deadline,result,actor) values(p_id,who,p_fingerprint,due,outcome,auth.uid())
 on conflict(lead_id) do update set owner_name=excluded.owner_name,fingerprint=excluded.fingerprint,deadline=excluded.deadline,result=excluded.result,
 actor=excluded.actor,updated=now(),revision=x.revision+1 where x.revision=p_revision returning * into w;
 if not found then raise exception 'refresh the desk' using errcode='40001'; end if;
 insert into public.audit_logs(company_id,actor_id,action,entity_type,entity_id,summary,metadata)
 values(cid,auth.uid(),'cc18_'||p_command,'lead',p_id::text,'Sales follow-through updated',
 jsonb_build_object('operation',p_command,'revision',w.revision,'owner',who,'deadline',due,'outcome',outcome));
 if not exists(select from cc18.work where lead_id=p_id and revision=w.revision and actor=auth.uid()
 and result is not distinct from outcome and owner_name is not distinct from who and deadline is not distinct from due)
 then raise exception 'no confirmation'; end if;
 return jsonb_build_object('revision',w.revision,'id',p_id);
end $$;
create function public.cc18_board() returns jsonb language sql stable security invoker set search_path='' as $$select cc18.board()$$;
create function public.cc18_change(p_id uuid,p_fingerprint text,p_revision bigint,p_command text,p_value text) returns jsonb language sql security invoker set search_path='' as $$
 select cc18.change(p_id,p_fingerprint,p_revision,p_command,p_value)
$$;
create function cc18.health() returns jsonb language sql stable security definer set jit=off set search_path='' as $$
 select jsonb_build_object('version','18.0','enabled',enabled,'scanning',enabled and not exists(select from cc18.queue where due_at is null or nullif(trim(owner_name),'') is null),'gatePassed',coalesce(score>=9,false)) from cc18.runtime
$$;
create function public.cc18_health() returns jsonb language sql stable security invoker set search_path='' as $$select cc18.health()$$;

revoke all on all functions in schema cc18 from public,anon,authenticated,service_role;
revoke all on all tables in schema cc18 from public,anon,authenticated,service_role;
revoke all on function public.cc18_board(),public.cc18_change(uuid,text,bigint,text,text),public.cc18_health() from public,anon,authenticated,service_role;
grant usage on schema cc18 to authenticated,service_role;
grant execute on function cc18.board(),cc18.change(uuid,text,bigint,text,text),public.cc18_board(),public.cc18_change(uuid,text,bigint,text,text) to authenticated;
grant execute on function cc18.health(),public.cc18_health(),cc18.stage_briefs(jsonb) to service_role;
-- Service-only evaluation reads. No message bodies or contact details are returned by this RPC.
create function cc18.review_cases() returns jsonb language sql stable security definer set jit=off set search_path='' set timezone='UTC' as $$
 select jsonb_agg(to_jsonb(a) order by id) from (
 select id,fingerprint,detail,(select b.detail from cc18.briefs b where b.lead_id=plans.id and b.fingerprint=plans.fingerprint) as staff_note,source,status,sales_stage,bot_paused,needs_marcus,eligible,restricted,job as reason,check_at as target,commitment,promised_by,booked,visited,quoted,partner_quote,broken,
 (nullif(crm_owner,'') is not null and check_at is not null) as assigned,activity,
 case when job is not null then 'named staff owner' end as assignee,
 case when pitch then 'supplier or promotional sender, blocked from sales' when restricted then 'sender review, excluded from sales' else 'client' end as disposition,
 case when source='Website' then (select jsonb_build_object('property',b.property_type,'service',b.service_type) from cc18.base b where b.id=plans.id) end as form,
 case when job is null then 'monitor' when restricted then 'sender verification only'
 when activity<now()-interval '30 days' and coalesce(booked,activity)<now()-interval '30 days' and not issuer and qa is null and job not in ('client_chasing','new_enquiry','client_waiting','quote_promise') and not (job='review_answer' and question ~* '(when|send a person|chat|request a quot|cost estimates|inspection|site visit)') then 'older than 30 days, staff to check actual outcome before any follow-up'
 when check_at<=now() then 'overdue, escalated in the priority queue for immediate staff review' else 'upcoming staff task' end as desk,
 case when job is not null then 'Internal check only. Preserve bot pause. No customer contact, rerouting, booking or price approval.' end as action_limits,
 case when job is not null then 'Named owner, internal review deadline based on historical event time, not a confirmed client appointment' end as deadline_type
 from cc18.plans where visible
 ) a
$$;
create function public.cc18_review_cases() returns jsonb language sql stable security invoker set search_path='' as $$select cc18.review_cases()$$;
revoke all on function cc18.review_cases(),public.cc18_review_cases() from public,anon,authenticated;
grant execute on function cc18.review_cases(),public.cc18_review_cases() to service_role;
-- Direct access stays denied. All interactive operations go through scoped RPCs.
create policy cc18_internal_only on cc18.signals as restrictive for all to anon,authenticated using(false) with check(false);
create policy cc18_internal_only on cc18.runtime as restrictive for all to anon,authenticated using(false) with check(false);
create policy cc18_internal_only on cc18.work as restrictive for all to anon,authenticated using(false) with check(false);
create policy cc18_internal_only on cc18.notifications as restrictive for all to anon,authenticated using(false) with check(false);
create policy cc18_internal_only on cc18.snapshots as restrictive for all to anon,authenticated using(false) with check(false);
