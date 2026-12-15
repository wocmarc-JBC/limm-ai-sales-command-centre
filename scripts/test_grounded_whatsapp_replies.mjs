import assert from "node:assert/strict";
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
  }
  return originalResolveFilename.call(this, request, parent, isMain, options);
};

require.extensions[".ts"] = function compileTs(module, filename) {
  const source = fs.readFileSync(filename, "utf8");
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true
    },
    fileName: filename
  }).outputText;
  module._compile(output, filename);
};

const { orchestrateWhatsAppConversationReply } = require(path.join(ROOT, "lib/whatsapp-reply-decision.ts"));
const { improveWhatsAppReplyQuality } = require(path.join(ROOT, "lib/whatsapp-reply-quality-gate.ts"));
const { extractLeadFactsFromText } = require(path.join(ROOT, "lib/lead-facts.ts"));
const { evaluateWhatsAppReplyQuality } = require(path.join(ROOT, "lib/ai-quality.ts"));
const { validateWhatsAppAutoReply } = require(path.join(ROOT, "lib/whatsapp-safety.ts"));
const {scoreWhatsAppReplyQuality} = require(path.join(ROOT, "lib/whatsapp-reply-quality-scoreboard.ts"));
const lead={id:"synthetic",clientName:"QA",phone:"",source:"whatsapp",division:"LIMM Works",propertyType:"",serviceType:"",scopeSummary:"",leadScore:0,leadCategory:"Warm",status:"New",missingInfo:[],aiRecommendedNextAction:"",bossApprovalNeeded:false,appointmentReadiness:0,quotationReadiness:0,lastClientMessage:"",lastReplyAt:null,createdAt:"2026-11-01T00:00:00Z",riskFlags:[],botPaused:false,needsMarcus:false,leadEligible:true,conversationIntent:"genuine_new_renovation_lead",conversationRoute:"sales_lead",intakeProfile:{}};
let i=0;
const msg=(body,metadata={},direction="inbound")=>({id:"test"+(++i),leadId:lead.id,direction,channel:"whatsapp",body,safeToSend:true,metadata:{messageType:"text",...metadata},createdAt:new Date(Date.UTC(2026,10,1,0,0,i)).toISOString(),providerMessageId:"wamid.test"+i,whatsappStatus:direction==="inbound"?"received":"sent"});
const offer="Hello, I would like to start an initial project review. I can share my floor plan, site photos, rough scope, budget and preferred timeline.";
const price="Can you quote for 24 driven micropiles of 150mm diameter and 20m depth?";
const history=[msg("I am rebuilding my house for four storeys. I need piling and foundation works."),msg("Thanks for reaching out. What renovation work are you planning?",{},"outbound")];
const run=(text,history=[],l=lead)=>{const current=msg(text);return orchestrateWhatsAppConversationReply({inboundMessageText:text,inboundMessageType:"text",previousMessages:[current,...history],lead:l,providerMessageId:current.providerMessageId,autoReplyEnabled:true,openAiEnabled:false});};
const a=run(offer); console.log("intake",a.shouldReply,a.intent,a.replyText);assert(a.shouldReply);assert.doesNotMatch(a.replyText,/three months|landed|we already have|received/i);assert.match(a.replyText,/share|send/i);
const b=run(price,history); console.log("piling",b.shouldReply,b.intent,b.replyText,b.handoffRequired);assert(b.shouldReply);assert(b.handoffRequired);assert.match(b.replyText,/piling|pile/i);assert.match(b.replyText,/quotation|soil investigation/i);assert(validateWhatsAppAutoReply(b.replyText).ok);const score=scoreWhatsAppReplyQuality({clientMessage:price,reply:b.replyText,decision:b,lead,previousMessages:history,scenario:"price_question"}); console.log("QA scoreboard:",score.overallScore,score.status,score.failedRules);assert.equal(score.status,"PASS");assert.match(b.replyText,/24 piles, 150 mm diameter, 20 m stated depth/);
const c=run("How much will it cost?",history); console.log("piling followup",c.shouldReply,c.intent,c.replyText);assert(c.handoffRequired);assert.match(c.replyText,/piling|pile/i);
const d=run("Can you finish in 2 months?",[]);console.log("timeline",d.replyText);assert.doesNotMatch(d.replyText,/three months|landed/i);
assert.equal(extractLeadFactsFromText(offer).floorPlanReceived.value,false);
assert.equal(extractLeadFactsFromText(offer).sitePhotosReceived.value,false);
assert.equal(extractLeadFactsFromText("The depth is estimated at 20m").addressRaw.value,"");
assert.equal(extractLeadFactsFromText("The job is SGD 217600").postalCode.value,"");
assert.equal(extractLeadFactsFromText("Address 14 Example Crescent").addressRaw.value,"14 Example Crescent");
assert.equal(extractLeadFactsFromText("My postal code is 123456").postalCode.value,"123456");
assert.equal(extractLeadFactsFromText("floor plan",{messageType:"document",filename:"floor plan.pdf"}).floorPlanReceived.value,true);
assert.equal(evaluateWhatsAppReplyQuality("Three months might be tight for a full landed A&A project.",{context:{inboundMessageText:offer}}).releaseEligible,false);
assert.equal(evaluateWhatsAppReplyQuality("Cost depends on property, scope and materials.",{context:{inboundMessageText:price}}).releaseEligible,false);
assert.equal(evaluateWhatsAppReplyQuality("We already have the files you sent.",{context:{inboundMessageText:offer,knownFloorPlan:false,knownSitePhotos:false}}).releaseEligible,false);
const repeat = run("Can you give a cost update?",[msg(b.replyText,{},"outbound"),msg(price),...history]);
assert.match(repeat.replyText,/mobilisation|testing/i);assert.notEqual(repeat.replyText,b.replyText);assert(repeat.handoffRequired);
const receipt = improveWhatsAppReplyQuality({candidateReply:"Please send the floor plan.",inboundMessageText:"How much?",intent:"price_question",lead,previousMessages:[msg("floor plan",{messageType:"document",filename:"floor plan.pdf"})]});
assert(receipt.knownFloorPlan);assert.match(receipt.replyText,/files you sent/i);
const e=run("Can you quote for the work?",history,{...lead,botPaused:true});assert.equal(e.shouldReply,false);
console.log("PASS grounded regressions")
