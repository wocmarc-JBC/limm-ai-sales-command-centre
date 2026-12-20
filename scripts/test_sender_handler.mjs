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
const inbound=(body,phone=String(10000000+(++count)))=>({senderPhone:phone,providerMessageId:"qa-in-"+(++turn),text:body,type:"text",timestamp:new Date().toISOString(),caption:"",contactName:"QA",filename:"",mimeType:"",mediaId:"",businessPhoneNumberId:"synthetic"});
const initialFacts=facts.updateLeadFactsFromEvidence;
facts.updateLeadFactsFromEvidence=async(...args)=>{extracted++;return initialFacts(...args)};
const reserve=locks.reserveWhatsAppConversationReply;
let onReserve,onSettle;
locks.reserveWhatsAppConversationReply=async input=>{const r=await reserve(input);if(onReserve) await onReserve(input.leadId);return r};
locks.completeWhatsAppConversationReplyReservation=async input=>{if(input.status==="blocked")blocked++};
concurrency.settleWhatsAppInboundBurst=async()=>{if(onSettle)await onSettle()};
const run=async(m,expected,desk,expectFacts=false)=>{
  const n=sent.length,before=extracted;
  const r=await handle(m,fake);
  const lead=store.leads.find(l=>l.id===r.leadId);
  assert.equal(sent.length-n,expected?1:0,m.text+" "+r.reason+" "+r.status);
  if(expected) {assert.match(sent.at(-1),expected);assert.equal(r.status,"auto_reply_sent");}
  if(desk) assert.equal(lead.deskSection,desk,m.text);
  if(!expectFacts) assert.equal(extracted,before,"unexpected sales fact extraction: "+m.text);
  else assert(extracted>before,m.text);
  if(desk && desk!=="client") assert.equal(lead.leadEligible,false);
  return {r,lead};
};
const first=inbound("Hello, we supply tiles for HDB kitchen projects");
await run(first,/products/i,"supplier");
await run(first,null,"supplier");
await run(inbound("Can I send our price list?",first.senderPhone),null,"supplier");
await run(inbound("HDB and condo renovation work",first.senderPhone),null,"supplier");
const vague=inbound("Boss looking for hacking and renovation work");
await run(vague,/offering/i,"review");
await run(inbound("Our service hacking, demolition and haulage included",vague.senderPhone),null,"job_subcon");
await run(inbound("We do hacking works for contractors"),/team/i,"job_subcon");
await run(inbound("I need a quote for my condo kitchen"),/./,"client",true);
await run(inbound("Are you hiring a plumber?"),/interest/i,"job_subcon");
await run(inbound("我们供应瓷砖和石材"),/谢谢/,"supplier");
await run(inbound("Stop"),null);
await run(inbound("We offer guaranteed crypto investment return"),null);
await run({...inbound(""),type:"document",caption:"We supply quartz countertops for condo renovation"},/products/i,"supplier");
const pause=inbound("We supply tiles");
const paused=await history.upsertWhatsAppLead({phone:pause.senderPhone,latestMessage:""});
Object.assign(store.leads.find(l=>l.id===paused.id),{botPaused:true,deskSection:"supplier",conversationIntent:"vendor_supplier_solicitation",conversationRoute:"vendor_inbox"});
const held=await run(pause,null,"supplier");
assert.equal(held.lead.conversationIntent,"vendor_supplier_solicitation");
const manual=inbound("HDB work");
const manualLead=await history.upsertWhatsAppLead({phone:manual.senderPhone,latestMessage:""});
Object.assign(store.leads.find(l=>l.id===manualLead.id),{deskSection:"supplier",deskSectionManualOverride:true});
await run(manual,null,"supplier");
const failedHistory=history.listRecentLeadMessagesForWebhook;
history.listRecentLeadMessagesForWebhook=async()=>{throw Error("test outage")};
await run(inbound("Can you renovate my condo?"),null);
history.listRecentLeadMessagesForWebhook=failedHistory;
const merged=inbound("Hi");
onSettle=async()=>{
 const lead=store.leads.find(l=>l.phone===merged.senderPhone);
 const m=await history.saveLeadMessage({leadId:lead.id,direction:"inbound",body:"We supply quartz and tiles for kitchen renovations",providerMessageId:"merge-inbound",providerTimestamp:new Date().toISOString(),metadata:{messageType:"text"}});
 store.leadMessages.find(x=>x.id===m.id).createdAt=new Date(Date.now()+1).toISOString();
};
await run(merged,/products/i,"supplier");
onSettle=null;
onReserve=async id=>{Object.assign(store.leads.find(l=>l.id===id),{deskSection:"supplier",leadEligible:false,conversationRoute:"vendor_inbox",conversationIntent:"vendor_supplier_solicitation"})};
await run(inbound("I need a kitchen renovation"),null,"supplier",true);
onReserve=async id=>{store.leads.find(l=>l.id===id).botPaused=true};
await run(inbound("I need a quote for my new HDB"),null,"client",true);
onReserve=async id=>{await history.saveLeadMessage({leadId:id,direction:"inbound",providerMessageId:"newer-seller",body:"We supply tiles",providerTimestamp:new Date().toISOString(),metadata:{messageType:"text"}})};
await run(inbound("Can you renovate my flat?"),null,"client",true);
onReserve=async()=>{controls.getWhatsAppLeadControlState=async()=>null};
await run(inbound("I need kitchen renovation for my BTO"),null,"client",true);
assert.equal(blocked,4);
const {verifiedFollowupBuyer: eligible}=require("@/lib/whatsapp-auto-template-followups");
const stored={id:"qa",conversation_route:"sales_lead",conversation_intent:"genuine_new_renovation_lead",desk_section:"client",lead_eligible:true};
const row=(body,i=0)=>({lead_id:"qa",provider_timestamp:new Date(1700000000000+i).toISOString(),created_at:new Date(1700000000000+i).toISOString(),body});
const quote=row("Can you quote for my kitchen?");
assert(eligible(stored,[quote]));
assert(eligible(stored,[row("Tomorrow",1),quote]));
assert(!eligible(stored,[row("We supply kitchens")]));
assert(!eligible(stored,[row("Condo",1),row("We supply tiles")]));
assert(!eligible(stored,[row("Hi")]));
assert(!eligible(stored,[row("Stop")]));
assert(!eligible(stored,[]));
assert(!eligible(stored,[{...quote,lead_id:"different"}]));
assert(!eligible(stored,[{...quote,provider_timestamp:null}]));
assert(!eligible({...stored,bot_paused:true},[quote]));
assert(!eligible({...stored,desk_section:"supplier"},[quote]));
assert(!eligible({...stored,intent_manual_override:"existing_vendor_or_business_contact"},[quote]));
assert.equal(network,0);
output("PASS 12 automatic follow-up sender checks");
output("PASS",turn+1,"mock inbound handler cases,",blocked,"late holds, zero external calls");
