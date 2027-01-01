import type { Lead, LeadMessage } from "@/lib/types";
import { isBusinessListingSolicitation } from "@/lib/whatsapp-sender-role";
import type { WhatsAppReplyDecision } from "@/lib/whatsapp-reply-decision";

export const WHATSAPP_HANDOFF_TIER_VERSION = "v12_sales_ready_handoff";

export type WhatsAppHandoffTier =
  | "pause_and_escalate"
  | "notify_marcus_continue_bot"
  | "bot_handles_normally";

export type WhatsAppHandoffTierDecision = {
  tier: WhatsAppHandoffTier;
  reasons: string[];
  pauseRequired: boolean;
  notifyMarcus: boolean;
  botContinues: boolean;
  version: string;
};

function normalize(value: unknown) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/https?:\/\/\S+|www\.\S+/g, " link ")
    .replace(/[^a-z0-9\u4e00-\u9fff$?&+\s/-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function metadataText(message: LeadMessage) {
  const metadata = message.metadata ?? {};
  return [
    metadata.caption,
    metadata.filename,
    metadata.messageType,
    metadata.mimeType,
    metadata.fileCategory
  ].filter(Boolean).map(String).join(" ");
}

function conversationText(latestMessage: string, recentMessages: LeadMessage[]) {
  return normalize([
    ...recentMessages
      .filter((message) => message.direction === "inbound")
      .slice(0, 8)
      .map((message) => `${message.body} ${metadataText(message)}`),
    latestMessage
  ].join("\n"));
}

function traceIntents(decision: WhatsAppReplyDecision) {
  const raw = decision.blackBoxTrace.detectedIntents;
  return Array.isArray(raw) ? raw.map((value) => normalize(value)).filter(Boolean) : [];
}

function traceFlag(decision: WhatsAppReplyDecision, key: string) {
  return Boolean(decision.blackBoxTrace[key]);
}

function explicitHumanRequest(text: string) {
  return /\b(?:speak|talk|chat)\s+(?:to|with)\s+(?:a\s+)?(?:human|person|staff|manager|boss|marcus)|\b(?:human|person|staff|manager|boss|marcus)\s+(?:please|reply|call|contact|take over)|\bcall me\b|\bi want (?:a )?(?:human|person|manager|marcus)\b|\bstop (?:the )?bot\b/.test(text);
}

function seriousFrustration(text: string) {
  return /\b(?:angry|furious|unacceptable|complaint|complain|wtf|stupid|nonsense|already told you|why (?:do )?you keep repeating|why ask again|you asked already|are you blind|terrible service|very disappointed|fed up)\b|\?\?\?/.test(text);
}

function legalOrPaymentDispute(text: string) {
  return /\b(?:lawyer|legal action|sue|lawsuit|police report|case complaint|small claims|tribunal|contract dispute|breach of contract|refund dispute|payment dispute|overpaid|overpayment|wrong invoice|invoice dispute|deposit dispute|progress payment dispute|refuse to pay|withhold payment|chargeback)\b/.test(text);
}

function safetyOrDamageIssue(text: string) {
  return /\b(?:unsafe|dangerous|injury|injured|accident|electric shock|electrocution|fire hazard|gas leak|major leak|flooding|water damage|property damage|ceiling collapse|wall collapse|stop work order|worksite hazard)\b/.test(text);
}

function authorityProblem(text: string) {
  return /\b(?:approval rejected|permit rejected|submission rejected|authority notice|bca notice|ura notice|hdb notice|mcst notice|illegal work|unauthorised work|unauthorized work|without approval|stop work notice|enforcement notice)\b/.test(text);
}

function appointmentSignal(text: string, intents: string[], decision: WhatsAppReplyDecision) {
  return decision.appointmentStatus !== "none" ||
    ["site_visit_request", "appointment_request", "office_visit_request"].includes(decision.intent) ||
    intents.some((intent) => /site_visit_request|appointment_request|office_visit_request|meeting_availability/.test(intent)) ||
    /\b(?:appointment|site visit|meet|meeting|come down|office visit|available on|available this|book a slot)\b/.test(text);
}

function quotationSignal(text: string, intents: string[]) {
  return intents.some((intent) => /quotation_request/.test(intent)) ||
    /\b(?:prepare|send|need|want|request|provide|get)\s+(?:me\s+)?(?:a\s+)?(?:quote|quotation|proposal|estimate)|\bready (?:for|to) (?:quote|quotation)\b/.test(text);
}

function callOrChatSignal(text: string, intents: string[], decision: WhatsAppReplyDecision) {
  return decision.intent === "call_request" ||
    intents.includes("call_request") ||
    /\bcall me\b|\bgive me (?:a )?call\b|\bcan (?:you|marcus|someone|your team) call\b|\bcan we (?:chat|talk|speak)\b/.test(text);
}

function seriousBudgetOrTimeline(text: string, lead: Lead) {
  const hasBudget = /(?:\$|s\$)\s*\d[\d,.]*|\bbudget\s+(?:is|around|about|of)\b/.test(text) || Boolean(lead.intakeProfile?.budgetExpectation);
  const hasTimeline = /\b(?:move in|move-in|key collection|collect keys|start work|complete by|finish by|deadline|within \d+ (?:weeks?|months?))\b/.test(text) || Boolean(lead.intakeProfile?.timeline || lead.intakeProfile?.moveInDate || lead.intakeProfile?.keyCollectionDate);
  return hasBudget && hasTimeline;
}

function fileSignal(decision: WhatsAppReplyDecision, recentMessages: LeadMessage[]) {
  if (traceFlag(decision, "imageDetected") || traceFlag(decision, "documentDetected") || traceFlag(decision, "likelyFloorPlanDetected") || traceFlag(decision, "likelySitePhotoDetected")) return true;
  return recentMessages.some((message) => {
    if (message.direction !== "inbound") return false;
    const metadata = message.metadata ?? {};
    const type = normalize(metadata.messageType ?? metadata.type);
    const fileCategory = normalize(metadata.fileCategory);

    return ["image", "document", "video"].includes(type) || /floor_plan|site_photo/.test(fileCategory);
  });
}

function highlyQualified(lead: Lead) {
  return lead.leadCategory === "Hot" ||
    lead.leadLevel === "Gold Lead" ||
    lead.leadScore >= 75 ||
    lead.quotationReadiness >= 75 ||
    (lead.intakeProfile?.proposalReadinessScore ?? 0) >= 75 ||
    (lead.intakeProfile?.meetingReadinessScore ?? 0) >= 80;
}

function normalOnlySignal(text: string, intents: string[]) {
  return /^(?:hi|hello|hey|good morning|good afternoon|good evening|你好)[?.! ]*$/.test(text) ||
    intents.includes("portfolio_request") ||
    /\b(?:portfolio|past works?|instagram|project photos?)\b/.test(text);
}

export function classifyWhatsAppHandoffTier(input: {
  lead: Lead;
  latestMessage: string;
  recentMessages: LeadMessage[];
  decision: WhatsAppReplyDecision;
}): WhatsAppHandoffTierDecision {
  const currentText = normalize(input.latestMessage);
  const criticalIssue = safetyOrDamageIssue(currentText) || legalOrPaymentDispute(currentText) || authorityProblem(currentText);
  const immediateDeadline = /\b(?:deadline (?:is )?(?:today|tonight|tomorrow)|must (?:complete|submit|finish|confirm|respond|start|resolve|rectify) (?:it )?by (?:today|tonight|tomorrow)|(?:must|need to) (?:respond|confirm|resolve|rectify) (?:today|tonight|tomorrow))\b/.test(currentText);
  const knownClient = Boolean(input.lead.projectId || input.lead.wonDate ||
    input.lead.conversationRoute === "existing_client" || input.decision.conversationIntent === "existing_client_project_message");
  const listingOffer = !input.lead.intentManualOverride && !input.lead.deskSectionManualOverride && isBusinessListingSolicitation(input.latestMessage);
  const pausedListingConversation = !input.lead.intentManualOverride && !input.lead.deskSectionManualOverride &&
    input.decision.conversationIntent === "human_takeover_or_bot_paused" &&
    input.recentMessages.some(m => m.direction === "inbound" && isBusinessListingSolicitation(m.body));
  const routedNonSales = ["vendor_supplier_solicitation", "partnership_collaboration_outreach",
    "existing_vendor_or_business_contact", "recruitment_job_enquiry", "spam_scam_irrelevant",
    "wrong_number_or_general_chat"].includes(input.decision.conversationIntent);
  if (!knownClient && (listingOffer || (!criticalIssue && (routedNonSales || pausedListingConversation)))) {
    return {tier:"bot_handles_normally", reasons:["Non-sales business or contact enquiry"],
      pauseRequired:false,notifyMarcus:false,botContinues:!input.lead.botPaused,version:WHATSAPP_HANDOFF_TIER_VERSION};
  }
  if(input.decision.blackBoxTrace.awaitingDocumentContext===true && !input.decision.shouldReply && !input.decision.leadEligible){
    return {tier:"notify_marcus_continue_bot",notifyMarcus:true,pauseRequired:false,botContinues:true,reasons:["Document received without context"],version:WHATSAPP_HANDOFF_TIER_VERSION};
  }
  if (input.decision.blackBoxTrace.urgentTransfer===true) {
    const reason=input.decision.blackBoxTrace.progressRequest===true?"Progress update requested":input.decision.blackBoxTrace.contactChannelCheck===true?"Confirm contact channel":input.decision.intent==="quotation_request"?"Quotation request":
      input.decision.intent==="appointment_request"?"Appointment request":
      input.decision.intent==="call_request"?"Explicit human request":"Human review required";
    const reasons = [reason, immediateDeadline ? "Explicit imminent client deadline" : "",
      seriousFrustration(currentText) ? "Serious client frustration" : "",
      legalOrPaymentDispute(currentText) ? "Legal or payment dispute" : "",
      safetyOrDamageIssue(currentText) ? "Safety or property-damage issue" : "",
      authorityProblem(currentText) ? "Authority or approval enforcement issue" : ""].filter(Boolean);
    return {tier:"pause_and_escalate",notifyMarcus:true,pauseRequired:true,botContinues:false,reasons,version:WHATSAPP_HANDOFF_TIER_VERSION};
  }
  const text = input.decision.blackBoxTrace.aiMove ? normalize(input.latestMessage) : conversationText(input.latestMessage, input.recentMessages);
  const intents = traceIntents(input.decision);
  // A supplier's meeting, price list or catalogue is not a sales handoff.
  // Keep explicit requests for help and genuine safety escalations intact.
  if (input.decision.leadEligible === false && !["existing_client_project_message","human_takeover_or_bot_paused"].includes(input.decision.conversationIntent)
    && !explicitHumanRequest(text) && !legalOrPaymentDispute(text) && !safetyOrDamageIssue(text) && !authorityProblem(text)) {
    return {tier:"bot_handles_normally", reasons:["Routed outside sales"],pauseRequired:false,
      notifyMarcus:false,botContinues:true,version:WHATSAPP_HANDOFF_TIER_VERSION};
  }
  const pauseReasons = [
    immediateDeadline ? "Explicit imminent client deadline" : "",
    input.decision.conversationIntent === "existing_client_project_message" ? "Existing client project issue" : "",
    input.decision.conversationIntent === "human_takeover_or_bot_paused" ? "Human takeover requested" : "",
    explicitHumanRequest(text) ? "Explicit human request" : "",
    seriousFrustration(text) ? "Serious client frustration" : "",
    legalOrPaymentDispute(text) ? "Legal or payment dispute" : "",
    safetyOrDamageIssue(text) ? "Safety or property-damage issue" : "",
    authorityProblem(text) ? "Authority or approval enforcement issue" : "",
    callOrChatSignal(text, intents, input.decision) ? "Call or chat requested" : "",
    input.decision.intent === "site_visit_request"
      ? "Appointment interest - site visit requested"
      : appointmentSignal(text, intents, input.decision)
        ? "Appointment interest - human review requested"
        : "",
    quotationSignal(text, intents) || input.decision.intent === "quotation_request" ? "Quotation or proposal interest - human review requested" : "",
    traceFlag(input.decision, "majorLandedAa") ? "Serious landed A&A enquiry" : ""
  ].filter(Boolean);
  if (pauseReasons.length) {
    return {
      tier: "pause_and_escalate",
      reasons: [...new Set(pauseReasons)],
      pauseRequired: true,
      notifyMarcus: true,
      botContinues: false,
      version: WHATSAPP_HANDOFF_TIER_VERSION
    };
  }

  const notifyReasons = [
    fileSignal(input.decision, input.decision.blackBoxTrace.aiMove ? input.recentMessages.slice(0,1) : input.recentMessages) ? "Floor plan, site photo or project file received" : "",
    seriousBudgetOrTimeline(text, input.lead) ? "Serious budget and timeline shared" : "",
    highlyQualified(input.lead) ? "Highly qualified renovation lead" : "",
    input.decision.handoffRequired ? "Technical or manager review recommended" : ""
  ].filter(Boolean);
  if (notifyReasons.length && !normalOnlySignal(text, intents)) {
    return {
      tier: "notify_marcus_continue_bot",
      reasons: [...new Set(notifyReasons)],
      pauseRequired: false,
      notifyMarcus: true,
      botContinues: true,
      version: WHATSAPP_HANDOFF_TIER_VERSION
    };
  }

  return {
    tier: "bot_handles_normally",
    reasons: normalOnlySignal(text, intents) ? ["Routine enquiry handled by bot"] : ["No Marcus intervention required"],
    pauseRequired: false,
    notifyMarcus: false,
    botContinues: true,
    version: WHATSAPP_HANDOFF_TIER_VERSION
  };
}

export function isUrgentHandoff(tier: WhatsAppHandoffTier, reasons: string[]) {
  return tier === "pause_and_escalate" && reasons.some((reason) =>
    /legal|payment dispute|safety|property.damage|authority or approval|serious client frustration|imminent client deadline/i.test(reason));
}

export function subjectFor(tier: WhatsAppHandoffTier, reasons: string[]) {
  if (isUrgentHandoff(tier, reasons)) {
    if (reasons.some((reason) => /legal|payment dispute/i.test(reason))) return "URGENT LIMM Dispute - Marcus Review Required";
    if (reasons.some((reason) => /safety|damage/i.test(reason))) return "URGENT LIMM Safety Issue - Marcus Review Required";
    if (reasons.some((reason) => /imminent client deadline/i.test(reason))) return "URGENT LIMM Client Deadline - Marcus Review Required";
    if (reasons.some((reason) => /existing client/i.test(reason))) return "URGENT LIMM Client Issue - Bot Paused";
    return "URGENT LIMM Chat - Bot Pause and Marcus Review";
  }
  if (reasons.some((reason) => /appointment/i.test(reason))) return "LIMM Qualified Lead - Appointment Interest";
  if (reasons.some((reason) => /floor plan|site photo|project file/i.test(reason))) return "LIMM Qualified Lead - Project Files Received";
  if (reasons.some((reason) => /quotation|proposal/i.test(reason))) return "LIMM Qualified Lead - Quotation Interest";
  return tier === "pause_and_escalate" ? "LIMM Chat - Marcus Review Required" : "LIMM Qualified Lead - Marcus Notification";
}
