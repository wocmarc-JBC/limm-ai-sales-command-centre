-- Anonymous, reproducible unit checks. Zero failed cases required.
with promises(body,expected) as (values
 ('I will send the quote tomorrow','quote'),('Hi sure, let me get the quote to you by tmr','quote'),
 ('We’ll email you a quotation in 2 days','quote'),('I will give you a revised estimate','quote'),
 ('我明天会给您报价','quote'),('Will send over the pricing','quote'),
 ('I’ll check our availability','timing'),('let me confirm and get back again','timing'),
 ('We will confirm the slot or propose another time','timing'),('I will arrange a visit','timing'),
 ('Marcus will contact you shortly','callback'),('I’ll get back to you in two days','callback'),
 ('We will review the next step properly before coming back to you.','callback'),
 ('Noted, will review this before coming back to you.','callback'),('I will call you tomorrow','callback'),
 ('会尽快跟进','callback'),('I will update you by Friday','callback'),
 ('Let me check on the price in 2 days and get back to you','callback'),
 ('We can help check availability. Could you share more details?',null),
 ('We cannot confirm availability yet.',null),('Please send me the quote',null),
 ('Once you send the floor plan I will send the quote',null),('Can you send a quotation?',null),
 ('I will not send you a quote',null),('We can review it',null),('We need the quotation from you',null),
 ('I will need your quotation first',null),('We cannot promise to call you.',null),
 ('Let me know if you have questions about the quotation',null),('Will you send us a quotation?',null),
 ('The contractor will check with you if necessary',null),('I can arrange a visit if you like.',null),
 ('Thank you',null),('Your quotation has been sent.',null),('We will clearly state in the quotation whether disposal is included.',null)
), deadlines(body,expected) as (values
 ('tomorrow','2026-12-26 17:00'),('tmr morning','2026-12-26 10:00'),('tomorrow by 2.30pm','2026-12-26 14:30'),
 ('by Monday','2026-12-28 17:00'),('today by 4pm','2026-12-25 16:00'),
 ('by 12 noon tomorrow','2026-12-26 12:00'),('by 12pm','2026-12-25 12:00'),
 ('明天早上','2026-12-26 10:00'),('within 20 minutes','2026-12-25 11:20'),
 ('within 2 hours','2026-12-25 13:00'),('in 2 days','2026-12-27 17:00'),('in two days','2026-12-27 17:00'),
 ('today','2026-12-25 17:00'),('shortly','2026-12-25 12:00'),('','2026-12-25 15:00')
),chases(body,expected) as (values
 ('hi.. have any update??',true),('有消息吗',true),('Still waiting for your reply',true),
 ('Following up on this',true),('Any progress?',true),('Any news about my quote?',true),
 ('Do you do tiling?',false),('Thank you, no updates needed',false),('Any updates are appreciated',true)
), results as (
 select 'promise' k,body,cc18.promise(body) is not distinct from expected ok from promises
 union all select 'deadline',body,cc18.by_when('2026-12-25 11:00+08',body,4) at time zone 'Asia/Singapore'=expected::timestamp from deadlines
 union all select 'chase',body,cc18.chase(body)=expected from chases
)
select count(*) checks,count(*)filter(where ok) passed,json_agg(body) filter(where ok is not true) failures from results
