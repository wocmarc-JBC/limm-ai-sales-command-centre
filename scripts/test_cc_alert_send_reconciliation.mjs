import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import Module from "node:module";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const ts = require("typescript");
const originalResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  if (request.startsWith("@/")) {
    const target = path.join(root, request.slice(2));
    if (fs.existsSync(target + ".ts")) return target + ".ts";
    if (fs.existsSync(target)) return target;
  }
  return originalResolve.call(this, request, parent, isMain, options);
};
require.extensions[".ts"] = (module, filename) => module._compile(ts.transpileModule(
  fs.readFileSync(filename, "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true }, fileName: filename }
).outputText, filename);
const { classifyConversationIntent } = require("../lib/whatsapp-intent-gate.ts");
const { classifyWhatsAppHandoffTier, subjectFor, isUrgentHandoff } = require("../lib/whatsapp-handoff-tier.ts");
const { isUncertainSendResult, isAwaitingSendConfirmation, reconcileInboxMessages, isUnresolvedRepeat } = require("../lib/inbox-send-reconciliation.ts");
const { orchestrateWhatsAppConversationReply } = require("../lib/whatsapp-reply-decision.ts");
let checks = 0;
function check(name, fn) { fn(); checks++; console.log("PASS", name); }
const lead = { id:"qa-lead", clientName:"QA", phone:"", leadScore:0, leadCategory:"Low Fit", propertyType:"", scopeSummary:"", riskFlags:[], intakeProfile:{}, status:"New Enquiry", leadEligible:false, missingInfo:[], appointmentReadiness:0, quotationReadiness:0, serviceType:"", createdAt:"2027-01-01T02:00:00Z", botPaused:false };
const listing = "Hi, I'm from a design-led showcase for Singapore interior studios. We're offering LIMM Works a free listing — a portfolio profile, homeowner enquiries routed to you, and your own business panel to manage them. No listing fee. You can claim it here: https://example.invalid/for-designers Happy to answer questions on this number.";
const follow = "Your listing is completely free and for the first 3 months you receive full homeowner contacts at no cost. After that, studios can choose a plan or unlock enquiries they'd like. Shall I set up LIMM Works' profile to get you started?";
const textGate = (text, overrides={}, recentMessages=[]) => classifyConversationIntent({currentMessageText:text,currentMessageType:"text",lead:{...lead,...overrides},recentMessages});
const baseDecision = { conversationIntent:"genuine_new_renovation_lead", blackBoxTrace:{}, appointmentStatus:"none", intent:"unclear", handoffRequired:false };
const tier = (text, overrides={}, decision={}, recentMessages=[]) => classifyWhatsAppHandoffTier({lead:{...lead,...overrides},latestMessage:text,recentMessages,decision:{...baseDecision,...decision}});
const inbound = (body, i=1) => ({id:"in-"+i,leadId:lead.id,direction:"inbound",channel:"whatsapp",body,whatsappStatus:"received",createdAt:"2027-01-01T02:00:0"+i+"Z",metadata:{messageType:"text"}});
const offers = [
  listing, follow,
  "We offer a free listing for your interior design studio on our directory. We can help book an appointment.",
  "Our platform provides a business profile for contractors and homeowner leads. Register your business now.",
  "We can feature your studio with a featured listing and arrange a sales call.",
  "Our directory gives designers a portfolio profile and homeowner enquiries. Claim your profile."
];
for (const offer of offers) check("business listing routed out of sales + no alert: "+offer.slice(0,55),()=>{
  const gate = textGate(offer);
  assert.equal(gate.conversationIntent,"vendor_supplier_solicitation");
  assert.equal(gate.leadEligible,false);
  const handoff = tier(offer,{}, { conversationIntent:gate.conversationIntent, appointmentStatus:"requested", intent:"quotation_request",handoffRequired:true,blackBoxTrace:{urgentTransfer:true,majorLandedAa:true} });
  assert.equal(handoff.notifyMarcus,false);
  assert.equal(handoff.pauseRequired,false);
});
check("original conversation's non-sales reply uses only normal intent-gate policy",()=>{
  const gate = textGate(listing);
  const reply = orchestrateWhatsAppConversationReply({inboundMessageText:listing,inboundMessageType:"text",lead,previousMessages:[inbound(listing)],autoReplyEnabled:true,openAiEnabled:false,providerMessageId:"wamid.qa.directory",intentGateDecision:gate});
  assert.equal(reply.conversationIntent,"vendor_supplier_solicitation");
  assert.equal(reply.replySource,"intent_gate_policy");
  assert.doesNotMatch(reply.replyText,/property type|floor plan|dream home|free consultation/i);
});
check("persisted sales misclassification cannot trigger a listing handoff",()=>{
  assert.equal(tier(listing,{leadEligible:true},{appointmentStatus:"requested",intent:"quotation_request"}).notifyMarcus,false);
});
check("human takeover stays paused without another promotion alert",()=>{
  const r=tier(follow,{botPaused:true},{conversationIntent:"human_takeover_or_bot_paused"},[inbound(listing)]);
  assert.equal(r.notifyMarcus,false);assert.equal(r.botContinues,false);assert.equal(r.pauseRequired,false);
});
check("listing pitch with safety wording remains promotional",()=>{
  const text=listing+" Our platform covers property damage and fire hazard professionals.";
  assert.equal(textGate(text).leadEligible,false);
  assert.equal(tier(text,{}, {intent:"quotation_request"}).notifyMarcus,false);
});
check("a directory sender opt-out cannot receive an automated acknowledgement",()=>{
  const gate=textGate(listing+" Please stop messaging.");
  assert.equal(gate.autoReplyPolicy,"no_auto_reply");assert.equal(gate.leadEligible,false);
});
check("manual override remains honored in intent gate",()=>assert.equal(textGate(listing,{intentManualOverride:"genuine_new_renovation_lead"}).conversationIntent,"genuine_new_renovation_lead"));
check("existing vendor remains a non-sales business contact on directory follow-up",()=>{
  assert.equal(textGate("The renovation studio page is ready.",{conversationIntent:"vendor_supplier_solicitation"},[inbound(listing)]).leadEligible,false);
});
for (const text of [
  "I need renovation for my 4 room HDB and want a quote.",
  "Can you show me your portfolio for my condo renovation?",
  "I saw your business profile on a directory and want to renovate my home.",
  "We are looking to renovate our kitchen and would like a site visit.",
  "We need a quote for our office renovation. Can we meet?",
  "I want to renovate my landed property and have drawings."
]) check("real enquiry stays eligible: "+text.slice(0,45),()=>assert.equal(textGate(text).leadEligible,true));
for (const [text, intent] of [
  ["Can you provide a quotation?", "quotation_request"],
  ["Can we meet Wednesday?", "appointment_request"],
  ["Can you call me?", "call_request"],
  ["I need a review of my landed A&A works.", "renovation_request"]
]) check("routine sales handoff is retained without urgent email: "+intent,()=>{
  const d=tier(text,{}, {intent,blackBoxTrace:{urgentTransfer:true,majorLandedAa:intent==="renovation_request"}});
  assert.equal(d.notifyMarcus,true);
  assert.equal(d.pauseRequired,true);
  assert.equal(isUrgentHandoff(d.tier,d.reasons),false);
  assert.doesNotMatch(subjectFor(d.tier,d.reasons),/^URGENT/);
});
for (const text of [
  "There is a major leak and water damage.",
  "We have a payment dispute.",
  "Our permit rejected and a stop work notice arrived.",
  "This is unacceptable and I am furious.",
  "The deadline is tomorrow."
]) check("genuine urgent escalation: "+text,()=>{
  const d=tier(text,{projectId:"qa-project"},{conversationIntent:"existing_client_project_message"});
  assert.equal(d.notifyMarcus,true);
  assert.equal(d.pauseRequired,true);
  assert.equal(isUrgentHandoff(d.tier,d.reasons),true);
  assert.match(subjectFor(d.tier,d.reasons),/^URGENT/);
});
check("normal existing client enquiry gets review without false urgency",()=>{
  const d=tier("Can I have an update on my project?",{projectId:"qa-project"},{conversationIntent:"existing_client_project_message"});
  assert.equal(d.notifyMarcus,true);assert.doesNotMatch(subjectFor(d.tier,d.reasons),/^URGENT/);
});

check("urgent AI trace cannot turn promotion into a customer alert",()=>{
  const d=tier(listing,{leadEligible:true},{intent:"quotation_request",blackBoxTrace:{urgentTransfer:true,progressRequest:true}});
  assert.equal(d.notifyMarcus,false);assert.equal(d.pauseRequired,false);
});
check("urgent AI transfer flag is not an emergency for routine progress",()=>{
  const d=tier("Can you update me on my project?",{projectId:"qa-project"},{conversationIntent:"existing_client_project_message",blackBoxTrace:{urgentTransfer:true,progressRequest:true}});
  assert.equal(d.notifyMarcus,true);assert.equal(d.pauseRequired,true);assert.equal(isUrgentHandoff(d.tier,d.reasons),false);
});
check("genuine safety issue is urgent even on the newer AI transfer path",()=>{
  const d=tier("There is major flooding in my house.",{projectId:"qa-project"},{conversationIntent:"existing_client_project_message",blackBoxTrace:{urgentTransfer:true}});
  assert.equal(isUrgentHandoff(d.tier,d.reasons),true);
});
const body="then how you make money?";
const local={id:"optimistic-qa",leadId:lead.id,direction:"outbound",channel:"whatsapp",body,createdAt:"2027-01-01T05:12:40Z",whatsappStatus:"",metadata:{manualReply:true,clientTempId:"qa-attempt",awaitingSendConfirmation:true,clientSendFailed:false}};
const stored={...local,id:"server-id",createdAt:"2027-01-01T05:12:58Z",providerMessageId:"wamid.qa.accepted",whatsappStatus:"accepted",metadata:{manualReply:true,clientTempId:"qa-attempt"}};
for(const errorCode of ["send_timeout","network_error","response_unconfirmed","provider_confirmation_pending"]) check("unknown outcome stays pending: "+errorCode,()=>assert.equal(isUncertainSendResult({ok:false,errorCode}),true));
for(const result of [{ok:false,errorCode:"whatsapp_send_failed",whatsappStatus:"failed"},{ok:false,errorCode:"whatsapp_service_window_closed"},{ok:false,errorCode:"outbound_persist_failed",whatsappStatus:"accepted",providerMessageId:"wamid.qa"}]) check("explicit result is not timed-out: "+result.errorCode,()=>assert.equal(isUncertainSendResult(result),false));
check("pending send shows uncertainty, and blocks repeat of same body only",()=>{
  assert.equal(isAwaitingSendConfirmation(local),true);
  assert.equal(isUnresolvedRepeat([local],body),true);
  assert.equal(isUnresolvedRepeat([local],"A different question"),false);
});
for(const providerStatus of ["accepted","sent","delivered","read"]) check("late persisted "+providerStatus+" supersedes optimistic failure in either order",()=>{
  const failure={...local,whatsappStatus:"failed",metadata:{...local.metadata,clientSendFailed:true}};
  const canonical={...stored,whatsappStatus:providerStatus};
  for(const order of [[failure,canonical],[canonical,failure],[local,canonical],[canonical,local]]) {
    const result=reconcileInboxMessages(order);
    assert.equal(result.length,1);assert.equal(result[0].id,canonical.id);
    assert.equal(result[0].whatsappStatus,providerStatus);assert.equal(isAwaitingSendConfirmation(result[0]),false);
    assert.equal(isUnresolvedRepeat(result,body),false);
  }
});
check("new inbound does not fabricate a delivery receipt or remove unresolved attempt",()=>{
  const result=reconcileInboxMessages([local,inbound("Good question.",2)]);
  assert.equal(result.length,2);assert.equal(result.some(isAwaitingSendConfirmation),true);
});
check("definitive matching server rejection remains failed and permits manual retry",()=>{
  const failure={...stored,providerMessageId:undefined,whatsappStatus:"failed"};
  const result=reconcileInboxMessages([local,failure]);
  assert.equal(result.length,1);assert.equal(result[0].whatsappStatus,"failed");assert.equal(isUnresolvedRepeat(result,body),false);
});
check("different attempt ids with identical bodies stay separate",()=>{
  const other={...stored,id:"server-other",providerMessageId:"wamid.qa.other",metadata:{clientTempId:"another"}};
  assert.equal(reconcileInboxMessages([local,other]).length,2);
  assert.equal(reconcileInboxMessages([stored,other]).length,2);
});
check("even reused temporary id does not hide distinct provider IDs",()=>{
  const other={...stored,id:"server-other",providerMessageId:"wamid.qa.other"};
  assert.equal(reconcileInboxMessages([stored,other]).length,2);
});
check("never reconcile across leads",()=>assert.equal(reconcileInboxMessages([local,{...stored,leadId:"other"}]).length,2));
check("stale accepted snapshot cannot regress an already delivered message",()=>{
  const delivered={...stored,whatsappStatus:"delivered"};
  assert.equal(reconcileInboxMessages([delivered,stored])[0].whatsappStatus,"delivered");
});
check("explicit failure with same provider id can supersede accepted but cannot erase observed delivery",()=>{
  const failed={...stored,whatsappStatus:"failed"};
  assert.equal(reconcileInboxMessages([stored,failed])[0].whatsappStatus,"failed");
  assert.equal(reconcileInboxMessages([failed,{...stored,whatsappStatus:"delivered"}])[0].whatsappStatus,"delivered");
});
check("inbox uses pending banner, exact reconciliation, no automatic resend, full snapshot polling",()=>{
  const s=fs.readFileSync(path.join(root,"components/inbox/MultiChatInbox.tsx"),"utf8");
  assert.match(s,/isAwaitingSendConfirmation\(message\)/);
  assert.match(s,/reconcileInboxMessages\(messages\.filter/);
  assert.match(s,/if \(restoreDraft && !isUncertainSendResult\(result\)/);
  assert.match(s,/awaitingSendConfirmation: uncertain/);
  assert.match(s,/if \(uncertain\) \{[\s\S]*?loadConversation[\s\S]*?return;/);
  assert.match(s,/isUnresolvedRepeat\(unresolvedMessages, reply\)/);
  assert.match(s,/window\.setInterval\(reconcile, 5000\)/);
});
check("API keeps ambiguous provider response pending, but explicit rejection still terminal",()=>{
  const s=fs.readFileSync(path.join(root,"app/api/inbox/send/route.ts"),"utf8");
  const pending=s.slice(s.indexOf("if (!definiteRejection && !preSendFailure)"),s.indexOf("    await observeVerifiedCompletion(completionReceipt, {\n      independentlyObserved: true"));
  assert.match(pending,/provider_confirmation_pending/);
  assert.match(pending,/completionStatus: "pending"/);
  assert.doesNotMatch(pending,/terminalFailure: true|whatsappStatus: "failed"/);
  assert.match(s,/terminalFailure: true/);
});
console.log("PASS "+checks+" targeted regression scenarios");
