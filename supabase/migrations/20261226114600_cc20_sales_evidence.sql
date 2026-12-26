-- Read access only. No new customer state, contact, tracking cookies or background work.
-- Fix the denominator at first qualifying delivery, not the lead's current open/won status.
create function cc18.sales_outcomes() returns jsonb language plpgsql stable security definer
set jit=off set search_path='' set timezone='UTC' as $$
declare cid uuid := cc18.authorize(false,false);
begin
 return (
 with delivered as (
   select m.lead_id, m.company_id,m.id,m.metadata->>'replyEngine' as engine,
    greatest(m.created_at,least(m.whatsapp_delivered_at,m.delivered_at,m.whatsapp_read_at,m.read_at)) as at
   from public.lead_messages m join cc18.base b on (m.lead_id,m.company_id)=(b.id,b.company_id)
   where m.company_id=cid and m.channel='whatsapp' and m.direction='outbound'
     and not b.is_test and not b.is_spam and b.deleted_at is null and b.duplicate_of is null
     and b.source in ('WhatsApp','Website')
     and m.metadata->>'replyEngine' in ('enquiry-v17.5','enquiry-v20.0')
     and m.metadata->>'reply_source'='openai_reviewed' and m.metadata->>'aiGeneratedReply'='true'
     and m.metadata->>'leadEligible'='true' and m.metadata->>'aiRole'='buyer'
     and m.whatsapp_status in ('read','delivered') and m.whatsapp_failed_at is null
     and nullif(trim(m.provider_message_id),'') is not null and m.created_at<=now()
     and least(m.whatsapp_delivered_at,m.delivered_at,m.whatsapp_read_at,m.read_at)>=date_trunc('second',m.created_at)-interval '90 seconds'
 ), first_touch as (
   select distinct on (d.lead_id) d.*,d.at+interval '30 days' as stop
   from delivered d where d.at<=now() order by d.lead_id,d.at,d.id
 ), outcomes as (
   select d.engine,d.at,
    exists(select from public.lead_messages r where r.company_id=d.company_id and r.lead_id=d.lead_id
      and r.channel='whatsapp' and r.direction='inbound' and nullif(trim(r.provider_message_id),'') is not null
      and r.created_at>d.at and r.created_at<=least(now(),d.at+interval '7 days')
      and coalesce(r.metadata->>'messageType',r.message_type,'text') not in ('reaction','sticker','unsupported')) as responded,
    exists(select from public.appointments a where (a.company_id,a.lead_id)=(d.company_id,d.lead_id)
      and a.created_at>d.at and a.created_at<=least(now(),d.stop) and a.cancelled_at is null
      and lower(a.status) in ('booked','confirmed','scheduled','completed')
      and a.starts_at>=a.created_at and (nullif(trim(a.provider_event_id),'') is not null or a.customer_accepted_at between a.created_at and least(now(),d.stop))) as booked,
    exists(select from public.appointments a where (a.company_id,a.lead_id)=(d.company_id,d.lead_id)
      and a.created_at>d.at and a.created_at<=a.starts_at and a.starts_at<=least(now(),d.stop)
      and a.cancelled_at is null and lower(a.status)='completed') as visited,
    exists(select from public.quotation_packages q where q.company_id=d.company_id and q.lead_id=d.lead_id
      and not q.is_test and q.voided_at is null and q.qa_run_id is null and q.sent_at>d.at and q.sent_at<=least(now(),d.stop)) as quoted,
    exists(select from public.project_accounts p join public.leads l on l.id=d.lead_id and l.company_id=d.company_id
      where p.company_id=d.company_id and coalesce(nullif(p.source_lead_id,''),p.lead_id)=l.id::text and not p.is_test
      and p.confirmed_value>0 and p.status not in ('Cancelled','Disputed')
      and p.created_at>d.at and p.created_at<=least(now(),d.stop)
      and l.sales_stage='Won' and l.lost_date is null and l.won_date>d.at and l.won_date<=least(now(),d.stop)) as won
   from first_touch d
 ), summary as (
   select engine,count(*) buyers,count(*) filter(where responded) replied,
    count(*) filter(where booked) bookings,count(*) filter(where visited) visits,
    count(*) filter(where quoted) quotes,count(*) filter(where won) wins,
    count(*) filter(where at<=now()-interval '30 days') mature,
    count(*) filter(where at<=now()-interval '30 days' and won) mature_wins
   from outcomes group by engine
 )
 select coalesce(jsonb_agg(to_jsonb(summary) order by engine desc),'[]'::jsonb) from summary
 );
end $$;
create function public.cc20_sales_outcomes() returns jsonb language sql stable security invoker set search_path='' as $$select cc18.sales_outcomes()$$;
revoke all on function cc18.sales_outcomes(),public.cc20_sales_outcomes() from public,anon,authenticated,service_role;
grant execute on function cc18.sales_outcomes(),public.cc20_sales_outcomes() to authenticated;
