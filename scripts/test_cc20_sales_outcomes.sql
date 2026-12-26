-- Run after the migration inside BEGIN / ROLLBACK. Fixtures use temporary tables only.
set local jit=off;
do $$
begin
 if has_function_privilege('anon','public.cc20_sales_outcomes()','EXECUTE')
  or has_function_privilege('anon','cc18.sales_outcomes()','EXECUTE')
  or has_function_privilege('service_role','public.cc20_sales_outcomes()','EXECUTE')
  or not has_function_privilege('authenticated','public.cc20_sales_outcomes()','EXECUTE') then raise exception 'grants'; end if;
 begin perform public.cc20_sales_outcomes(); raise exception 'missing identity accepted';
 exception when insufficient_privilege then null; end;
end $$;
create temporary table s_base on commit drop as
 select k as id,1 as company_id,k=3 as is_test,k=4 as is_spam,null::timestamptz deleted_at,
 case when k=5 then 2 end as duplicate_of,'WhatsApp' as source, 'Won' as sales_stage, null::timestamptz as lost_date,now()-interval '32 days' won_date
 from generate_series(1,10) k;
create temporary table s_lead_messages on commit drop as
 select k as lead_id,1 as company_id,k as id,
 jsonb_build_object('replyEngine','enquiry-v20.0','aiRole',case when k=7 then 'provider' else 'buyer' end,'reply_source','openai_reviewed','aiGeneratedReply',k<>8,'leadEligible',true) metadata,
 'whatsapp' channel,'outbound' direction,'text' message_type,'p'||k as provider_message_id,
 case when k=9 then 'accepted' else 'delivered' end whatsapp_status,
 case when k=6 then now() end whatsapp_failed_at,
 now()-interval '40 days' created_at,case when k<>10 then now()-interval '40 days' end whatsapp_delivered_at,null::timestamptz as whatsapp_read_at,
 null::timestamptz delivered_at,null::timestamptz read_at
 from generate_series(1,10) k;
-- Another delivery on the same lead must not create a second buyer.
insert into s_lead_messages select * from s_lead_messages where id=1;
insert into s_lead_messages(lead_id,company_id,id,channel,direction,message_type,provider_message_id,created_at)
values (1,1,22,'whatsapp','inbound','text','a',now()-interval '38 days'),
 (2,1,23,'whatsapp','inbound','sticker','b',now()-interval '38 days'),
 (2,1,24,'whatsapp','inbound','text','c',now()-interval '32 days'),
 (2,2,25,'whatsapp','inbound','text','d',now()-interval '35 days');
create temporary table s_appointments(lead_id int,company_id int,status text,created_at timestamptz,starts_at timestamptz,cancelled_at timestamptz,provider_event_id text,customer_accepted_at timestamptz) on commit drop;
insert into s_appointments values
 (1,1,'Confirmed',now()-interval '37 days',now()-interval '32 days',null,'event',null),
 (2,1,'Confirmed',now()-interval '37 days',now()-interval '34 days',null,null,null),
 (2,1,'Completed',now()-interval '37 days',now()-interval '34 days',now(),'event',null),
 (2,1,'Completed',now()-interval '44 days',now()-interval '34 days',null,'event',null);
create temporary table s_quotation_packages(lead_id int,company_id int,is_test boolean,voided_at timestamptz,qa_run_id text,sent_at timestamptz) on commit drop;
insert into s_quotation_packages values
 (1,1,false,null,null,now()-interval '34 days'),
 (2,1,false,null,null,now()-interval '41 days'),
 (2,1,true,null,null,now()-interval '32 days'),
 (2,1,false,null,'qa',now()-interval '34 days'),
 (2,1,false,null,null,now()-interval '8 days'),
 (2,1,false,now(),null,now()-interval '31 days');
create temporary table s_project_accounts(company_id int,lead_id text,source_lead_id text,confirmed_value int,status text,created_at timestamptz,is_test boolean) on commit drop;
insert into s_project_accounts values (1,'1',null,10,'Active',now()-interval '30 days',false),
 (1,'2',null,100,'Cancelled',now()-interval '22 days',false),
 (1,'2',null,0,'Active',now()-interval '22 days',false),
 (2,'2',null,20,'Active',now()-interval '22 days',false);
do $$
declare src text; x jsonb;
begin
 -- Run exactly the production aggregation with all six sources rebound to test relations.
 src:=split_part(split_part(pg_get_functiondef('cc18.sales_outcomes()'::regprocedure),'return (',2),';',1);
 src:=regexp_replace(src,'\)\s*$','');
 if length(src)<1500 then raise exception 'unbound query'; end if;
 src:=replace(replace(replace(src,'cc18.base','pg_temp.s_base'),'public.leads','pg_temp.s_base'),'public.','pg_temp.s_');
 execute 'with test as (select 1) select ('||replace(src,'m.company_id=cid','m.company_id=1')||')' into x;
 if x is distinct from '[{"engine":"enquiry-v20.0","buyers":2,"replied":1,"bookings":1,"visits":0,"quotes":1,"wins":1,"mature":2,"mature_wins":1}]'::jsonb then raise exception 'wrong milestone %',x; end if;
 update s_appointments set status='Completed' where lead_id=1;
 update s_base set lost_date=now() where id=1;
 execute 'select ('||replace(src,'m.company_id=cid','m.company_id=1')||')' into x;
 if (x->0->>'visits')::int is distinct from 1 or (x->0->>'wins')::int is distinct from 0 then raise exception 'stale evidence'; end if;
end $$;
select true as grants_and_scenarios_pass;
