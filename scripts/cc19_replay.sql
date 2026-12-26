-- Run inside a transaction and roll back. Only aggregate results leave PostgreSQL.
-- Replay all prefixes. Current provider receipt and sender protections stay fixed.
-- Lead stages, future messages, today's approvals, files, calendar and mail are withheld.
set local jit=off;
create temporary table frame18 on commit drop as
 select t.*, b.created_at as origin,b.company_id,b.source,b.visible,b.eligible,b.bot_paused,b.needs_marcus
 from cc18.turns t join cc18.base b on b.id=t.lead_id where not b.is_test;
create temporary table turns18 on commit drop as
 select m.id, f.id as lead_id,m.at,m.body,m.direction,m.media,m.receipt,m.submitted,m.delivered,m.pledge
 from frame18 f join frame18 m on m.lead_id=f.lead_id and (m.at,m.id)<=(f.at,f.id);
do $$
declare body text;
begin
 body:=replace(pg_get_viewdef('cc18.history'::regclass,true),'cc18.turns','pg_temp.turns18 AS turns');
 if position('pg_temp.turns18' in body)=0 then raise exception 'missing replay binding'; end if;
 execute 'create temporary table history18 on commit drop as '||body;
end $$;
create temporary table facts18 on commit drop as
 select f.id,f.company_id,'replay'::text as client_name,f.source,f.visible,f.eligible,f.bot_paused,false as needs_marcus,
 'New Enquiry'::text as status,'New Lead'::text as sales_stage,'Not Ready'::text as quotation_status,least(f.origin,f.at) as created_at,
 'Marcus'::text as crm_owner,null::date as crm_due,null::timestamptz as won_date,null::timestamptz as lost_date,
 h.*,null::timestamptz as mail_in,null::timestamptz as mail_out,null::timestamptz as partner_quote,
 null::text as review,null::timestamptz as reviewed,null::timestamptz as signal_at,
 null::timestamptz as booked,null::timestamptz as visited,null::timestamptz as quoted,null::timestamptz as accepted,
 false as won,0 as contract_value,0 as paid,0 as files,null::timestamptz as file_at,0 as assessments,null::numeric as score,null::timestamptz as scored_at
 from frame18 f join history18 h on h.lead_id=f.id;
do $$
declare body text;
begin
 body:=replace(pg_get_viewdef('cc18.decisions'::regclass,true),'cc18.facts','pg_temp.facts18');
 if position('pg_temp.facts18' in body)=0 then raise exception 'missing decision binding'; end if;
 execute 'create temporary table decisions18 on commit drop as '||body;
end $$;
-- Re-run the actual conversion query on each prefix, with no future consent, staff outcomes, quotes, or files.
create temp table plans19 on commit drop as
 select d.*,d.reason as job,d.target as check_at,null::text as detail from decisions18 d;
create temp table base19 on commit drop as
 select f.id,null::uuid project_id,null::date won_date,'New Enquiry'::text status, ''::text property_type,''::text scope_summary,''::text preferred_contact_time
 from frame18 f;
create temp table nofiles19 on commit drop as select * from public.lead_files where false;
create temp table noconsent19 on commit drop as select * from public.whatsapp_followup_consents where false;
create temp table nowork19 on commit drop as select * from cc18.work where false;
create temp table nooutcome19 on commit drop as select * from cc19.outcomes where false;
do $$
declare source text;
begin
 source:=pg_get_viewdef('cc19.cases'::regclass,true);
 source:=replace(replace(replace(replace(replace(source,'cc18.plans','pg_temp.plans19'),'cc18.base','pg_temp.base19'),'cc18.turns','pg_temp.turns18'),'cc18.work','pg_temp.nowork19'),'cc19.outcomes','pg_temp.nooutcome19');
 source:=regexp_replace(source,'(public\.)?whatsapp_followup_consents ','pg_temp.noconsent19 ','g');
 source:=regexp_replace(source,'(public\.)?lead_files ','pg_temp.nofiles19 ','g');
 if source like '%cc18.%' or source like '%cc19.%' or source not like '%pg_temp.turns18%' or source not like '%pg_temp.noconsent19%' or source not like '%pg_temp.nofiles19%' then raise exception 'Unbound test source'; end if;
 execute 'create temp table replay19 on commit drop as '||source;
end $$;
with frames as (
select f.id,f.direction,f.lead_id,f.visible,f.at,f.receipt,f.delivered,d.incoming,d.outgoing,d.failed,d.pledged_at,d.waiting,d.chasing,d.received,
 (r.id is null and f.visible) or d.id is null as missing,r.id is null and not f.visible as excluded,r.id is not null and not f.visible as misclassified,r.lane,r.job,r.commitment,r.stopped,
 r.lane not in ('closed','hold','watch') and (r.due is null or nullif(trim(r.owner_name),'') is null) as orphan,
 r.lane not in ('closed','hold','watch') and (not f.visible or not f.eligible or r.restricted or r.stopped) as leaked,
 f.direction='inbound' and d.visible and not d.restricted and d.chasing and not r.stopped and d.incoming=f.at and r.lane in ('closed','hold','watch') as lost_chase,
 f.direction='outbound' and d.visible and not d.restricted and not r.stopped and f.receipt in ('disabled','failed') and (d.received is null or d.received<f.at) and (not d.broken or r.lane in ('closed','hold','watch')) as lost_failure,
 f.direction='outbound' and not f.delivered and d.received=f.at and not exists(select from frame18 z where z.lead_id=f.lead_id and z.at=f.at and z.delivered) as false_receipt
 from frame18 f left join decisions18 d on d.id=f.id left join replay19 r on r.id=f.id)
select count(*) as frames,count(distinct lead_id) as conversations,count(*)filter(where direction='inbound') as inbound,count(*)filter(where direction='outbound') as outbound,
 count(*)filter(where excluded) as excluded,count(*)filter(where missing) as missing,count(*)filter(where misclassified) wrong_admission,count(*)filter(where orphan) as orphan,count(*)filter(where leaked) as leaked,
 count(*)filter(where greatest(incoming,outgoing,failed,pledged_at)>at) as future,count(*)filter(where lost_chase or lost_failure or false_receipt) as missed_or_false,
 (select count(*) from cc18.base where not is_test and source in ('Website','WhatsApp')) as inventory,
 (select count(*) from cc18.base b left join cc19.cases c using(id) where (b.visible and c.id is null) or (not b.visible and c.id is not null)) as misrouted from frames;
