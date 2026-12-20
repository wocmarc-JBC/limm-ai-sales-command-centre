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
const { classifyConversationIntent: classify } = require("@/lib/whatsapp-intent-gate");
const { orchestrateWhatsAppConversationReply: plan } = require("@/lib/whatsapp-reply-decision");
const { classifyWhatsAppHandoffTier: handoff } = require("@/lib/whatsapp-handoff-tier");
const { validateWhatsAppAutoReply: validate } = require("@/lib/whatsapp-safety");
const fresh={id:"synthetic",source:"WhatsApp",leadEligible:false,conversationIntent:"unclear_intent",conversationRoute:"intent_review",leadScore:0,leadCategory:"Low Fit",propertyType:"",serviceType:"conversation_pending_classification",scopeSummary:"",riskFlags:[],missingInfo:[],intakeProfile:{},botPaused:false,clientName:"QA",createdAt:"2026-01-01T00:00:00Z"};
const stale={...fresh,leadEligible:true,conversationIntent:"genuine_new_renovation_lead",conversationRoute:"sales_lead",leadScore:25};
const vendor={...fresh,conversationIntent:"vendor_supplier_solicitation",conversationRoute:"vendor_inbox",deskSection:"supplier"};
const roles={buy:"genuine_new_renovation_lead",sell:"vendor_supplier_solicitation",trade:"vendor_supplier_solicitation",job:"recruitment_job_enquiry",ask:"unclear_intent",known:"existing_vendor_or_business_contact",project:"existing_client_project_message",paused:"human_takeover_or_bot_paused",stop:"wrong_number_or_general_chat",spam:"spam_scam_irrelevant",partner:"partnership_collaboration_outreach"};
let sequence=0;
const message=(body,direction="inbound",metadata={})=>({id:String(++sequence),providerMessageId:"mock-"+sequence,leadId:fresh.id,channel:"whatsapp",direction,body,metadata,createdAt:new Date(1700000000000+sequence*1000).toISOString()});
const failures=[];
let cases=0;
function check(role,body,lead=fresh,history=[],type="text",metadata={}) {
  cases++;
  const current=message(body,"inbound",metadata);
  const previousMessages=[current,...history.slice().reverse()];
  const gate=classify({currentMessageText:body,currentMessageType:type,lead,recentMessages:previousMessages});
  const input={inboundMessageText:body,inboundMessageType:type,lead,previousMessages,providerMessageId:current.providerMessageId,autoReplyEnabled:true,openAiEnabled:false};
  const d=plan(input);
  try {
    assert.equal(gate.primaryIntent,roles[role]);
    assert.equal(gate.leadEligible,role==="buy");
    assert.equal(gate.shouldExtractLeadFacts,role==="buy");
    assert.equal(d.conversationIntent,roles[role]);
    assert.equal(d.blackBoxTrace.v9ProductionRouteEnabled,role==="buy");
    if(role==="trade") assert.equal(gate.deskSection,"job_subcon");
    if(role==="sell") assert.equal(gate.deskSection,"supplier");
    if(role==="ask") assert.equal(gate.deskSection,"review");
    if(role!=="buy") {
      assert(gate.excludeFromFollowUps && gate.excludeFromLeadScoring && gate.excludeFromSalesMetrics);
      assert.doesNotMatch(d.replyText,/dream home|property type|floor plan|site photo|budget|which areas|how much|review your project/i);
      if(["known","paused","stop","spam"].includes(role)) assert.equal(d.shouldReply,false);
      if(["sell","trade","job","ask","partner"].includes(role)) {
        assert.equal(d.shouldReply,true);
        assert.equal(handoff({lead,latestMessage:body,recentMessages:previousMessages,decision:d}).notifyMarcus,false);
        assert.equal(validate(d.replyText).ok,true);
        assert(d.replyText.length<=190 && !/unknown|pending review|not provided|free consultation/i.test(d.replyText));
        if(role==="ask") {
          assert.match(d.replyText,/offering|提供/);
          assert.equal((d.replyText.match(/[?？]/g)||[]).length,1);
        }
        const again=plan({...input,previousMessages:[message(d.replyText,"outbound",{conversationIntent:d.conversationIntent,autoReplyPolicy:d.autoReplyPolicy}),...previousMessages]});
        assert.equal(again.shouldReply,false);
      }
    }
  } catch(error) { failures.push([role,body,gate.primaryIntent,error.message.slice(0,130)]); }
  return d;
}
const sellerCases=[
  "We are offering materials",
  "I am offering products for your new projects",
  "I am the supplier",
  "Hello, can we send you a quote for your renovation projects?",
  "We have a promotion on bathroom vanities for you",
  "Are you interested in our tiles for your renovation projects?",
  "Can I send you our company profile for your HDB projects?",
  "Hi, I'm a sales rep for a kitchen hardware company",
  "我们是提供材料的",
  "我是供应商",
  "As a flooring manufacturer we specialise on timber flooring, here is our e-brochure",
  "We are a large factory supplying cabinets to HDB renovation companies",
  "Kitchen countertop supplier here. May I schedule an appointment?",
  "We are having a promo on marble countertops for HDB renovation projects",
  "Our rates are lower than other agencies for home renovation SEO",
  "I checked your website for renovation contractor searches and you did not come up in Google",
  "We help businesses grow through online visibility and SEO",
  "We’re dealing in rental of construction equipment",
  "Factory direct. We manufacture cabinets",
  "You are invited to our appointment-only private sale for designers",
  "We are offering a free workshop for renovation contractors",
  "We arrange safety training courses for your team",
  "Other suppliers will charge more. For us we calculate the actual kitchen top length",
  "Do you need a tile supplier for your upcoming renovation projects?",
  "Hi, can I introduce our range of tiles?",
  "Can I share a product catalogue for HDB kitchens?",
  "We can provide you with bathroom fixtures",
  "We also provide floor tiles at wholesale rates",
  "We are a tile company. Do you need any tiles?",
  "老板你好，我们是做建材的，想给您寄样品",
  "We supply factory-direct tiles from $5 per sqft for HDB and condo projects",
  "We are a sintered stone and tiles supplier for renovation contractors",
  "We supply premium stone, tiles and marble",
  "We manufacture custom cabinetry for your projects",
  "Hi, we are a laminate supplier. Can I send samples?",
  "I am a tile distributor. Can we meet next week?",
  "I would like to send our full catalogue and price list for your firm to review",
  "Who is your material sourcing PIC?",
  "We are a factory supplying custom joinery for your landed projects",
  "We provide interior photography services for renovation companies",
  "We specialize in supplying stone for kitchens",
  "Visit our showroom to see our new tile range",
  "Can we share our brochure with your purchasing team?",
  "We carry lighting brands and want to introduce our products to you",
  "May I drop by to update our vinyl catalogue?",
  "We sell bathroom fittings wholesale",
  "We’re a sanitary ware supplier",
  "我是瓷砖供应商，想给贵公司发产品目录",
  "我们供应装修材料和瓷砖",
  "We offer our renovation photography packages. Can I send you a quotation?"
];
const trades=[
  "I provide hacking and tiling services",
  "I do carpentry for contractors",
  "We are offering hacking services",
  "Are you looking for a hacking subcontractor?",
  "Boss need hacking team? We are available",
  "Boss I have worker for hacking and disposal",
  "我们是做装修工程的",
  "Boss do you need any hacking services for your projects?",
  "We are doing painting and renovation works",
  "We do tiling. Looking for more jobs",
  "We can provide hacking services for your company",
  "Our services include hacking, disposal and haulage",
  "Our service hacking, dismantling and disposal included",
  "We do hacking and demolition work for contractors",
  "Boss any hacking jobs for my team?",
  "We provide plumbing services. Call us for your projects.",
  "We are a hacking subcontractor available for work",
  "We offer tiling and plastering services",
  "We can supply workers for your renovation projects",
  "老板，我们是做拆除工程的，有工可以给我们做吗"
];
for(const l of [fresh,stale]){
  for(const t of sellerCases) check("sell",t,l);
  for(const t of trades) check("trade",t,l);
}
for(const t of [
  "I'm a client",
  "I need help with my project",
  "We need your services",
  "I want to hire your team",
  "我是业主",
  "需要你们帮忙装修",
  "We need hacking service for our flat",
  "Can you supply and install tiles for my kitchen?",
  "Do you have a tile supplier for my kitchen?",
  "Can you recommend a supplier for my renovation?",
  "We are looking for a tile supplier to redo our bathroom",
  "We are a family renovating our own bathroom. Can you supply tiles?",
  "We buy tiles ourselves, can you install them?",
  "I'd like to start an initial project reviiew",
  "Our walk-up apartment needs a new floor",
  "Can you provide a quotation to install a door?",
  "I need a quotation for my 4-room HDB renovation",
  "We are looking for a hacking contractor for our condo",
  "Can you do the hacking work at our unit?",
  "I am looking for hacking and renovation work for my new home",
  "I am a homeowner. Does your quote include haulage?",
  "We supply our own tiles. Can you quote installation?",
  "We are an ID firm, please quote hacking for our client's project",
  "Our contractor left. Can you finish the bathroom?",
  "Could you send me your price list for vinyl flooring?",
  "My supplier will deliver tiles, can you install them?",
  "We are looking for a supplier for our HDB kitchen",
  "We need a subcontractor to quote for our project",
  "Can I visit your showroom to see kitchen cabinets?",
  "Can do kitchen and hack 2 walls anot?",
  "I want to renovate my kitchen",
  "Can you quote for an office renovation?",
  "How much for piling at my terrace house?",
  "Initial project review for my landed A&A, budget 450k",
  "HDB 5 room resale full reno",
  "我想装修我的公寓，能报价吗？",
  "你们可以提供瓷砖和安装吗？",
  "I need my kitchen cabinets replaced",
  "Can you send your portfolio?",
  "Looking for a contractor to do hacking and disposal",
  "I need a quote for tiling, I can supply the tiles",
  "Are you able to supply and install a new bathroom door?",
  "Our supplier sent a quotation. Can you check it for my HDB kitchen?"
]) check("buy",t);
for(const t of ["Hi boss, we are looking for hacking and renovation work","Looking for tiling work","Hacking services","Hacking","Hello","I need some help","Hi, are you there?","你好","We are contractors","Price list","Any projects?","Renovation work","老板，装修工程"]) check("ask",t);
check("buy","Can you quote installation only?",fresh,[message("We supply our own tiles")]);
check("buy","Condo",fresh,[message("We will provide our own tiles")]);
check("ask","Hacking and renovation",fresh);
check("ask","Tiling and hacking services",stale);
check("ask","Do you need a renovation contractor?",fresh);
check("ask","Hi does your company have any hacking jobs?",fresh);
check("ask","Confirmed Meta ad context: renovation planning and works",fresh);
check("ask","Looking for hacking work",stale,[message("Please send a floor plan","outbound")]);
check("ask","Hi",fresh,[message("What property type?","outbound")]);
check("known","HDB and landed renovations",vendor);
check("known","Kitchen renovation",stale,[message("We supply tiles and quartz"),message("What property type?","outbound")]);
check("known","HDB or condo", {...stale,deskSection:"supplier",deskSectionManualOverride:true});
check("known","Hacking and tiling", {...stale,deskSection:"job_subcon"});
check("buy","Can you install tiles in my condo?",fresh,[message("We supply tiles","outbound")]);
check("buy","Condo",fresh,[message("I need a kitchen renovation quote")]);
check("buy","For my own unit",fresh,[message("Looking for hacking work")]);
check("trade","We are offering our services",fresh,[message("Looking for hacking work")]);
check("sell","[WhatsApp document received]",fresh,[],"document",{caption:"We supply tiles to HDB contractors"});
check("known","[WhatsApp image received]",vendor,[],"image");
check("project","My supplier is here to fix the defect in our kitchen",{...stale,projectId:"project"});
check("paused","Can you do my bathroom?",{...stale,botPaused:true});
check("paused","We supply kitchen cabinets",{...vendor,botPaused:true});
check("job","I need a job as a tiler");
check("job","Are you hiring carpenters?");
check("job","我想找工作，有招工吗？");
check("stop","STOP",stale);
check("stop","Do not contact me, we supply tiles",stale);
check("spam","Guaranteed crypto investment return for contractors");
check("partner","Can we collaborate on renovation content?");
check("ask","We supply tiles but I need a quote for my own house");
check("ask","We are a supplier. Can you renovate my home?");
check("ask","Hello how to work with you?");
check("buy","My budget is 200k",stale,[message("Need A&A for my terrace house")]);
check("buy","Can you see my floor plan?",stale);
check("buy","Can we meet Wednesday?",stale,[message("I need a condo renovation")]);
const staleGate=classify({currentMessageText:"I need a kitchen renovation",currentMessageType:"text",lead:stale});
const staleDecision=plan({lead:stale,inboundMessageText:"We supply tiles",inboundMessageType:"text",previousMessages:[],autoReplyEnabled:true,openAiEnabled:false,intentGateDecision:staleGate});
if(staleDecision.leadEligible) failures.push(["stale decision reached sales"]);
if(failures.length) { console.error(failures); throw Error(failures.length+" sender role failures"); }
console.log("PASS",cases,"sender role replays, human-tone and repeat checks, stale-plan guard");
