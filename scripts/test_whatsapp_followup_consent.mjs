import fs from "node:fs";
import path from "node:path";
import Module from "node:module";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const ts = require("typescript");
const originalResolveFilename = Module._resolveFilename;
Module._resolveFilename = function resolveAlias(request, parent, isMain, options) {
  if (request.startsWith("@/")) {
    const target = path.join(ROOT, request.slice(2));
    if (fs.existsSync(target)) return target;
    if (fs.existsSync(`${target}.ts`)) return `${target}.ts`;
    if (fs.existsSync(`${target}.tsx`)) return `${target}.tsx`;
  }
  return originalResolveFilename.call(this, request, parent, isMain, options);
};
require.extensions[".ts"] = function compileTs(module, filename) {
  const output = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
    fileName: filename
  }).outputText;
  module._compile(output, filename);
};

import assert from "node:assert/strict";
// Isolated process. No database, message transport, email or live credentials.
for (const key of Object.keys(process.env)) {
  if (/SUPABASE|WHATSAPP|OPENAI|RESEND|HANDOFF|ZOHO|META_/.test(key)) delete process.env[key];
}
let network=0;
globalThis.fetch=async()=>{network++; throw Error("Network disabled for sender-role tests");};
const originalLoad=Module._load;
Module._load=function(request,...args){if(request==="server-only") return {};return originalLoad.call(this,request,...args)};
const config=require("@/lib/whatsapp-config");
config.getWhatsAppRuntime=()=>({liveInboundEnabled:true,testAutoReplyEnabled:true,autoReplyModeAllowed:true,credentialsReady:true,testMode:true,closedTestAutoReplyAllowed:true});
const {getMockStore}=require("@/lib/data/mock-store");
const history=require("@/lib/data/lead-messages-repository");
const controls=require("@/lib/data/whatsapp-lead-control-repository");
const locks=require("@/lib/data/whatsapp-conversation-lock-repository");
const concurrency=require("@/lib/whatsapp-conversation-concurrency");
const facts=require("@/lib/data/leads-repository");
const {classifyWhatsAppHandoffTier:tier}=require("@/lib/whatsapp-handoff-tier");
require("@/lib/handoff-email").processWhatsAppHandoffEmail=async input=>{const t=tier(input);return {tier:t.tier,pauseAfterReply:false,triggered:false,sent:false,reasons:t.reasons,trace:{}}};
const {handleWhatsAppInboundMessage:handle}=require("@/lib/whatsapp-auto-reply");
assert.equal(require("@/lib/data/data-source").getDataMode(),"Mock Mode");
const silent=()=>{};
const output=console.log;
console.log=console.info=console.error=console.warn=silent;
const store=getMockStore(),sent=[];
let count=0,turn=0,extracted=0,blocked=0;
const fake={sendReply:async(to,body)=>{sent.push(body);return {providerMessageId:"qa-out-"+sent.length,mode:"test"}}};
const { orchestrateWhatsAppConversationReply: plan } = require("@/lib/whatsapp-reply-decision");
const { scoreWhatsAppReplyQuality: judge } = require("@/lib/whatsapp-reply-quality-scoreboard");
const { validateWhatsAppAutoReply: safe } = require("@/lib/whatsapp-safety");
const { parseWhatsAppInbound: parse } = require("@/lib/whatsapp-parser");
const policy = require("@/lib/whatsapp-followup-consent");
const repo = require("@/lib/data/whatsapp-consent-repository");
const { CONSENT_VERSION, ASK_EN, ASK_ZH, preferenceTurn, isWithdrawal } = policy;
assert.deepEqual(policy.consentChecks(),{passed:16,total:16});
const t = Date.now()-60000;
const iso = ms=>new Date(t+ms).toISOString();
const buyer={id:"client",phone:"",division:"LIMM Works",status:"New Enquiry",source:"WhatsApp",
  clientName:"QA",leadEligible:true,deskSection:"client",conversationIntent:"genuine_new_renovation_lead",
  conversationRoute:"sales_lead",serviceType:"",scopeSummary:"",riskFlags:[],missingInfo:[],intakeProfile:{},createdAt:iso(0)};
function item(body,ms=10000,patch={}) {
  return {id:"id-"+ms,leadId:buyer.id,direction:"inbound",channel:"whatsapp",body,
    providerMessageId:"wamid."+ms,createdAt:iso(ms),providerTimestamp:iso(ms),whatsappStatus:"received",
    metadata:{messageType:"text",businessPhoneNumberId:"synthetic"},...patch};
}
const prompt=item("I’ll ask Marcus to review your kitchen plans.\n\n"+ASK_EN,0,{
  direction:"outbound",safeToSend:true,providerTimestamp:null,whatsappStatus:"delivered",
  metadata:{aiGeneratedReply:true,followupConsentPrompt:CONSENT_VERSION,businessPhoneNumberId:"synthetic"}
});
let replays=0;
function check(body,expected,patch={},ask=prompt,extra=[]) {
  const msg=item(body,10000,patch);
  const a=preferenceTurn(msg,[ask,...extra,msg]);
  assert.equal(a?.status??null,expected,JSON.stringify({body,expected,patch,ask:ask.id}));
  replays++;
}
for(const text of ["yes","YES!","Yes, please","Yes you can","sure","yes, thanks","Yes please follow up","can","yes pls","Yes, please do.","可以","可以的","同意","可以跟进","好，可以"]) check(text,"OPTED_IN");
for(const text of ["No","No thanks","no, thank you","No please","No need","不用了","不要","不同意","不可以","No, please don't"]) check(text,"OPTED_OUT");
for(const text of ["OK","ok thanks","alright","noted","maybe","maybe later","not now","👍","好的","Thanks","later"]) check(text,"UNSURE");
for(const text of ["Yes?","yes but only by email","no problem","yes to the kitchen","yes 3pm","yes and no","sure?","Can you quote?","I agree to the price","Yes, only if free","not yes","yes please call instead","can meet friday","why?","Yes. Here's my address","we supply tiles","可以报价吗","可以，但是不要发信息给我吗"]) assert.notEqual(preferenceTurn(item(text),[item(text),prompt])?.status,"OPTED_IN",text),replays++;
for(const text of ["stop","Please stop","STOP!","Stop please","please don't message me again","do not contact","unsubscribe","no more messages","Remove my number","opt out","No longer interested","不要再联系我","别再发消息了","停止联系","Please stop following up","don't follow up","Please don't WhatsApp me"]) {
  assert(isWithdrawal(text),text);
  const stop=item(text);
  assert.equal(preferenceTurn(stop,[stop])?.status,"OPTED_OUT",text);replays++;
}
for(const text of ["bus stop","stop work on Friday","don't stop work","please stop by tomorrow","no need to hack","no need for cabinets","can you stop the leak?","我要停止施工","I am not interested in tiles"]) {
  assert(!isWithdrawal(text),text);replays++;
}
for(const patch of [{providerTimestamp:null},{providerMessageId:""},{providerTimestamp:iso(-1)},{providerTimestamp:iso(86400001)},
 {metadata:{messageType:"image"}},{metadata:{messageType:"audio"}},{metadata:{messageType:"text",quotedProviderMessageId:"elsewhere"}},
 {metadata:{messageType:"text",businessPhoneNumberId:"different"}},{channel:"email"},{direction:"outbound"},{leadId:"another"}]) check("Yes",null,patch);
for(const patch of [{whatsappStatus:"failed"},{providerMessageId:""},{direction:"inbound"},{safeToSend:false},{metadata:{}},
 {body:"Can you come tomorrow?\n\n"+ASK_EN},{body:"Can we meet?"},{leadId:"another"},{channel:"sms"}]) check("Yes",null,{}, {...prompt,...patch});
check("Yes",null,{metadata:{messageType:"text",forwarded:true}});
check("No thanks","OPTED_OUT",{}, {...prompt,metadata:{templateSend:true,templateCategory:"MARKETING"}});
check("Yes",null,{}, {...prompt,metadata:{templateSend:true,templateCategory:"MARKETING"}});
check("yes",null,{},prompt,[item("I want a kitchen",5000)]);
check("yes",null,{},prompt,[item("Is 3pm OK?",5000,{direction:"outbound"})]);
check("yes","AWAITING_DELIVERY",{}, {...prompt,whatsappStatus:"accepted"});
check("yes","OPTED_IN",{metadata:{messageType:"text",quotedProviderMessageId:prompt.providerMessageId}}, {...prompt,whatsappStatus:"accepted"});
check("可以","OPTED_IN",{}, {...prompt,body:"谢谢，团队会查看您的资料。\n\n"+ASK_ZH});
// Mixed-purpose reply. Only the separate, explicit command grants permission.
assert.match(policy.UPDATES_EN,/LIMM Works.*WhatsApp.*enquiry.*quote.*YES UPDATES.*STOP/);
assert.match(policy.UPDATES_ZH,/LIMM Works.*WhatsApp.*同意跟进.*STOP/);
const early={...prompt,body:"Do you have a floor plan?\n\n"+policy.UPDATES_EN};
const mobile={messageType:"text",businessPhoneNumberId:"synthetic"};
for(const word of ["YES UPDATES","yes updates!","Yes   Updates.","同意跟进"]) check(word,"OPTED_IN",{},early);
check("同意跟进","OPTED_IN",{}, {...early,body:"有平面图吗？\n\n"+policy.UPDATES_ZH});
for(const word of ["yes","yes please","can","可以","同意","OK","No","不可以","No thanks","YES UPDATES?","YES UPDATES only by email","I said YES UPDATES","同意跟进吗","STOP work","yes to a meeting"]) check(word,null,{},early);
for(const word of ["STOP","no updates","no more updates please","不要跟进"]) check(word,"OPTED_OUT",{},early);
for(const patch of [{providerTimestamp:null},{providerTimestamp:iso(-1)},{providerMessageId:""},{whatsappStatus:"failed"},{leadId:"wrong"},
  ...[{messageType:"text"},{...mobile,forwarded:true},{...mobile,quotedProviderMessageId:"wrong"},{...mobile,messageType:"button"},
      {...mobile,followupChoice:"yes"},{...mobile,businessPhoneNumberId:"different"}].map(metadata=>({metadata}))])
  check("YES UPDATES",null,patch,early);
for(const patch of [{whatsappStatus:"failed"},{safeToSend:false},{body:"Reply YES UPDATES"},
  ...[{aiGeneratedReply:false},{businessPhoneNumberId:""},{followupConsentPrompt:"limm-enquiry-20261225.2"}].map(m=>({metadata:{...early.metadata,...m}}))])
  check("YES UPDATES",null,{}, {...early,...patch});
check("YES UPDATES","AWAITING_DELIVERY",{}, {...early,whatsappStatus:"sent"});
check("YES UPDATES","OPTED_IN",{metadata:{...mobile,quotedProviderMessageId:early.providerMessageId}}, {...early,whatsappStatus:"sent"});
check("YES UPDATES","OPTED_IN",{},early,[item("Yes",3000),item("My plan is on the way",5000)]);
for(const intervening of [item("STOP",5000),item("Contact me later",5000),item("Another question?",5000,{direction:"outbound"})])
  check("YES UPDATES",null,{},early,[intervening]);
for(const version of ["limm-enquiry-20261225.1","limm-enquiry-20261225.2"])
  check("Yes","OPTED_IN",{}, {...prompt,metadata:{...prompt.metadata,followupConsentPrompt:version}});
const stale=item("YES UPDATES",86400001);
assert.equal(preferenceTurn(stale,[early,stale]),null);
const [quoted]=parse({entry:[{changes:[{value:{messages:[{id:"x",from:"123",type:"text",text:{body:"Yes"},context:{id:"earlier"}}]}}]}]});
assert.equal(quoted.quotedProviderMessageId,"earlier");
const inquiry="I need a quote for my condo kitchen";
function run(text,patch={},messages=[],allowed=true) {
  const current=item(text);
  return plan({lead:{...buyer,...patch},inboundMessageText:text,inboundMessageType:"text",previousMessages:[current,...messages],
    providerMessageId:current.providerMessageId,autoReplyEnabled:true,openAiEnabled:false,canAskFollowup:allowed});
}
for(const text of [inquiry,"I want to renovate my HDB kitchen and two bathrooms","I need a quotation for my condo kitchen."]) {
  const a=run(text);
  assert(a.shouldReply && a.replyText.endsWith(ASK_EN),JSON.stringify([text,a.intent,a.replyText]));
  assert.equal(a.blackBoxTrace.followupConsentPrompt,CONSENT_VERSION);
  assert.equal(a.replyText.match(/\?/g)?.length,1);
  assert(a.replyText.length<370 && a.replyText.split(/\n\n/).length<=2);
  assert(safe(a.replyText).ok);
  assert.doesNotMatch(a.replyText,/unknown|pending review|not provided|free consultation|marketing|opt.in|consent|24.hours?|\{\{/i);
  const score=judge({clientMessage:text,reply:a.replyText,decision:a,lead:buyer,previousMessages:[item(text)],scenario:"price_question"});
  assert(score.overallScore>=90,JSON.stringify([score.overallScore,score.failedRules,a.replyText]));
  replays++;
}
for(const text of ["Hi","Thanks","Stop","I need a kitchen renovation","I want to renovate my condo","Can we meet on Sunday?","I already told you","??","Do you see my floor plan?","How much to renovate my kitchen?","Can we hack this wall?","Is approval needed?","Any update?","I want a job","We supply tiles","I want to send our price list","Can I see your portfolio?","I want to speak to your boss","I will send later","I am not interested","My budget is $100k","I want to sell you a quote","Renovation work available?"]) {
  assert(!run(text).replyText.includes(ASK_EN),text);replays++;
}
for(const patch of [{botPaused:true},{isSpam:true},{isTest:true},{archivedAt:iso(0)},{deletedAt:iso(0)},{projectId:"old"},
 {salesStage:"Lost"},{status:"Won"},{deskSection:"supplier"},{deskSection:"review"},{leadEligible:false}]) {
  assert(!run(inquiry,patch).replyText.includes(ASK_EN),JSON.stringify(patch)); replays++;
}
assert(!run(inquiry,{},[],false).replyText.includes(ASK_EN));
assert(!run(inquiry,{},[prompt]).replyText.includes(ASK_EN));
assert(!run(inquiry,{},[item("STOP",0)]).replyText.includes(ASK_EN));
output("PASS",replays,"preference and sales replays including human-feel checks");

// Full durable-handler path, with no credentials and a recording transport.
concurrency.settleWhatsAppInboundBurst=async()=>{};
const inbound=(text,senderPhone=String(11000000+(++count)),other={})=>({
  text,senderPhone,providerMessageId:"wamid.in."+(++turn),type:"text",
  timestamp:new Date().toISOString(),caption:"",filename:"",mimeType:"",mediaId:"",businessPhoneNumberId:"synthetic",contactName:"QA",...other});
const originalNow=Date.now;
const oldWindow=inbound(inquiry,undefined,{timestamp:new Date(Date.now()-25*3600*1000).toISOString()});
const beforeWindow=sent.length;
await handle(oldWindow,fake);
assert.equal(sent.length,beforeWindow,"closed window must not allow even a consent request");
const livePrompt=async(status="delivered",text=inquiry)=>{
  const request=inbound(text);
  const before=sent.length;
  const result=await handle(request,fake);
  const lead=store.leads.find(l=>l.id===result.leadId);
  const row=store.leadMessages.find(m=>m.leadId===lead.id && m.direction==="outbound");
  assert(row?.body.endsWith(ASK_EN),JSON.stringify([result.reason,lead.status,lead.deskSection,row?.body]));
  assert.equal(sent.length,before+1);
  assert.equal(row.metadata.followupConsentPrompt,CONSENT_VERSION);
  assert.equal(repo.mockPreference(lead.id),undefined);
  row.createdAt=new Date(originalNow()-2000).toISOString();
  const previous=store.leadMessages.find(m=>m.providerMessageId===request.providerMessageId);
  previous.createdAt=previous.providerTimestamp=new Date(originalNow()-4000).toISOString();
  row.whatsappStatus=status;
  return {lead,row,request};
};
for(const [reply,expected,pause] of [["Yes, please","OPTED_IN",true],["可以","OPTED_IN",false],["No thanks","OPTED_OUT",false],["OK",undefined,false],["Maybe later",undefined,true],["Yes","OPTED_IN",false]]){
  const {lead,row}=await livePrompt();
  if(pause) lead.botPaused=true;
  const n=sent.length;
  const message=inbound(reply,lead.phone);
  const result=await handle(message,fake);
  assert.equal(result.reason,"followup_preference_only");
  assert.equal(sent.length,n);
  const saved=repo.mockPreference(lead.id);
  assert.equal(saved?.status,expected,reply);
  assert.equal(lead.deskSection,"client");
  assert.equal(Boolean(lead.botPaused),pause);
  if(saved) {
    const proof=JSON.parse(saved.evidence);
    assert.equal(proof.question,ASK_EN);
    assert.equal(proof.promptId,row.id);
    assert.equal(proof.reply,reply);
    assert.equal(saved.consented_at,message.timestamp);
    assert.equal(saved.category,"MARKETING");
    assert.equal(store.auditLogs.filter(a=>a.metadata.answerId===proof.answerId && a.metadata.readBack).length,1);
  }
  assert.equal((await handle(message,fake)).status,"ignored_duplicate");
  assert.deepEqual(repo.mockPreference(lead.id),saved);
  assert.equal(sent.length,n);
  assert(!await repo.canAskFollowup(lead,[]));
  if(expected==="OPTED_IN") {
    const stop=inbound("Please don't contact me again",lead.phone);
    await handle(stop,fake);
    assert.equal(repo.mockPreference(lead.id)?.status,"OPTED_OUT");
    await handle(message,fake);
    assert.equal(repo.mockPreference(lead.id)?.status,"OPTED_OUT");
    assert.equal(sent.length,n);
  }
}
const late=await livePrompt("accepted");
const answer=inbound("yes",late.lead.phone);
await handle(answer,fake);
assert.equal(repo.mockPreference(late.lead.id),undefined);
late.row.whatsappStatus="delivered";
await repo.reconcilePreference(late.row);
assert.equal(repo.mockPreference(late.lead.id)?.status,"OPTED_IN");
const countAudits=store.auditLogs.length;
await repo.reconcilePreference(late.row);
assert.equal(store.auditLogs.length,countAudits);
const refused=await livePrompt("accepted");
await handle(inbound("yes",refused.lead.phone),fake);
await handle(inbound("STOP",refused.lead.phone),fake);
refused.row.whatsappStatus="read";
await repo.reconcilePreference(refused.row);
assert.equal(repo.mockPreference(refused.lead.id)?.status,"OPTED_OUT");
const seller=await livePrompt();
Object.assign(seller.lead,{deskSection:"supplier",leadEligible:false});
await handle(inbound("yes",seller.lead.phone),fake);
assert.equal(repo.mockPreference(seller.lead.id),undefined);
const old=await livePrompt();
const other=inbound("Yes",old.lead.phone,{quotedProviderMessageId:"old-invoice"});
await handle(other,fake);
assert.equal(repo.mockPreference(old.lead.id),undefined);
const stopped=await livePrompt();
await handle(inbound("unsubscribe",stopped.lead.phone),fake);
assert.equal(repo.mockPreference(stopped.lead.id)?.status,"OPTED_OUT");
const failed=await livePrompt("failed");
await handle(inbound("Yes",failed.lead.phone),fake);
assert.equal(repo.mockPreference(failed.lead.id),undefined);
const noAsk=["We supply marble for condo renovation","Looking for tiling work","Can we meet?","Hi","I would like to know the property type","STOP"];
for(const text of noAsk) {
  const n=sent.length;
  const x=await handle(inbound(text),fake);
  assert(!sent.slice(n).join(" ").includes(ASK_EN));
  assert.notEqual(repo.mockPreference(x.leadId)?.status,"OPTED_IN");
}
process.env.WHATSAPP_FOLLOWUP_CONSENT_ENABLED="false";
let n=sent.length;
await handle(inbound(inquiry),fake);
assert.equal(sent.length,n+1);
assert(!sent.at(-1).includes(ASK_EN));
assert.equal(network,0);
output("PASS consent handler, pause, replay, opt-out, delivery order, role changes, switch and suppression;",turn,"synthetic events, zero network calls");

// Exercise the production repository via the real Supabase query builder.
// An isolated in-memory transport checks tenant scope and simulates faults.
delete process.env.WHATSAPP_FOLLOWUP_CONSENT_ENABLED;
const {createClient}=require("@supabase/supabase-js");
const src=require("@/lib/data/data-source");
const adminModule=require("@/lib/data/supabase-admin");
const audit=require("@/lib/data/audit-repository");
const memory={registry:null,events:[],queries:0,mode:""};
const respond=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}});
async function transport(url,options) {
  const target=new URL(url), q=target.searchParams;
  memory.queries++;
  assert.equal(target.hostname,"consent-fixture.invalid");
  const table=target.pathname.split("/").at(-1);
  if(table==="leads") {
    assert.equal(q.get("companies.slug"),"eq.limm-works");
    assert.equal(q.get("id"),"eq.client");
    if(memory.mode==="unavailable") return respond({message:"unavailable"},400);
    return respond([{id:"client",company_id:"tenant",desk_section:"client",conversation_intent:buyer.conversationIntent,
      conversation_route:buyer.conversationRoute,lead_eligible:true,whatsapp_followup_consents:memory.registry?[memory.registry]:[]}]);
  }
  if(table==="lead_messages") {
    assert.equal(q.get("lead_id"),"eq.client");assert.equal(q.get("company_id"),"eq.tenant");
    if(memory.mode==="old-cohort")return respond([{direction:"inbound",capture:"limm-enquiry-20261225.2"}]);
    if(memory.mode==="intake")return respond([{direction:"inbound",capture:CONSENT_VERSION}]);
    if(memory.mode==="old-prompt")return respond([{direction:"outbound",ask:CONSENT_VERSION}]);
    if(memory.mode==="old-stop")return respond([{direction:"inbound",body:"don't message me"}]);
    if(memory.mode==="incomplete")return respond(Array(251).fill({direction:"inbound",body:"ordinary"}));
    return respond([]);
  }
  assert.equal(table,"whatsapp_followup_consents");
  if(options.method==="POST") {
    const body=JSON.parse(options.body);
    assert.equal(body.company_id,"tenant"); assert.equal(body.lead_id,"client");
    assert.equal(q.get("on_conflict"),"company_id,lead_id,category");
    assert.equal(body.category,"MARKETING");
    assert.equal(body.source,"whatsapp_enquiry_reply");
    const insertOnly=options.headers.get("Prefer").includes("ignore-duplicates");
    assert.equal(insertOnly,body.status==="OPTED_IN");
    if(memory.mode==="save-fail")return respond({message:"insert rejected"},400);
    if(memory.mode==="race")memory.registry={...body,status:"OPTED_OUT"};
    if(!insertOnly || !memory.registry)memory.registry=body;
    return new Response(null,{status:201});
  }
  assert.equal(q.get("lead_id"),"eq.client");assert.equal(q.get("company_id"),"eq.tenant");assert.equal(q.get("category"),"eq.MARKETING");
  return memory.mode==="mismatch"?respond({...memory.registry,evidence:"mismatch"}):respond(memory.registry);
}
const fixture=createClient("https://consent-fixture.invalid","offline-only",{global:{fetch:transport},auth:{persistSession:false,autoRefreshToken:false}});
adminModule.getSupabaseAdminClient=()=>fixture;
src.getDataMode=()=>"Supabase Mode";
audit.createAuditLog=async e=>memory.events.push(e);
const yesTurn=item("Yes");
for(const failure of ["unavailable","old-prompt","old-stop","incomplete"]) {
  memory.mode=failure;
  assert(!await repo.canAskFollowup(buyer,[]),failure);
}
memory.mode="";
assert(await repo.canAskFollowup(buyer,[]));
const freshLead=[item(inquiry,0,{metadata:{...mobile,consentCaptureVersion:CONSENT_VERSION}})];
memory.mode="old-cohort";
assert(!await repo.canAskFollowup(buyer,freshLead));
memory.mode="intake";
assert(await repo.canAskFollowup(buyer,freshLead));
assert(!await repo.canAskFollowup({...buyer,leadEligible:false},freshLead));
memory.mode="";
for(const failure of ["save-fail","mismatch"]){
  memory.mode=failure;
  await assert.rejects(()=>repo.recordPreference(yesTurn,[yesTurn,prompt]),/consent_save/);
  assert.equal(memory.events.length,0);
  memory.registry=null;
}
memory.mode="race";
await repo.recordPreference(yesTurn,[yesTurn,prompt]);
assert.equal(memory.registry.status,"OPTED_OUT");
assert.equal(memory.events.length,0);
memory.registry=null;memory.mode="";
assert(await repo.recordPreference(yesTurn,[yesTurn,prompt]));
assert.equal(memory.registry.status,"OPTED_IN");
assert(!await repo.canAskFollowup(buyer,[]));
const cancel=item("Stop please",20000);
assert(await repo.recordPreference(cancel,[cancel,yesTurn,prompt]));
assert.equal(memory.registry.status,"OPTED_OUT");
await repo.recordPreference(yesTurn,[yesTurn,prompt]);
assert.equal(memory.registry.status,"OPTED_OUT");
assert.deepEqual(memory.events.map(e=>e.metadata.status),["OPTED_IN","OPTED_OUT"]);
assert.equal(network,0);
output("PASS service client, tenant checks, historical holds, write failure, read-back, withdrawal and race protection;",memory.queries,"offline requests");
