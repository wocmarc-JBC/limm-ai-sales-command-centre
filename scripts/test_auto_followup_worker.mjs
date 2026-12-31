// Exercise the real cron, classifier, Supabase query builder and template adapter.
// Every transport is isolated. No network or production credentials are used.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createClient } from "@supabase/supabase-js";
import "./cc_replay_runtime.mjs";
const require=createRequire(import.meta.url);
for (const key of Object.keys(process.env))
  if (/WHATSAPP|SUPABASE|META_|OPENAI|RESEND|ZOHO|HANDOFF|CRON_SECRET|QA_E2E|CC_AI_HOLD/.test(key)) delete process.env[key];
Object.assign(process.env,{
  WHATSAPP_WABA_ID:"10000000",WHATSAPP_PHONE_NUMBER_ID:"10000001",WHATSAPP_ACCESS_TOKEN:"offline",
  WHATSAPP_LIVE_INBOUND_ENABLED:"true",WHATSAPP_PUBLIC_AUTO_REPLY_ENABLED:"true",
  WHATSAPP_TEST_AUTO_REPLY_ENABLED:"true",WHATSAPP_TEST_MODE:"false",WHATSAPP_APP_SECRET:"offline",
  VERCEL_ENV:"production",CRON_SECRET:"offline-only"
});
const {CHOICE_BODY,CHOICE_TEMPLATE,OPTIONS}=require("@/lib/whatsapp-followup-options");
const admin=require("@/lib/data/supabase-admin");
const audit=require("@/lib/data/audit-repository");
const delivery=require("@/lib/data/verified-completion-repository");
const messages=require("@/lib/data/lead-messages-repository");
const {runAutomaticApprovedTemplateFollowups:run}=require("@/lib/whatsapp-auto-template-followups");
const {GET}=require("@/app/api/operations/whatsapp-template-followups/route");
const scope="00000000-0000-4000-8000-000000000001";
const uid=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const start=Date.parse("2027-01-01T01:15:00Z");
let now=start;
Date.now=()=>now;
const ago=h=>new Date(start-h*3600000).toISOString();
const reply=(x,status=200)=>new Response(JSON.stringify(x),{status,headers:{"content-type":"application/json"}});
const validTemplate=()=>({name:CHOICE_TEMPLATE,language:"en_US",category:"MARKETING",status:"APPROVED",
  components:[{type:"BODY",text:CHOICE_BODY},{type:"BUTTONS",buttons:OPTIONS.map(({text})=>({type:"QUICK_REPLY",text}))}]});
const flag="WHATSAPP_TEMPLATE_FOLLOWUPS_AUTO_ENABLED";
let db,checks=0;
function reset(patch={}) {
  now=start;
  db={opted:true,consents:1,age:36,lead:{},consent:{},inbound:{},calls:0,approved:validTemplate(),
    sent:[],ledger:new Map(),audits:[],receipts:[],saved:[],violations:[],...patch};
}
const broken=()=>reply({message:"offline fault"},400);
async function transport(url,o){
  const u=new URL(url),p=u.searchParams,table=u.pathname.split("/").at(-1);
  const eq=k=>p.get(k)?.replace(/^eq\./,"");
  const method=o.method??"GET";
  const body=o.body && JSON.parse(o.body);
  const guard=(ok,label)=>{if(!ok)db.violations.push(label)};
  guard(u.hostname==="fixture.invalid","no network");
  if(table==="companies"){
    guard(eq("slug")==="limm-works","tenant");
    return db.tenantFault?broken():reply({id:scope,slug:"limm-works"});
  }
  if(table==="whatsapp_v16_1_policy_block_state"){
    guard(body.p_company_id===scope,"rpc scope");
    return reply(db.policyFault?{}:{blocked:!!db.policy});
  }
  if(method==="GET")guard(eq("company_id")===scope,"scope "+table);
  if(table==="whatsapp_followup_consents"){
    guard(eq("category")==="MARKETING","marketing only");
    const one=eq("lead_id");
    if(!one)guard(eq("status")==="OPTED_IN","opt-in filter");
    if(db.registryFault)return broken();
    const record=id=>({company_id:scope,lead_id:id,category:"MARKETING",status:db.opted?"OPTED_IN":"OPTED_OUT",
      consented_at:ago(40),source:"whatsapp_enquiry_reply",recorded_by:null,
      evidence:JSON.stringify({scope:"LIMM Works WhatsApp renovation enquiry and quotation only",
        promptId:uid(500),answerId:uid(501),question:"LIMM Works WhatsApp enquiry updates",reply:"YES UPDATES",at:ago(40)}),
      ...db.consent});
    return reply(one?record(one):db.opted?Array.from({length:db.consents},(_,i)=>record(uid(i+1))):[]);
  }
  if(table==="leads"){
    const id=eq("id");
    return reply({id,company_id:scope,phone:"65000"+id.slice(-5),lead_eligible:true,
      conversation_intent:"genuine_new_renovation_lead",conversation_route:"sales_lead",
      desk_section:"client",status:"New Enquiry",sales_stage:"New",
      ...db.lead});
  }
  if(table==="whatsapp_blocklist")return db.blockFault?broken():reply(db.blocked?[{id:uid(77)}]:[]);
  if(table==="lead_messages"){
    if(eq("direction")==="outbound")return reply(db.cooldown?[{id:uid(90)}]:[]);
    if(p.has("created_at"))return reply(db.stop?[{body:db.stop}]:[]);
    const id=eq("lead_id");
    const newest={id:uid(501),company_id:scope,lead_id:id,body:"YES UPDATES",provider_message_id:"wamid.test",
      whatsapp_status:"received",created_at:ago(db.age),provider_timestamp:ago(db.age),
      metadata:{messageType:"text",businessPhoneNumberId:"10000001"},...db.inbound};
    return reply([newest,{...newest,id:uid(450),body:"I need my condo kitchen renovated",created_at:ago(80),provider_timestamp:ago(80)}]);
  }
  if(table==="whatsapp_auto_template_attempts"){
    if(method==="GET")return reply(db.previousAttempt?[{attempt_id:uid(83)}]:[]);
    if(method==="POST"){
      guard(body.company_id===scope && body.status==="reserved","reservation");
      const key=body.lead_id+"-"+body.inbound_message_id;
      if(db.ledger.has(key))return reply({code:"23505"},409);
      if(db.reserveFault)return broken();
      const row={...body,attempt_id:uid(100+db.ledger.size)};
      db.ledger.set(key,row);
      db.afterReserve?.();
      return reply(row,201);
    }
    if(method==="PATCH"){
      const item=[...db.ledger.values()].find(x=>x.attempt_id===eq("attempt_id"));
      guard(!!item,"matching attempt");
      if(db.saveFault && body.status==="accepted")return broken();
      if(item && (!eq("status") || eq("status")===item.status))Object.assign(item,body);
      return reply(item);
    }
  }
  db.violations.push("unexpected "+table);
  return broken();
}
admin.getSupabaseAdminClient=()=>createClient("https://fixture.invalid","offline",{global:{fetch:transport},
  auth:{autoRefreshToken:false,persistSession:false}});
audit.createAuditLog=async r=>{db.audits.push(r);return r};
delivery.beginVerifiedCompletion=async r=>{db.receipts.push(r);return {receiptId:uid(29)}};
messages.saveLeadMessage=async r=>{db.saved.push(r);return r};
globalThis.fetch=async(url,o)=>{
  const u=new URL(url);
  if(u.hostname!=="graph.facebook.com"){db.violations.push("unexpected transport");throw Error("offline");}
  if(o.method==="GET" && u.pathname.endsWith("/message_templates")){
    db.calls++;return reply({data:[db.approved]});
  }
  if(!u.pathname.endsWith("/10000001/messages") || o.method!=="POST")db.violations.push("unexpected endpoint");
  db.sent.push(JSON.parse(o.body));
  if(db.timeout)throw Error("timeout");
  return reply({messages:[{id:"wamid.simulated"}]});
};
async function test(label,patch,expected=0) {
  reset(patch);
  const r=await run();
  assert.equal(db.sent.length,expected,label+" "+JSON.stringify(r));
  assert.deepEqual(db.violations,[],label);
  if(!expected)assert.equal(db.saved.length,0,label);
  checks++;return r;
}
reset();
const request=token=>new Request("https://fixture.invalid/api/operations/whatsapp-template-followups",
  {headers: token?{Authorization:"Bearer "+token}:{}});
assert.equal((await GET(request())).status,401);
assert.equal((await run()).enabled,false);
assert.equal(db.calls,0);
process.env[flag]="true";
for(const k of ["QA_E2E_MODE","WHATSAPP_TEST_MODE"]){
  process.env[k]="true";await test(k,{});process.env[k]="false";
}
reset();
const scheduled=await GET(request("offline-only"));
assert.equal(scheduled.status,200);
assert.equal((await scheduled.json()).providerAccepted,1);
assert.deepEqual(db.violations,[]);
assert.equal(db.sent.length,1);
assert.equal(db.sent[0].type,"template");
assert.equal(db.sent[0].template.name,CHOICE_TEMPLATE);
assert.equal(db.sent[0].template.components.length,3);
assert.equal(db.calls,2);
assert.equal(db.saved[0].whatsappStatus,"accepted");
assert.equal(db.saved[0].metadata.completionStatus,"pending");
assert.equal(db.receipts.length,1);
assert.equal(db.audits.length,1);
assert.equal([...db.ledger.values()][0].status,"accepted");
await run();assert.equal(db.sent.length,1);
for(const [k,v] of Object.entries({is_spam:true,is_test:true,deleted_at:ago(1),archived_at:ago(1),lost_date:ago(1),
  project_id:uid(66),won_date:ago(1),duplicate_of:uid(3),bot_paused:true,needs_marcus:true,boss_approval_needed:true,
  desk_section_manual_override:true,intent_manual_override:"genuine_new_renovation_lead",desk_section:"supplier",
  conversation_intent:"other",conversation_route:"recruitment_review",lead_eligible:false,sales_stage:"Archived",
  status:"Lost",phone:"invalid"}))await test(k,{lead:{[k]:v}});
for(const [name,patch] of Object.entries({
  noPermission:{opted:false},missingProof:{consent:{evidence:""}},staleProof:{consent:{source:"import"}},
  future:{consent:{consented_at:ago(-4)}},foreign:{consent:{company_id:uid(9)}},
  missingTimestamp:{inbound:{provider_timestamp:null}},unverified:{inbound:{provider_message_id:"missing-provider-id-1"}},
  failedInbound:{inbound:{whatsapp_status:"failed"}},wrongNumber:{inbound:{metadata:{businessPhoneNumberId:"other"}}},
  defer:{inbound:{body:"Contact me later"}},stop:{stop:"STOP"},withdraw:{stop:"不要再联系我"},block:{blocked:true},
  cooldown:{cooldown:true},ambiguousPrior:{previousAttempt:true},blockFault:{blockFault:true},policy:{policy:true},policyUnknown:{policyFault:true},
  reserveFault:{reserveFault:true},paused:{approved:{...validTemplate(),status:"PAUSED"}},tampered:{approved:{...validTemplate(),components:[]}}
}))await test(name,patch);
for(const age of [0,24,24.99,25,36,71,71.001,85])await test("hours "+age,{age},age>=25&&age<=71?1:0);
for(const [label,change] of Object.entries({revoked:{opted:false},differentConsent:{consent:{consented_at:ago(12)}},
  lateStop:{stop:"NO UPDATES"},laterReply:{inbound:{id:uid(650)}},blocked:{blocked:true},newOwner:{lead:{bot_paused:true}},
  changedNumber:{lead:{phone:"6500000009"}},paused:{approved:{...validTemplate(),status:"PAUSED"}},
  manualTemplate:{cooldown:true},newPolicyBlock:{policy:true},laterTime:{inbound:{provider_timestamp:ago(4)}}}))
  await test(label,{afterReserve:()=>Object.assign(db,change)});
for(const source of ["website_form","signed_document","whatsapp_explicit","other_documented"])
  await test(source,{consent:{source,recorded_by:uid(6),evidence:"Documented WhatsApp enquiry opt-in"}},1);
await test("Chinese",{inbound:{body:"同意跟进"}},1);
await test("live ceiling",{consents:8},5);
const rejected=await test("timeout",{consents:8,timeout:true},5);
assert.equal(rejected.failed,5);
assert([...db.ledger.values()].every(x=>x.status==="unknown"));
reset({timeout:true});await run();await run();assert.equal(db.sent.length,1);
reset({saveFault:true});assert.equal((await run()).failed,1);await run();assert.equal(db.sent.length,1);
reset();await Promise.all([run(),run()]);assert.equal(db.sent.length,1);
for(const field of ["registryFault","tenantFault"]){
  reset({[field]:true});await assert.rejects(()=>run());assert.equal(db.sent.length,0);
}
console.log("PASS scheduled worker",checks,"cases plus authorization, concurrent runs, uncertain provider and storage outcomes, zero network calls");

// Carry the actual preference recorder's evidence through to the worker.
const reg=require("@/lib/data/whatsapp-consent-repository");
const {getMockStore}=require("@/lib/data/mock-store");
const {CONSENT_VERSION,UPDATES_EN,UPDATES_ZH}=require("@/lib/whatsapp-followup-consent");
const store=getMockStore(),leadId=uid(1);
store.leads.unshift({id:leadId,deskSection:"client",status:"New Enquiry",leadEligible:true,conversationRoute:"sales_lead",conversationIntent:"genuine_new_renovation_lead",phone:"6500000001"});
for(const [offer,word] of [[UPDATES_EN,"YES UPDATES"],[UPDATES_ZH,"同意跟进"]]){
  reset();
  delete store.settings["enquiry-consent:"+leadId];
  const prompt={leadId,channel:"whatsapp",direction:"outbound",id:uid(450),body:"Do you have the floor plan?\n\n"+offer,createdAt:ago(38),providerMessageId:"wamid.offer",safeToSend:true,whatsappStatus:"read",metadata:{followupConsentPrompt:CONSENT_VERSION,aiGeneratedReply:true,businessPhoneNumberId:"10000001"}};
  const answer={leadId,channel:"whatsapp",direction:"inbound",id:uid(501),body:word,createdAt:ago(36),providerTimestamp:ago(36),providerMessageId:"wamid.test",whatsappStatus:"received",metadata:{businessPhoneNumberId:"10000001",messageType:"text"}};
  const vague={...answer,body:"Yes",id:uid(460),createdAt:ago(37),providerTimestamp:ago(37),providerMessageId:"wamid.project"};
  assert.equal(await reg.recordPreference(vague,[prompt,vague]),false);
  assert.equal(reg.mockPreference(leadId),undefined);
  assert(await reg.recordPreference(answer,[answer,vague,prompt]));
  const pref=reg.mockPreference(leadId);
  assert.equal(pref.status,"OPTED_IN");
  db.consent={...pref,company_id:scope};
  db.inbound={body:word};
  assert.equal((await run()).providerAccepted,1);
  assert.equal(db.sent[0].template.name,CHOICE_TEMPLATE);
  const stop={...answer,id:uid(530),body:"STOP",providerMessageId:"wamid.stop",createdAt:ago(34),providerTimestamp:ago(34)};
  assert(await reg.recordPreference(stop,[stop,answer,vague,prompt]));
  const out=reg.mockPreference(leadId);
  assert.equal(out.status,"OPTED_OUT");
  reset({consent:{...out,company_id:scope}});
  assert.equal((await run()).providerAccepted,0);
  assert.equal(db.sent.length,0);
}
console.log("PASS both languages: ordinary project answer, verified keyword, actual preference record, eligible timed template, STOP, no further send");
