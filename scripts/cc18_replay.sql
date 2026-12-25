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
with results as materialized (
select f.id,f.direction,f.lead_id,d.reason,d.target,d.commitment,
 d.id is not null and greatest(d.incoming,d.outgoing,d.failed,d.pledged_at)<=f.at as no_future,
 (not f.visible and d.reason is not null) or (not f.eligible and d.reason is not null and d.reason<>'verify_route') as leaked,
 d.reason is not null and (d.target is null or nullif(d.crm_owner,'') is null) as orphan,
 f.direction='inbound' and d.visible and not d.restricted and d.incoming=f.at and d.chasing and d.reason<>'client_chasing' as lost_chase,
 f.direction='outbound' and d.visible and not d.restricted and f.receipt in ('disabled','failed') and (d.received is null or d.received<f.at) and not d.broken as lost_failure,
 f.direction='outbound' and f.receipt not in ('read','delivered') and d.received=f.at and not exists(select from frame18 z where z.lead_id=f.lead_id and z.at=f.at and z.delivered) as false_receipt,
 d.id is null as missing
from frame18 f left join decisions18 d on d.id=f.id)
select count(*) as frames,count(distinct lead_id) as conversations,count(*) filter(where direction='inbound') as inbound,
count(*) filter(where direction='outbound') as outbound,count(*) filter(where reason is not null) as actionable,
count(*) filter(where commitment is not null) as with_promise,count(*) filter(where missing) as missing,
count(*) filter(where orphan) as orphan,count(*) filter(where leaked) as leaked,count(*) filter(where no_future is false) as future,
count(*) filter(where lost_chase or lost_failure or false_receipt) as missed_or_false from results;
