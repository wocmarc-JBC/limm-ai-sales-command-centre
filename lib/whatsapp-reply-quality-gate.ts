import type { Lead, LeadMessage } from "@/lib/types";
import { attachmentEvidence, isPassiveIntakeOffer, isExplicitTimelineQuestion, isPilingReview, pilingSpecs } from "@/lib/whatsapp-grounded-context";
import {
  composeReferralAwareFirstTouchReply,
  getWhatsAppReferralContext
} from "@/lib/whatsapp-referral-context";
import { buildTradeKnowledgeReply } from "@/lib/whatsapp-trade-knowledge";

export type WhatsAppReplyQualityGateResult = {
  replyText: string;
  rewritten: boolean;
  reason: string;
  handoffRequired: boolean;
  answeredDirectQuestion: boolean;
  askedNextBestQuestion: boolean;
  questionCount: number;
  knownFloorPlan: boolean;
  knownSitePhotos: boolean;
  repeatedQuestionTopic?: string;
  repeatedQuestionCount?: number;
  confirmedReferralContextUsed?: boolean;
  referralServiceKey?: string;
  tradeKnowledgeUsed?: boolean;
  tradeKnowledgeKey?: string;
  tradeKnowledgeTrade?: string;
};

function normalize(value: unknown) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[^a-z0-9\u4e00-\u9fff?$\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function messageText(message: LeadMessage) {
  const metadata = message.metadata ?? {};
  return [
    message.body,
    metadata.caption,
    metadata.filename,
    metadata.mimeType,
    metadata.messageType,
    metadata.fileCategory
  ].filter(Boolean).map(String).join(" ");
}

function inboundHistory(messages: LeadMessage[]) {
  return messages
    .filter((message) => message.direction === "inbound")
    .map(messageText)
    .join("\n");
}

function detectsFrustration(text: string) {
  return /\b(?:wtf|stupid|nonsense|shit|already told you|why (?:do )?you keep repeating|why ask again|you asked already|are you blind|floorplan already sent|floor plan already sent|photos already (?:sent|have been sent))\b|\?\?\?/.test(text);
}

function isPriceQuestion(text: string) {
  return /how much|roughly|rough cost|price|cost|estimate|within budget/.test(text);
}

function isSalesReadyIntent(intent: string) {
  return ["call_request", "quotation_request", "site_visit_request", "appointment_request", "office_visit_request"].includes(intent);
}

function repeatedQuestionCount(messages: LeadMessage[], matcher: (text: string) => boolean) {
  return messages.filter((message) => message.direction === "inbound" && matcher(normalize(messageText(message)))).length;
}

function hasPreviousWhatsAppReply(messages: LeadMessage[]) {
  return messages.some((message) =>
    message.direction === "outbound" &&
    message.channel === "whatsapp" &&
    Boolean(message.body.trim())
  );
}

function directAnswer(input: {
  text: string;
  intent: string;
  knownFloorPlan: boolean;
  knownSitePhotos: boolean;
  repeatedPriceCount: number;
}) {
  const { text, intent, knownFloorPlan, knownSitePhotos, repeatedPriceCount } = input;

  // The single v9 planner uses merged memory to compose these high-value
  // acknowledgements. Do not overwrite them with a context-free fallback.
  if (isSalesReadyIntent(intent) || intent === "unsupported_service_question" || intent === "simple_acknowledgement") return null;

  if (/laminated? wall cladding|laminate wall cladding/.test(text)) {
    return { reply: "Yes, we can do laminated wall cladding. The suitable backing, laminate type and joint detailing will depend on the wall condition and the finish you want. Is this for a feature wall, bedroom, living room or another area?", reason: "answer_first_override", handoffRequired: false };
  }

  if (intent === "hacking_wall" || /can (?:you )?(?:hack|remove|demo).*(?:wall)|wall.*(?:hack|remove|demo)/.test(text)) {
    const evidence = knownFloorPlan
      ? "We already have the floor plan, so the next step is to identify the exact wall and check whether it is structural or contains concealed services."
      : "We will need the floor plan and exact wall location to check whether it is structural or contains concealed services.";
    return { reply: `We can assess the wall hacking, but we cannot confirm it from a photo alone. ${evidence} Which wall are you planning to remove?`, reason: "answer_first_override", handoffRequired: false };
  }

  if (isExplicitTimelineQuestion(text)) {
    return { reply: "The timeline depends on the actual scope, site conditions, approvals if needed and material lead times. We can work out a realistic programme once those details are reviewed. Do you have a target completion date?", reason: "grounded_timeline_answer", handoffRequired: false };
  }

  if (/\b(?:appointment|meeting|meet|appt|office visit)\b/.test(text)) {
    return { reply: "Your preferred meeting time is noted, but it is not confirmed yet because Marcus needs to check availability. We will confirm the slot or propose the nearest available timing.", reason: "answer_first_override", handoffRequired: false };
  }

  if (intent === "portfolio_request" || /past works?|portfolio|project photos?/.test(text)) {
    return { reply: "You can view our past works here: https://www.instagram.com/limmworks/\n\nWe can also shortlist more relevant examples after reviewing your property and scope.", reason: "answer_first_override", handoffRequired: false };
  }

  if (intent === "identity_question" || /are you (?:ai|human)|chatbot|\bbot\b/.test(text)) {
    return { reply: "This WhatsApp chat is assisted by LIMM's enquiry assistant. Important project details and any matters needing judgment are routed to Marcus and the team.", reason: "answer_first_override", handoffRequired: false };
  }

  if (intent === "price_question" || isPriceQuestion(text)) {
    if (repeatedPriceCount >= 3) {
      return {
        reply: "I understand you need a clearer cost direction. You have already asked about pricing and provided enough information for the next review step, so I will stop the intake questions and route the conversation to Marcus and the team.",
        reason: "repeated_price_question_handoff",
        handoffRequired: true
      };
    }
    if (repeatedPriceCount >= 2) {
      return {
        reply: knownFloorPlan || knownSitePhotos
          ? "I understand you are trying to confirm whether the project fits your budget. We already have the files and details you sent, so I will not repeat the same questions. The team should now review the proposed scope and advise a realistic cost direction."
          : "I understand you are trying to confirm whether the project fits your budget. Rather than repeat the same general answer, the useful next step is for the team to review the main scope and advise a realistic cost direction.",
        reason: "repeated_price_question_escalation",
        handoffRequired: false
      };
    }
    if (knownFloorPlan || knownSitePhotos) {
      return { reply: "I understand you are checking whether the project is within budget. We already have the files you sent, so I will not ask for them again. The useful next step is for the team to review the proposed scope and advise a realistic cost direction.", reason: "answer_first_override", handoffRequired: false };
    }
    return { reply: "Cost depends mainly on the property, work scope, site condition and material level, so I do not want to give you a misleading figure. What are the main areas you plan to renovate?", reason: "answer_first_override", handoffRequired: false };
  }

  return null;
}

function stripKnownFileRequests(reply: string, knownFloorPlan: boolean, knownSitePhotos: boolean) {
  let result = reply;
  if (knownFloorPlan) {
    result = result
      .replace(/(?:Could|Can|May) you (?:please )?(?:send|share)(?: over)? (?:your |the )?floor\s*plan[^?.!]*[?.!]?/gi, "")
      .replace(/(?:send|share)(?: over)? (?:your |the )?floor\s*plan[^?.!]*[?.!]?/gi, "");
  }
  if (knownSitePhotos) {
    result = result
      .replace(/(?:Could|Can|May) you (?:please )?(?:send|share)(?: over)? (?:your |the )?(?:site )?photos?[^?.!]*[?.!]?/gi, "")
      .replace(/(?:send|share)(?: over)? (?:your |the )?(?:site )?photos?[^?.!]*[?.!]?/gi, "");
  }
  return result.replace(/\s{2,}/g, " ").replace(/\s+([,.?!])/g, "$1").trim();
}

function capQuestions(reply: string) {
  const parts = reply.match(/[^.!?]+[.!?]?/g) ?? [reply];
  let usedQuestion = false;
  const kept: string[] = [];
  for (const part of parts) {
    const isQuestion = part.includes("?");
    if (isQuestion && usedQuestion) continue;
    if (isQuestion) usedQuestion = true;
    if (part.trim()) kept.push(part.trim());
  }
  return kept.join(" ").replace(/\s+/g, " ").trim();
}

function countQuestions(reply: string) {
  return (reply.match(/\?/g) ?? []).length;
}

export function improveWhatsAppReplyQuality(input: {
  candidateReply: string;
  inboundMessageText: string;
  intent: string;
  lead: Lead;
  previousMessages: LeadMessage[];
}): WhatsAppReplyQualityGateResult {
  const inbound = normalize(input.inboundMessageText);
  const inboundMessages = input.previousMessages.filter(message => message.direction === "inbound");
  const evidence = inboundMessages.map(attachmentEvidence);
  const knownFloorPlan = evidence.some(item => item.plan);
  const knownSitePhotos = evidence.some(item => item.photo);
  const repeatedPriceCount = isPriceQuestion(inbound) ? repeatedQuestionCount(input.previousMessages, isPriceQuestion) : 0;

  if (detectsFrustration(inbound)) {
    const known = [
      knownFloorPlan ? "floor plan" : "",
      knownSitePhotos ? "site photos" : "",
      input.lead.propertyType ? `${input.lead.propertyType} property` : "",
      input.lead.scopeSummary || input.lead.intakeProfile?.scopeOfWork || ""
    ].filter(Boolean);
    const context = known.length ? ` We already have your ${known.join(", ")}.` : "";
    const replyText = `You're right to be frustrated. We repeated or missed information you had already provided.${context} I've stopped the intake questions and routed the full conversation to Marcus for review.`;
    return {
      replyText,
      rewritten: true,
      reason: "frustration_stop_and_handoff",
      handoffRequired: true,
      answeredDirectQuestion: true,
      askedNextBestQuestion: false,
      questionCount: 0,
      knownFloorPlan,
      knownSitePhotos
    };
  }

  const grounded = isPassiveIntakeOffer(input.inboundMessageText)
    ? { reply: input.lead.propertyType && input.lead.scopeSummary
      ? "Thanks for sharing the project details. Please send the floor plan and any relevant photos when convenient; they will help us review the scope."
      : "Hi, thanks for reaching out to LIMM Works. You can share the floor plan and site photos here when ready. What type of property and renovation works are you planning?", reason: "grounded_initial_project_review", handoffRequired: false }
    : !["call_request", "site_visit_request", "office_visit_request", "appointment_request", "identity_question"].includes(input.intent) && isPilingReview(input.inboundMessageText, inboundHistory(input.previousMessages))
      ? { reply: input.previousMessages.some(message => message.direction === "outbound" && /soil investigation|itemised piling quotation/i.test(message.body))
          ? "Thanks for following up. We should compare the piling quotations on the same scope, including mobilisation, testing and any exclusions. Marcus and the team need to review the itemised breakdown before advising on cost."
          : `Thanks for the details. We can review the quotation for the ${pilingSpecs(input.inboundMessageText + " " + inboundHistory(input.previousMessages))} you mentioned against the actual scope, including mobilisation, installation and testing. Could you share the itemised quotation, engineer's piling layout and soil investigation report if available?`, reason: "technical_piling_review", handoffRequired: true }
      : null;
  if (grounded) {
    return {
      replyText: grounded.reply, rewritten: true, reason: grounded.reason,
      handoffRequired: grounded.handoffRequired, answeredDirectQuestion: true,
      askedNextBestQuestion: countQuestions(grounded.reply) === 1,
      questionCount: countQuestions(grounded.reply), knownFloorPlan, knownSitePhotos
    };
  }

  const referralContext = getWhatsAppReferralContext(input.lead, input.previousMessages);
  const referralReply = referralContext && !hasPreviousWhatsAppReply(input.previousMessages)
    ? composeReferralAwareFirstTouchReply(referralContext, input.inboundMessageText)
    : "";
  if (referralContext && referralReply) {
    const replyText = capQuestions(referralReply);
    return {
      replyText,
      rewritten: replyText !== input.candidateReply.trim(),
      reason: "confirmed_meta_referral_first_touch",
      handoffRequired: false,
      answeredDirectQuestion: true,
      askedNextBestQuestion: countQuestions(replyText) === 1,
      questionCount: countQuestions(replyText),
      knownFloorPlan,
      knownSitePhotos,
      confirmedReferralContextUsed: true,
      referralServiceKey: referralContext.serviceKey,
      tradeKnowledgeUsed: false
    };
  }

  const direct = directAnswer({
    text: inbound,
    intent: input.intent,
    knownFloorPlan,
    knownSitePhotos,
    repeatedPriceCount
  });
  const tradeKnowledge = direct ? null : buildTradeKnowledgeReply({
    inboundMessageText: input.inboundMessageText,
    knownFloorPlan,
    knownSitePhotos
  });
  let replyText = direct?.reply || tradeKnowledge?.reply || input.candidateReply.trim();
  const initial = replyText;
  replyText = stripKnownFileRequests(replyText, knownFloorPlan, knownSitePhotos);
  replyText = capQuestions(replyText);

  if (!replyText) {
    replyText = "Thanks, noted. We have the details shared so far and will review the next practical step.";
  }

  const questionCount = countQuestions(replyText);
  return {
    replyText,
    rewritten: replyText !== input.candidateReply.trim(),
    reason: direct?.reason || (tradeKnowledge ? "trade_knowledge_answer" : (replyText !== initial ? "memory_or_question_budget_rewrite" : "pass")),
    handoffRequired: isSalesReadyIntent(input.intent) || (direct?.handoffRequired ?? tradeKnowledge?.handoffRequired ?? false),
    answeredDirectQuestion: Boolean(direct || tradeKnowledge) || !/[?]/.test(inbound),
    askedNextBestQuestion: questionCount === 1,
    questionCount,
    knownFloorPlan,
    knownSitePhotos,
    repeatedQuestionTopic: repeatedPriceCount >= 2 ? "price" : undefined,
    repeatedQuestionCount: repeatedPriceCount || undefined,
    confirmedReferralContextUsed: false,
    tradeKnowledgeUsed: Boolean(tradeKnowledge),
    tradeKnowledgeKey: tradeKnowledge?.knowledgeKey,
    tradeKnowledgeTrade: tradeKnowledge?.trade
  };
}

