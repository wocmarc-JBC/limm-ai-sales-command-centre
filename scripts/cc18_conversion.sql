-- Tests the same aggregate CTEs against independent ledger rows.
with package18(lead_id,company_id,status,sent_at,accepted_at,is_test,voided_at,qa_run_id) as (values
('a',1,'Accepted',now()-interval '1 day',now(),false,null::timestamptz,null::text),
('a',1,'Sent to Client',now(),null,false,null,null),
('b',1,'Draft',null,null,false,null,null),
('c',1,'Accepted',now(),now(),true,null,null),
('d',1,'Accepted',now(),now(),false,now(),null),
('e',1,'Accepted',now(),now(),false,null,'qa')),
booking18(lead_id,company_id,status,starts_at,provider_event_id,customer_accepted_at,cancelled_at) as (values
('a',1,'Confirmed',now(),'evt',null::timestamptz,null::timestamptz),
('b',1,'Completed',now(),'evt2',now(),null),
('c',1,'Confirmed',now(),'evt3',now(),now()),
('d',1,'Pending',now(),null,null,null)),
project18(lead_id,source_lead_id,company_id,id,confirmed_value,is_test,status) as (values
('a',null,1,'p1',50000,false,'Active'),('legacy','a',1,'p2',7000,false,'Completed'),
('a',null,1,'p3',70000,true,'Active'),('a',null,1,'p4',25000,false,'Cancelled')),
payment18(lead_id,company_id,project_id,status,amount,is_test,received_date,voided_at) as (values
('a',1,'p1','Deposit Received',5000,false,current_date,null::timestamptz),
('a',1,'p1','Progress Payment Received',8000,false,current_date,null),
(null,1,'p2','Fully Paid',7000,false,current_date,null),
('a',1,'p1','Deposit Requested',700,false,current_date,null),
('a',1,'p1','Deposit Received',9000,true,current_date,null),
('a',1,'p1','Progress Payment Received',5000,false,current_date,now()),
('a',2,'p1','Deposit Received',1000,false,current_date,null),
('b',1,'p1','Deposit Received',1000,false,current_date,null),
('a',1,'p3','Deposit Received',1000,false,current_date,null),
('a',1,'p4','Deposit Received',1000,false,current_date,null),
('a',1,'p1','Deposit Received',2000,false,null,null)),
quotes as (
 select lead_id,company_id,max(sent_at) as sent,max(accepted_at) filter(where status='Accepted' and accepted_at>=sent_at and accepted_at<=now()) as accepted
 from package18 where not is_test and voided_at is null and qa_run_id is null and sent_at<=now() group by 1,2
), visits as (
 select lead_id,company_id,max(starts_at) filter(where lower(status) in ('confirmed','booked','scheduled','completed') and (provider_event_id is not null or customer_accepted_at is not null)) as booked,
 max(starts_at) filter(where lower(status)='completed' and starts_at<=now()) as visited
 from booking18 where cancelled_at is null group by 1,2
), projects as (
 select coalesce(nullif(source_lead_id,''),lead_id) as lead_id,company_id,id,confirmed_value from project18
 where not is_test and status not in ('Cancelled','Disputed')
), ledger as (
 select p.lead_id,p.company_id,sum(p.confirmed_value) filter(where p.confirmed_value>0) as contracted,sum(r.paid) as paid
 from projects p left join lateral (
 select sum(amount) as paid from payment18
 where not is_test and voided_at is null and received_date<=(now() at time zone 'Asia/Singapore')::date and status in ('Deposit Received','Progress Payment Received','Fully Paid')
 and project_id=p.id and company_id=p.company_id and (nullif(lead_id,'') is null or lead_id=p.lead_id)
 ) r on true group by 1,2
)
select (select count(sent) from quotes)=1 as quotes_ok,(select count(accepted) from quotes)=1 as accepted_ok,
(select count(booked) from visits)=2 as booked_ok,(select count(visited) from visits)=1 as visits_ok,
(select sum(contracted) from ledger)=57000 as contract_ok,(select sum(paid) from ledger)=20000 as cash_ok;
