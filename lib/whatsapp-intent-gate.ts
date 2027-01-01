import { employment, senderEvidence, isBusinessListingSolicitation, SENDER_ROLE_VERSION, type SenderDesk } from "@/lib/whatsapp-sender-role";
import { applicantReply, applicantSignal, isSubmission } from "./whatsapp-applicant";
import type { Lead, LeadMessage } from "@/lib/types";

export const WHATSAPP_INTENT_GATE_VERSION = "v10.3.0-sender-role";
export const WHATSAPP_INTENT_GATE_RULE_VERSION = SENDER_ROLE_VERSION;
export const WHATSAPP_INTENT_CONTEXT_MESSAGE_LIMIT = 10;

export type ConversationIntent =
  | "genuine_new_renovation_lead"
  | "existing_client_project_message"
  | "vendor_supplier_solicitation"
  | "partnership_collaboration_outreach"
  | "recruitment_job_enquiry"
  | "spam_scam_irrelevant"
  | "wrong_number_or_general_chat"
  | "unclear_intent"
  | "human_takeover_or_bot_paused"
  | "existing_vendor_or_business_contact";

export type ConversationRoute =
  | "sales_lead"
  | "existing_client"
  | "vendor_inbox"
  | "partnership_review"
  | "recruitment_review"
  | "spam_suppressed"
  | "general_enquiry"
  | "intent_review"
  | "human_takeover"
  | "business_contact";

export type IntentAutoReplyPolicy =
  | "sales_brain"
  | "existing_client_acknowledgement"
  | "one_time_vendor_acknowledgement"
  | "one_time_partnership_acknowledgement"
  | "one_time_recruitment_acknowledgement"
  | "one_time_neutral_clarification"
  | "no_auto_reply";

export type LeadEligibilityDecision = {
  leadEligible: boolean;
  salesEligible: boolean;
  conversationRoute: ConversationRoute;
  shouldExtractLeadFacts: boolean;
  excludeFromCommandCoreSales: boolean;
  excludeFromMissionMap: boolean;
  excludeFromFollowUps: boolean;
  excludeFromQuotationReadiness: boolean;
  excludeFromLeadScoring: boolean;
  excludeFromSalesMetrics: boolean;
};

export type NormalizedInboundContent = {
  currentText: string;
  normalizedCurrentText: string;
  currentMessageType: string;
  recentMeaningfulMessages: LeadMessage[];
  recentInboundText: string;
  recentOutboundText: string;
  mergedContextText: string;
  meaningfulMessageCount: number;
};

export type IntentGateDecision = LeadEligibilityDecision & {
  deskSection?: SenderDesk;
  primaryIntent: ConversationIntent;
  conversationIntent: ConversationIntent;
  confidence: number;
  reasonCodes: string[];
  autoReplyPolicy: IntentAutoReplyPolicy;
  suggestedReply: string;
  classifierVersion: string;
  ruleVersion: string;
  classificationLatencyMs: number;
  classificationFailed: boolean;
  manualOverrideApplied: boolean;
  normalizedContent: NormalizedInboundContent;
};

export type IntentGateReplyPlan = {
  shouldUseSalesBrain: boolean;
  shouldReply: boolean;
  replyText: string;
  intentionalNoReplyReason: string | null;
  acknowledgementAlreadySent: boolean;
  acknowledgementIntent: ConversationIntent | null;
};

export const WHATSAPP_CONVERSATION_INTENTS: readonly ConversationIntent[] = [
  "genuine_new_renovation_lead",
  "existing_client_project_message",
  "vendor_supplier_solicitation",
  "partnership_collaboration_outreach",
  "recruitment_job_enquiry",
  "spam_scam_irrelevant",
  "wrong_number_or_general_chat",
  "unclear_intent",
  "human_takeover_or_bot_paused",
  "existing_vendor_or_business_contact"
] as const;

const INTENTS = new Set<ConversationIntent>(WHATSAPP_CONVERSATION_INTENTS);

const VENDOR_ACKNOWLEDGEMENT =
  "Thanks for reaching out and sharing your photography services. We’ll keep your details for future consideration.";

const GENERIC_VENDOR_ACKNOWLEDGEMENT =
  "Thanks for reaching out and sharing your services. We’ll keep your details for future consideration.";

const PARTNERSHIP_ACKNOWLEDGEMENT =
  "Thanks for reaching out about a possible collaboration. We’ll keep your details for the team to review.";

const RECRUITMENT_ACKNOWLEDGEMENT =
  "Thanks for your interest in LIMM Works. We’ll keep your message for the team to review.";

const NEUTRAL_CLARIFICATION =
  "Hi, you’ve reached LIMM Works. Do you need help with a project, or are you offering services or materials?";

const EXISTING_CLIENT_ACKNOWLEDGEMENT =
  "Thanks, noted. I’ll pass this to the project team to review and follow up.";

function normalize(text: unknown) {
  return String(text ?? "")
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/https?:\/\/\S+|www\.\S+/g, " link ")
    .replace(/[^a-z0-9\u4e00-\u9fff$?\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function timestamp(message: LeadMessage) {
  const parsed = Date.parse(message.createdAt || message.providerTimestamp || "");
  return Number.isFinite(parsed) ? parsed : 0;
}

function metadataText(message: LeadMessage) {
  const metadata = message.metadata ?? {};
  return [metadata.caption, metadata.filename, metadata.messageType, metadata.mimeType]
    .filter((value) => typeof value === "string" && value.trim())
    .map(String)
    .join(" ");
}

function isMeaningfulConversationMessage(message: LeadMessage) {
  if (message.direction !== "inbound" && message.direction !== "outbound") return false;
  if (message.channel !== "whatsapp") return false;
  const body = `${message.body ?? ""} ${metadataText(message)}`.trim();
  if (!body) return false;
  const type = String(message.metadata?.type ?? message.metadata?.event ?? "");
  return !/audit|debug|webhook|technical|internal_note/i.test(type);
}

export function assembleRecentContext(messages: LeadMessage[], limit = WHATSAPP_INTENT_CONTEXT_MESSAGE_LIMIT) {
  return [...messages]
    .filter(isMeaningfulConversationMessage)
    .sort((a, b) => timestamp(a) - timestamp(b))
    .slice(-Math.max(1, Math.min(WHATSAPP_INTENT_CONTEXT_MESSAGE_LIMIT, limit)));
}

export function normalizeInboundContent(input: {
  currentMessageText: string;
  currentMessageType: string;
  recentMessages?: LeadMessage[];
  lead?: Lead | null;
}): NormalizedInboundContent {
  // A burst of photos must not push the sender's own explanation out of the role check.
  // Preserve at most ten messages and never borrow another lead's statements.
  const available=(input.recentMessages||[]).filter(m=>!input.lead?.id || !m.leadId || m.leadId===input.lead.id);
  let recentMeaningfulMessages = assembleRecentContext(available);
  if (["image","document","unsupported"].includes(input.currentMessageType) && available.length>WHATSAPP_INTENT_CONTEXT_MESSAGE_LIMIT){
    const anchors=available.filter(m=>m.direction==="inbound" && m.channel==="whatsapp" && isMeaningfulConversationMessage(m) &&
      (!m.metadata?.messageType || m.metadata.messageType==="text" || !!m.metadata.caption) &&
      !/^\[.*whatsapp .*received.*\]$|^confirmed (?:meta|facebook|instagram) ad context/i.test(m.body.trim()))
      .sort((a,b)=>timestamp(a)-timestamp(b)).slice(-3);
    const extra=anchors.filter(m=>!recentMeaningfulMessages.includes(m));
    if(extra.length)recentMeaningfulMessages=assembleRecentContext([...extra,...recentMeaningfulMessages.slice(extra.length)]);
  }
  const inbound = recentMeaningfulMessages
    .filter((message) => message.direction === "inbound")
    .map((message) => `${message.body} ${metadataText(message)}`.trim())
    .filter(Boolean);
  const outbound = recentMeaningfulMessages
    .filter((message) => message.direction === "outbound")
    .map((message) => message.body.trim())
    .filter(Boolean);
  const currentText = String(input.currentMessageText ?? "").trim();
  const recentInboundText = inbound.join("\n");
  const recentOutboundText = outbound.join("\n");
  const mergedContextText = [
    input.lead?.conversationIntent,
    input.lead?.conversationRoute,
    input.lead?.propertyType,
    input.lead?.serviceType,
    input.lead?.scopeSummary,
    input.lead?.lastClientMessage,
    recentInboundText,
    currentText
  ].filter(Boolean).join("\n");

  return {
    currentText,
    normalizedCurrentText: normalize(currentText),
    currentMessageType: normalize(input.currentMessageType),
    recentMeaningfulMessages,
    recentInboundText,
    recentOutboundText,
    mergedContextText,
    meaningfulMessageCount: recentMeaningfulMessages.length
  };
}

function isExistingClient(lead?: Lead | null) {
  if (!lead) return false;
  return Boolean(
    lead.projectId ||
    lead.wonDate ||
    (lead.confirmedValue ?? 0) > 0 ||
    lead.salesStage === "Won" ||
    lead.quotationStatus === "Accepted" ||
    lead.conversationRoute === "existing_client" ||
    lead.conversationIntent === "existing_client_project_message"
  );
}

function hasStrongRenovationSignal(text: string, messageType: string) {
  if (["image", "document", "video"].includes(messageType) && /floor plan|floorplan|layout|site photo|renovation|kitchen|bathroom|toilet|carpentry/.test(text)) return true;
  return /\b(?:hdb|bto|condo|landed|terrace|semi d|bungalow|walk ?up apartment|commercial unit|office renovation|renovat(?:e|ion)|reno|a\s*&?\s*a|addition|alteration|extension|kitchen|bathroom|toilet|carpentry|wardrobe|cabinet|hack(?:ing)?|floor plan|floorplan|site visit|interior design)\b|\u88c5\u4fee|\u5168\u5c4b|\u6574\u5c4b/.test(text);
}

function hasExistingProjectSignal(text: string) {
  return /\b(?:our|my)\s+(?:current\s+)?(?:project|renovation|site)|\b(?:your worker|your workers|project manager|site progress|defect|rectification|variation order|progress payment|handover|warranty|after sales|after-sales|ongoing works?)\b/.test(text);
}

function hasExplicitNewProjectSignal(text: string) {
  return /\b(?:another|new|separate|second)\s+(?:home|house|unit|property|project)|\b(?:planning|want|looking)\s+to\s+renovat(?:e|ion)\s+(?:a\s+)?(?:new|another|second)|\bnew renovation enquiry\b/.test(text);
}

function hasSpamOrScamSignal(text: string) {
  return /\b(?:crypto|bitcoin|forex signal|investment return|guaranteed return|online casino|betting|loan offer|instant loan|claim your prize|you have won|verify your account|password|one time password|otp|adult service|click link to unlock)\b/.test(text);
}

function hasRecruitmentSignal(text: string) {
  return /\b(?:apply for (?:a )?(?:job|position|role)|job application|job vacancy|career opportunity|internship|intern position|looking for (?:a )?job|seeking employment|send (?:my )?(?:cv|resume)|attached (?:my )?(?:cv|resume)|are you hiring|work for your company)\b|\u6c42\u804c|\u62db\u8058/.test(text);
}

function hasPartnershipSignal(text: string) {
  return /\b(?:partnership|collaborat(?:e|ion)|work together|referral partnership|cross promotion|cross-promotion|strategic partner|business proposal|affiliate|influencer collaboration|joint venture)\b/.test(text);
}

function hasVendorSignal(text: string) {
  const offeringLanguage = /\b(?:i am|i'm|im|we are|we're|from|represent)\b.{0,45}\b(?:provide|offer|specialise|specialize|supplier|services?)\b|\b(?:we provide|we offer|our services?|our pricing|our rates?|our packages?|supplier of|would like to introduce|hope to hear from you)\b/.test(text);
  const vendorService = /\b(?:photograph(?:y|er)|videograph(?:y|er)|drone|content creation|digital marketing|seo services?|social media services?|printing services?|signage supplier|material supplier|tile supplier|sanitary supplier|lighting supplier|furniture supplier|software services?|web design services?|lead generation services?|cleaning services?|courier services?|interior design services?|renovation services?|carpentry services?|contractor|subcontractor|electrician|plumbing services?)\b/.test(text);
  const salesCollateral = /\b(?:our pricing|price list|rate card|promo(?:tion)?|package|quotation attached|catalogue|brochure)\b|\$\s*\d+/.test(text);
  return (offeringLanguage && (vendorService || salesCollateral)) || (vendorService && salesCollateral && /\b(?:our|we|from)\b/.test(text));
}

function hasWrongNumberOrGeneralSignal(text: string) {
  return /\b(?:wrong number|wrong person|stop messaging|do not contact|don't contact|not interested|who is this|how are you|what time is it|happy birthday|good night friend|personal chat)\b/.test(text);
}

function hasOptOutSignal(text: string) {
  return /^(?:stop|stop please|please stop|no more messages)[? ]*$|别再联系|不要联系|不要再发/.test(text) || /\b(?:stop messaging|stop contacting|do not contact|don t contact|dont contact|unsubscribe|remove my number|opt out)\b/.test(text);
}

function isGreetingOrBusinessPing(text: string) {
  return /^(?:hi|hello|hey|good morning|good afternoon|good evening|are you there|can reply|anyone there|\u4f60\u597d)[?.!\s]*$/.test(text);
}

function isShortLeadFact(text: string) {
  return /^(?:hdb|bto|condo|landed|terrace|semi d|bungalow|commercial|office|(?:walk[ -]?up )?apartment|[1-5]\s*(?:(?:room|rm)(?:\s+flat)?|flat)?|full work|full works|full reno|full renovation|kitchen|bathroom|toilet|carpentry|a\s*&?\s*a|aa|\u5168\u5c4b\u88c5\u4fee|[1-5]\s*\u623f)$/.test(text);
}

function hasActiveSalesConversationContext(lead?: Lead | null) {
  return lead?.leadEligible === true && lead.conversationIntent === "genuine_new_renovation_lead" &&
    lead.conversationRoute === "sales_lead" && Boolean(lead.propertyType || lead.intentReasonCodes?.some(code =>
      ["sender_requests_work", "reviewed_customer_request", "confirmed_buyer_context", "renovation_project_signal", "manual_intent_override"].includes(code)));
}

function routeForIntent(intent: ConversationIntent): ConversationRoute {
  return {
    genuine_new_renovation_lead: "sales_lead",
    existing_client_project_message: "existing_client",
    vendor_supplier_solicitation: "vendor_inbox",
    partnership_collaboration_outreach: "partnership_review",
    recruitment_job_enquiry: "recruitment_review",
    spam_scam_irrelevant: "spam_suppressed",
    wrong_number_or_general_chat: "general_enquiry",
    unclear_intent: "intent_review",
    human_takeover_or_bot_paused: "human_takeover",
    existing_vendor_or_business_contact: "business_contact"
  }[intent] as ConversationRoute;
}

function policyForIntent(intent: ConversationIntent): IntentAutoReplyPolicy {
  return {
    genuine_new_renovation_lead: "sales_brain",
    existing_client_project_message: "existing_client_acknowledgement",
    vendor_supplier_solicitation: "one_time_vendor_acknowledgement",
    partnership_collaboration_outreach: "one_time_partnership_acknowledgement",
    recruitment_job_enquiry: "one_time_recruitment_acknowledgement",
    spam_scam_irrelevant: "no_auto_reply",
    wrong_number_or_general_chat: "one_time_neutral_clarification",
    unclear_intent: "one_time_neutral_clarification",
    human_takeover_or_bot_paused: "no_auto_reply",
    existing_vendor_or_business_contact: "no_auto_reply"
  }[intent] as IntentAutoReplyPolicy;
}

function replyForIntent(intent: ConversationIntent, currentText = "") {
  if (intent === "vendor_supplier_solicitation") {
    return /photograph|videograph|drone/.test(currentText) ? VENDOR_ACKNOWLEDGEMENT : GENERIC_VENDOR_ACKNOWLEDGEMENT;
  }
  if (intent === "partnership_collaboration_outreach") return PARTNERSHIP_ACKNOWLEDGEMENT;
  if (intent === "recruitment_job_enquiry") return RECRUITMENT_ACKNOWLEDGEMENT;
  if (intent === "wrong_number_or_general_chat" || intent === "unclear_intent") return NEUTRAL_CLARIFICATION;
  if (intent === "existing_client_project_message") return EXISTING_CLIENT_ACKNOWLEDGEMENT;
  return "";
}

export function determineLeadEligibility(intent: ConversationIntent): LeadEligibilityDecision {
  const leadEligible = intent === "genuine_new_renovation_lead";
  return {
    leadEligible,
    salesEligible: leadEligible,
    conversationRoute: routeForIntent(intent),
    shouldExtractLeadFacts: leadEligible,
    excludeFromCommandCoreSales: !leadEligible,
    excludeFromMissionMap: !leadEligible,
    excludeFromFollowUps: !leadEligible,
    excludeFromQuotationReadiness: !leadEligible,
    excludeFromLeadScoring: !leadEligible,
    excludeFromSalesMetrics: !leadEligible
  };
}

export function isSalesEligibleLead(lead: Lead | null | undefined) {
  return Boolean(lead && lead.leadEligible !== false);
}

function priorNonSalesIntent(lead?: Lead | null): ConversationIntent | null {
  const intent = lead?.conversationIntent;
  if (!intent || !INTENTS.has(intent)) return null;
  if ([
    "vendor_supplier_solicitation",
    "partnership_collaboration_outreach",
    "recruitment_job_enquiry",
    "existing_vendor_or_business_contact"
  ].includes(intent)) return intent;
  return null;
}

function classifyDeterministically(input: {
  content: NormalizedInboundContent;
  lead?: Lead | null;
  botPaused?: boolean;
}): { intent: ConversationIntent; confidence: number; reasonCodes: string[]; manualOverrideApplied: boolean; deskSection?: SenderDesk } {
  if (input.botPaused || input.lead?.botPaused) {
    return { intent: "human_takeover_or_bot_paused", confidence: 1, reasonCodes: ["bot_paused_or_human_takeover"], manualOverrideApplied: false };
  }

  const { content, lead } = input;
  const text = content.normalizedCurrentText;
  const role = senderEvidence(content, lead);
  const result = (intent: ConversationIntent, confidence: number, reason: string, deskSection?: SenderDesk) =>
    ({intent, confidence, reasonCodes:[reason], deskSection, manualOverrideApplied:false});
  const clarify = (reason:string) => result("unclear_intent", 0.55, reason, "review");
  const known = (section?:SenderDesk) => result("existing_vendor_or_business_contact",0.97,"persisted_non_sales_business_context",
    section === "job_subcon" ? "job_subcon" : "supplier");
  if (hasOptOutSignal(text)) return result("wrong_number_or_general_chat",1,"explicit_contact_opt_out");
  if (lead?.isSpam || hasSpamOrScamSignal(text)) return result("spam_scam_irrelevant",0.99,"spam_or_scam_language");
  if (hasWrongNumberOrGeneralSignal(text)) return result("wrong_number_or_general_chat",0.97,"explicit_wrong_number_or_general_chat");
  const manual = lead?.intentManualOverride;
  if (manual && INTENTS.has(manual) && manual !== "genuine_new_renovation_lead")
    return {intent:manual, confidence:1, reasonCodes:["manual_intent_override"], manualOverrideApplied:true};
  if (lead?.deskSectionManualOverride && lead.deskSection !== "client") {
    if (lead.deskSection === "review") return { ...clarify("manual_review"),manualOverrideApplied:true };
    return { ...known(lead.deskSection),manualOverrideApplied:true };
  }
  const application=applicantSignal(content,lead);
  const protectedRole=Boolean(manual||lead?.deskSectionManualOverride||isExistingClient(lead)||hasActiveSalesConversationContext(lead));
  if(application==="agency" && !role.buyer && !protectedRole)
    return result("vendor_supplier_solicitation",0.99,"staffing_service","job_subcon");
  // The older trade classifier also puts personal job searches in job_subcon.
  // Allow their subsequent application without overriding a confirmed supplier.
  const priorSearch = role.previousOffer==="job_subcon" && role.jobContext &&
    (!lead?.conversationRoute || lead.conversationRoute==="recruitment_review" || lead.conversationRoute==="intent_review");
  if(!protectedRole && !role.buyer && !role.previousBuyer && (!role.previousOffer || priorSearch) && lead?.deskSection!=="supplier" &&
      ["cv","application","context","vacancy"].includes(application))
    return result("recruitment_job_enquiry",0.99,"applicant_"+application,"job_subcon");
  if (application!=="exclude" && application!=="agency" && !protectedRole && ((!role.buyer && employment.test(role.current)) || hasRecruitmentSignal(text) || /\b(?:looking for work|need a job|job openings?|vacancies|any vacancy|job seeker|job wanted)\b|找工|应聘|招工/.test(text)))
    return result("recruitment_job_enquiry",0.98,"recruitment_or_job_language","job_subcon");
  if (isExistingClient(lead) && (hasExistingProjectSignal(text) || !hasExplicitNewProjectSignal(text)))
    return result("existing_client_project_message",0.98,"existing_project_record","client");
  if (!protectedRole && application!=="exclude" && role.jobContext && !role.buyer && /\b(?:i|im|my)\b.{0,60}\b(?:work|job|experience|vacancy|employ|join|resume|application)\b/.test(role.current))
    return result("recruitment_job_enquiry",0.98,"applicant_followup","job_subcon");
  if (isBusinessListingSolicitation(content.currentText)) {
    if (manual === "genuine_new_renovation_lead")
      return {intent:manual,confidence:1,reasonCodes:["manual_intent_override"],deskSection:"client",manualOverrideApplied:true};
    if (lead?.deskSectionManualOverride && lead.deskSection === "client")
      return {intent:"genuine_new_renovation_lead",confidence:1,reasonCodes:["manual_desk_override"],deskSection:"client",manualOverrideApplied:true};
    return result("vendor_supplier_solicitation",0.99,"business_listing_solicitation","supplier");
  }
  if (role.offer && role.buyer) return clarify("mixed_buyer_and_seller_signals");
  if (role.offer && role.offer === role.previousOffer) return known(role.offer);
  if (role.offer) return result("vendor_supplier_solicitation",0.99,
    role.offer==="job_subcon" ? "sender_offers_trade_work" : "sender_offers_materials_or_service",role.offer);
  if (hasPartnershipSignal(text) && !role.buyer)
    return result("partnership_collaboration_outreach",0.96,"partnership_or_collaboration_language","supplier");
  if (!role.buyer && hasVendorSignal(text) && /\b(?:we provide|we offer|our (?:services?|rates|pricing|packages?)|would like to introduce|we also provide)\b/.test(text))
    return result("vendor_supplier_solicitation",0.98,"sender_offers_business_service","supplier");

  const confirmed = priorNonSalesIntent(lead) || ["vendor_inbox","business_contact","partnership_review","recruitment_review"].includes(lead?.conversationRoute ?? "");
  const deskNonSales = lead?.deskSection === "supplier" || lead?.deskSection === "job_subcon";
  if (manual === "genuine_new_renovation_lead" && !role.tradeAmbiguity && !role.previousOffer)
    return {intent:manual,confidence:1,reasonCodes:["manual_intent_override"],deskSection:"client",manualOverrideApplied:true};
  if (confirmed || role.previousOffer) {
    if (role.buyer) return clarify("business_contact_with_new_project_request");
    return known(role.previousOffer || lead?.deskSection);
  }
  // A generic request for company information is not an instruction to carry out work.
  if(!role.previousBuyer && !hasActiveSalesConversationContext(lead) && !deskNonSales &&
    /(?:^|\s)what do you do$/.test(role.current) &&
    !/\b(?:my|our|quote|house|unit|flat|home|hdb|condo|landed|install|renovate|need|want)\b/.test(role.current))
    return clarify("insufficient_intent_evidence");
  if (role.buyer) return result("genuine_new_renovation_lead",0.98,"sender_requests_work","client");
  if (deskNonSales) return known(lead?.deskSection);
  if (!role.previousBuyer && !hasActiveSalesConversationContext(lead) && /^(?:https?:\/\/\S+|www\.\S+)(?:\s+(?:https?:\/\/\S+|www\.\S+))*$/i.test(content.currentText.trim()))
    return clarify("standalone_link_review");
  if (role.tradeAmbiguity && (!role.previousBuyer || /\b(?:looking for|seeking|any)\b/.test(role.current))) return clarify("unclear_direction_of_work");
  if (role.previousBuyer || hasActiveSalesConversationContext(lead))
    return result("genuine_new_renovation_lead",0.94,"confirmed_buyer_context","client");
  if (isGreetingOrBusinessPing(text) || /^(?:hi|hello|hey|price list|catalogue|catalog|supplier|contractor|services?|price|quote|quotation|tiles|materials|photos?|looking for work)$/.test(role.current))
    return clarify("insufficient_sender_role");
  if (/^(?:confirmed )?(?:meta |facebook |instagram )?ad (?:context|referral)\b/.test(role.current))
    return clarify("ad_does_not_confirm_sender_role");
  if (/\b(?:hdb|condo|landed) (?:union|association|magazine|publication|newsletter|directory|advertising|board|agency|authority)\b/.test(text) &&
      !/\b(?:renovate|quote|install|replace|repair|my home|my unit|site visit)\b/.test(text))return clarify("insufficient_sender_role");
  if (hasStrongRenovationSignal(text, content.currentMessageType) || isShortLeadFact(text) ||
      /\b(?:quote for|quotation for|price for|how much|site visit|appointment|meet|portfolio|past works?|when can you|can you finish|can do|can hack)\b/.test(text))
    return result("genuine_new_renovation_lead",0.91,"renovation_project_signal","client");
  return clarify("insufficient_intent_evidence");
}

export function classifyConversationIntent(input: {
  currentMessageText: string;
  currentMessageType: string;
  recentMessages?: LeadMessage[];
  lead?: Lead | null;
  botPaused?: boolean;
}): IntentGateDecision {
  const startedAt = performance.now();
  let normalizedContent: NormalizedInboundContent = {
    currentText: "",
    normalizedCurrentText: "",
    currentMessageType: "",
    recentMeaningfulMessages: [],
    recentInboundText: "",
    recentOutboundText: "",
    mergedContextText: "",
    meaningfulMessageCount: 0
  };
  try {
    normalizedContent = normalizeInboundContent(input);
    const classified = classifyDeterministically({ content: normalizedContent, lead: input.lead, botPaused: input.botPaused });
    const eligibility = determineLeadEligibility(classified.intent);
    const contactOptOut = classified.reasonCodes.includes("explicit_contact_opt_out") ||
      classified.reasonCodes.includes("manual_review") || classified.intent === "wrong_number_or_general_chat";
    const chinese = /[\u4e00-\u9fff]/.test(normalizedContent.currentText);
    let suggestedReply = replyForIntent(classified.intent, normalizedContent.normalizedCurrentText);
    if (classified.intent === "unclear_intent" && chinese)
      suggestedReply = "您好，请问您是需要我们帮忙装修，还是想向我们提供材料或施工服务？";
    if (classified.intent === "recruitment_job_enquiry")
      suggestedReply=applicantReply(normalizedContent,classified.reasonCodes[0]||"");
    if (classified.intent === "vendor_supplier_solicitation") {
      if (classified.deskSection === "job_subcon")
        suggestedReply = chinese ? "谢谢您介绍施工服务，我们会保留您的联系方式，有合适的工程再联系您。" :
          "Thanks for introducing your team. We’ll keep your details on file in case a suitable project comes up.";
      else if (chinese) suggestedReply = "谢谢您介绍产品和服务，我们会保留您的资料，有需要时再联系您。";
      else if (/suppl(?:y|ier|ying)|catalog|brochure|sourcing|products?|materials?|samples?|showroom/.test(normalizedContent.normalizedCurrentText))
        suggestedReply = "Thanks for introducing your products. We’ll keep your details on file for future sourcing.";
    }
    return {
      ...eligibility,
      deskSection: classified.deskSection,
      primaryIntent: classified.intent,
      conversationIntent: classified.intent,
      confidence: classified.confidence,
      reasonCodes: classified.reasonCodes,
      autoReplyPolicy: contactOptOut || classified.reasonCodes.includes("standalone_link_review") ? "no_auto_reply" : policyForIntent(classified.intent),
      suggestedReply: contactOptOut || classified.reasonCodes.includes("standalone_link_review") ? "" : suggestedReply,
      classifierVersion: WHATSAPP_INTENT_GATE_VERSION,
      ruleVersion: WHATSAPP_INTENT_GATE_RULE_VERSION,
      classificationLatencyMs: Math.max(0, performance.now() - startedAt),
      classificationFailed: false,
      manualOverrideApplied: classified.manualOverrideApplied,
      normalizedContent
    };
  } catch {
    const intent: ConversationIntent = "unclear_intent";
    return {
      ...determineLeadEligibility(intent),
      primaryIntent: intent,
      conversationIntent: intent,
      confidence: 0,
      reasonCodes: ["classifier_failure_safe_suppression"],
      autoReplyPolicy: "no_auto_reply",
      suggestedReply: "",
      classifierVersion: WHATSAPP_INTENT_GATE_VERSION,
      ruleVersion: WHATSAPP_INTENT_GATE_RULE_VERSION,
      classificationLatencyMs: Math.max(0, performance.now() - startedAt),
      classificationFailed: true,
      manualOverrideApplied: false,
      normalizedContent
    };
  }
}

function acknowledgedIntentsFromLead(lead?: Lead | null) {
  const state = lead?.conversationSafetyState ?? {};
  const values = state.acknowledgedIntents;
  return Array.isArray(values) ? values.map(String) : [];
}

function acknowledgementAlreadySent(
  intent: ConversationIntent,
  expectedReply: string,
  lead: Lead | null | undefined,
  messages: LeadMessage[]
) {
  const acknowledged = acknowledgedIntentsFromLead(lead);
  if (acknowledged.includes(intent)) return true;
  const business = ["vendor_supplier_solicitation","partnership_collaboration_outreach","recruitment_job_enquiry"];
  if (business.includes(intent) && acknowledged.some(previous => business.includes(previous))) return true;
  const expected = normalize(expectedReply);
  return messages.some((message) => {
    if (message.direction !== "outbound" || !message.body.trim() || (lead?.id && message.leadId && message.leadId !==lead.id)) return false;
    const metadataIntent = String(message.metadata?.conversationIntent ?? message.metadata?.intentGateIntent ?? "");
    const policy = String(message.metadata?.autoReplyPolicy ?? "");
    return (business.includes(intent) && business.includes(metadataIntent)) || metadataIntent === intent || policy === policyForIntent(intent) || (expected && normalize(message.body) === expected);
  });
}

export function planReplyOrNoReply(input: {
  intentGate: IntentGateDecision;
  lead?: Lead | null;
  recentMessages?: LeadMessage[];
  autoReplyEnabled: boolean;
}): IntentGateReplyPlan {
  const gate = input.intentGate;
  if (gate.leadEligible && gate.autoReplyPolicy === "sales_brain") {
    return {
      shouldUseSalesBrain: true,
      shouldReply: input.autoReplyEnabled,
      replyText: "",
      intentionalNoReplyReason: input.autoReplyEnabled ? null : "auto_reply_disabled",
      acknowledgementAlreadySent: false,
      acknowledgementIntent: null
    };
  }

  if (gate.autoReplyPolicy === "no_auto_reply" || gate.classificationFailed) {
    return {
      shouldUseSalesBrain: false,
      shouldReply: false,
      replyText: "",
      intentionalNoReplyReason: gate.classificationFailed ? "intent_classifier_failed_safe_suppression" : `${gate.primaryIntent}_suppressed`,
      acknowledgementAlreadySent: false,
      acknowledgementIntent: null
    };
  }

  // An invitation to submit a CV is not a receipt for that CV. Only a known
  // vacancy-only acknowledgement can advance once to a first submission.
  const prior=input.lead?.conversationSafetyState;
  const relevant=(input.recentMessages||[]).filter(m=>m.direction==="outbound" && m.channel==="whatsapp" &&
    (!input.lead?.id||m.leadId===input.lead.id) && m.metadata?.conversationIntent==="recruitment_job_enquiry");
  const receiptDue=isSubmission(gate) && prior?.applicantAcknowledgement==="vacancy" &&
    !relevant.some(m=>m.metadata?.applicantAcknowledgement!=="vacancy");
  const alreadySent = !receiptDue && acknowledgementAlreadySent(
    gate.primaryIntent,
    gate.suggestedReply,
    input.lead,
    input.recentMessages ?? []
  );
  return {
    shouldUseSalesBrain: false,
    shouldReply: input.autoReplyEnabled && !alreadySent && Boolean(gate.suggestedReply.trim()),
    replyText: alreadySent ? "" : gate.suggestedReply,
    intentionalNoReplyReason: alreadySent
      ? `${gate.primaryIntent}_acknowledgement_already_sent`
      : input.autoReplyEnabled
        ? null
        : "auto_reply_disabled",
    acknowledgementAlreadySent: alreadySent,
    acknowledgementIntent: gate.primaryIntent
  };
}

export function conversationIntentLabel(intent: ConversationIntent) {
  return {
    genuine_new_renovation_lead: "Renovation lead",
    existing_client_project_message: "Existing client",
    vendor_supplier_solicitation: "Vendor / supplier",
    partnership_collaboration_outreach: "Partnership",
    recruitment_job_enquiry: "Recruitment",
    spam_scam_irrelevant: "Spam / scam",
    wrong_number_or_general_chat: "General / wrong number",
    unclear_intent: "Intent unclear",
    human_takeover_or_bot_paused: "Human takeover",
    existing_vendor_or_business_contact: "Business contact"
  }[intent];
}
