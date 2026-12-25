import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import Module, {createRequire} from "node:module";
import {fileURLToPath} from "node:url";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const require=createRequire(import.meta.url),ts=require("typescript");
const load=Module._load;
Module._load=function(request,...args){
  if(request==="server-only")return {};
  if(request.startsWith("@/"))return load.call(this,path.join(root,request.slice(2))+".ts",...args);
  return load.call(this,request,...args);
};
require.extensions[".ts"]=(m,filename)=>m._compile(ts.transpileModule(fs.readFileSync(filename,"utf8"),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true}
}).outputText,filename);
for(const k of Object.keys(process.env))if(/SUPABASE|WHATSAPP|OPENAI|RESEND|ZOHO|HANDOFF|META_/.test(k))delete process.env[k];
Object.assign(process.env,{WHATSAPP_WABA_ID:"10000000",WHATSAPP_PHONE_NUMBER_ID:"10000001",WHATSAPP_ACCESS_TOKEN:"offline-fixture"});
const actions=[];
let records=[];
globalThis.fetch=async(url,options={})=>{
  const target=new URL(url);
  assert.equal(target.hostname,"graph.facebook.com");
  if(options.method==="POST"){
    actions.push(JSON.parse(options.body));
    return Response.json(target.pathname.endsWith("/messages")?{messages:[{id:"simulated"}]}:{status:"PENDING"});
  }
  return Response.json({data:records});
};
const p=require("@/lib/whatsapp-approved-template-followups");
const {parseWhatsAppInbound}=require("@/lib/whatsapp-parser");
const {preferenceTurn,isDeferred}=require("@/lib/whatsapp-followup-consent");
const {verifiedFollowupBuyer}=require("@/lib/whatsapp-auto-template-followups");
const { CHOICE_TEMPLATE, OPTIONS }=require("@/lib/whatsapp-followup-options");
const base={name:p.FOLLOWUP_TEMPLATE_NAME,language:"en_US",category:"MARKETING",status:"APPROVED",components:[{type:"BODY",text:p.FOLLOWUP_TEMPLATE_BODY}]};
records=[base];
assert.equal((await p.getMetaFollowupTemplate()).name,base.name);
assert.equal((await p.submitMetaFollowupTemplate(true)).status,"PENDING");
assert.equal(actions.length,1);
const choices={...actions[0],status:"APPROVED"};
assert.equal(choices.name,CHOICE_TEMPLATE);
assert.notEqual(choices.name,base.name);
assert.deepEqual(choices.components[1].buttons.map(b=>b.text),["Yes, please","Contact me later","No longer interested"]);
for(const status of ["PENDING","PAUSED","REJECTED","DISABLED"]){
  records=[{...choices,status},base];
  const t=await p.getMetaFollowupTemplate();
  assert(t.approved);assert.equal(t.name,base.name);assert.equal(t.choiceStatus,status);
}
for(const changed of [{category:"UTILITY"},{language:"zh_CN"},{components:[choices.components[0]]},
 {components:[{type:"BODY",text:"different"},choices.components[1]]},
 {components:[choices.components[0],{type:"BUTTONS",buttons:[...choices.components[1].buttons].reverse()}]}]){
  records=[base,{...choices,...changed}];assert.equal((await p.getMetaFollowupTemplate()).name,base.name);
}
records=[base,choices];
const active=await p.getMetaFollowupTemplate();
assert.equal(active.name,CHOICE_TEMPLATE);
assert.equal(active.approved,true);
assert((await p.submitMetaFollowupTemplate(true)).alreadyExists);
assert.equal(actions.length,1);
await p.sendMetaApprovedFollowup("6500000000",active);
const submitted=actions[1].template;
assert.equal(submitted.name,CHOICE_TEMPLATE);
assert.equal(submitted.components.length,3);
assert.equal(p.buildApprovedFollowupPayload("6500000000").template.components,undefined);
assert.equal(p.buildApprovedFollowupPayload("6500000000").template.name,base.name);
const buyer={id:"seller-check",lead_eligible:true,conversation_intent:"genuine_new_renovation_lead",conversation_route:"sales_lead",desk_section:"client"};
const before={id:"pre",lead_id:buyer.id,body:"I need a quote for my condo kitchen",created_at:"2026-11-01T00:00:00Z",provider_timestamp:"2026-11-01T00:00:00Z"};
for(const [i,part] of submitted.components.entries()){
  assert.equal(part.sub_type,"quick_reply");assert.equal(part.index,String(i));
  const payload=part.parameters[0].payload;
  const parse=(data)=>parseWhatsAppInbound({entry:[{changes:[{value:{messages:[{id:"m",from:"6500000000",type:"button",context:{id:"out"},timestamp:1798200000,button:data}]}}]}]})[0];
  const msg=parse({payload,text:OPTIONS[i].text});
  assert.equal(msg.text,OPTIONS[i].text);
  assert.equal(msg.quotedProviderMessageId,"out");
  assert.equal(msg.type,"text");
  const answer={id:"a",direction:"inbound",leadId:buyer.id,body:msg.text,createdAt:msg.timestamp,providerTimestamp:msg.timestamp,
    providerMessageId:msg.providerMessageId,channel:"whatsapp",whatsappStatus:"received",metadata:{messageType:msg.type,followupChoice:msg.followupChoice}};
  const status=preferenceTurn(answer,[answer])?.status;
  assert.equal(status,i===2?"OPTED_OUT":undefined);
  assert.equal(isDeferred(msg.text),i===1);
  const latest={id:"a",lead_id:buyer.id,body:msg.text,metadata:answer.metadata,provider_timestamp:msg.timestamp,created_at:msg.timestamp};
  if(i<2)assert.equal(verifiedFollowupBuyer(buyer,[latest,before]),i===0);
  assert.equal(parse({payload:"unknown",text:"yes"}).type,"button");
  assert.equal(parse({payload,text:"Unrelated"}).type,"button");
}
records=[{...choices,status:"PENDING"}];
assert(!(await p.getMetaFollowupTemplate())?.approved);
await assert.rejects(()=>p.sendMetaApprovedFollowup("6500000000",{...active,approved:false}));
assert.equal(actions.length,2);
console.log("PASS quick replies, review and fallback, duplicate submission, template identity, all three choices, postponement and withdrawal. No network.");
