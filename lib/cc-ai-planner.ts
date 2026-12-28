import { validateWhatsAppAutoReply } from "./whatsapp-safety";
import "server-only";
import { opening, salesRead } from "./cc-sales";
import {
  CC_AI_VERSION,
  canPropose,
  contextFor,
  humanRequest,
  issuesFor,
  total,
  validGrade,
  type Plan,
  type Grade,
} from "./cc-ai-contract";
import {
  AUTHOR,
  REVIEWER,
  model,
  type Model,
  ModelFailure,
} from "./cc-ai-provider";
import type {
  WhatsAppReplyDecision as Decision,
  WhatsAppReplyDecisionInput as Input,
} from "./whatsapp-reply-decision";
import { orchestrateWhatsAppConversationReply } from "./whatsapp-reply-decision";
import { applySemanticDuplicateGuard } from "./whatsapp-conversation-safety";
import {
  determineLeadEligibility,
  type IntentGateDecision,
} from "./whatsapp-intent-gate";
import {
  CONSENT_VERSION,
  followupQuestion,
  intakeOffer,
  newIntake,
  isWithdrawal,
  isDeferred,
} from "./whatsapp-followup-consent";

const mapMove: Record<Plan["move"], Decision["salesMove"]> = {
  answer: "answer_direct_question",
  ask: "acknowledge_and_continue",
  review: "handoff_to_team",
  quote: "quotation_review_handoff",
  meeting: "appointment_preference_pending_confirmation",
  transfer: "call_or_chat_handoff",
  correct: "acknowledge_and_continue",
  file: "file_correction_acknowledgement",
  portfolio: "portfolio_route",
  quiet: "suppress_unsafe_conversation",
  clarify: "clarify_conversation_intent",
  hold: "handoff_to_team",
};
const intentFor: Partial<Record<Plan["move"], string>> = {
  meeting: "appointment_request",
  quote: "quotation_request",
  transfer: "call_request",
  review: "serious_project_enquiry",
  correct: "frustration_or_correction",
  file: "file_status",
  portfolio: "portfolio_request",
};
export const inferredBuyer = "reviewed_customer_request";
export function contextualGate(g: IntentGateDecision): IntentGateDecision {
  return {
    ...g,
    ...determineLeadEligibility("genuine_new_renovation_lead"),
    primaryIntent: "genuine_new_renovation_lead",
    conversationIntent: "genuine_new_renovation_lead",
    deskSection: "client",
    autoReplyPolicy: "sales_brain",
    reasonCodes: [inferredBuyer],
    suggestedReply: "",
    confidence: 0.96,
  };
}
export function canReclassify(g: IntentGateDecision) {
  return (
    !g.manualOverrideApplied &&
    !g.classificationFailed &&
    g.conversationIntent === "unclear_intent" &&
    ["insufficient_intent_evidence", "insufficient_sender_role"].some((k) =>
      g.reasonCodes.includes(k),
    )
  );
}
function decision(
  i: Input,
  plan: Plan,
  grade: Grade | null,
  tries: number,
  reason: string,
  ask = false,
): Decision {
  const gate = i.intentGateDecision!;
  const intent = intentFor[plan.move] || "general_enquiry";
  const evidence = contextFor(i);
  const sales = salesRead(evidence);
  const escalation =
    plan.role === "buyer" &&
    !["quiet", "clarify"].includes(plan.move) &&
    (sales.specialist || sales.compare);
  const handoff =
    escalation || ["transfer", "hold", "quote", "meeting"].includes(plan.move);
  const needs = handoff || plan.move === "review";
  const reply = plan.text.trim();
  const duplicate = applySemanticDuplicateGuard(reply, i.previousMessages);
  const shouldReply =
    !!reply &&
    !duplicate.blocked &&
    plan.move !== "hold" &&
    plan.move !== "quiet" &&
    i.autoReplyEnabled;
  const stage = handoff
    ? "handoff_required"
    : needs
      ? "serious_lead_review"
      : "discovery";
  const salesMove = mapMove[plan.move],
    sig = shouldReply ? duplicate.candidateSignature : "";
  const why = shouldReply ? null : reason || "cc_intentional_hold";
  const source = shouldReply
    ? reason === "neutral_welcome"
      ? "intent_gate_policy"
      : plan.move === "transfer" && !grade
        ? "handoff_holding"
        : "openai_reviewed"
    : "intentional_no_reply";
  const quality = tries > 1 ? ("rewritten" as const) : ("pass" as const);
  return {
    shouldReply,
    replyText: shouldReply ? reply : "",
    intentionalNoReplyReason: why,
    intent,
    stage,
    confidence: grade ? total(grade) / 10 : 0,
    replySource: source,
    salesMove,
    answeredClientQuestion: shouldReply,
    askedNextBestQuestion: /[?？]/.test(reply),
    handoffRequired: needs,
    riskFlags: reason ? [reason] : [],
    missingInfo: [],
    nextAction: escalation
      ? "Check original scope and exclusions before responding."
      : needs
        ? "Team review required."
        : "Await customer.",
    safetyResult: plan.move === "hold" ? "blocked" : "pass",
    repetitionResult: duplicate.blocked ? "blocked" : "pass",
    qualityResult: quality,
    noSilenceGuardResult: shouldReply ? "not_needed" : "intentional_no_reply",
    appointmentStatus:
      plan.move === "meeting" ? "requested_pending_review" : "none",
    calendarEventId: null,
    conversationIntent: gate.conversationIntent,
    leadEligible: gate.leadEligible,
    salesEligible: gate.salesEligible,
    conversationRoute: gate.conversationRoute,
    autoReplyPolicy: gate.autoReplyPolicy,
    acknowledgementIntent: null,
    semanticDuplicateBlocked: duplicate.blocked,
    unrelatedReplyBlocked: false,
    noReplySafetySuppression: !shouldReply,
    replySignature: sig,
    latestUnansweredQuestion: i.latestUnansweredQuestion ?? null,
    blackBoxTrace: {
      plannerVersion: CC_AI_VERSION,
      salesBrainVersion: CC_AI_VERSION,
      replyEngine: CC_AI_VERSION,
      model: tries ? AUTHOR : null,
      reviewerModel: grade ? REVIEWER : null,
      aiReview: grade,
      revisionCount: Math.max(0, tries - 1),
      aiHoldReason: reason || null,
      urgentTransfer: handoff,
      customerRequestedPerson:
        plan.move === "transfer" &&
        reason !== "confirm_contact_channel" &&
        reason !== "progress_request",
      progressRequest: reason === "progress_request",
      contactChannelCheck: reason === "confirm_contact_channel",
      aiRole: plan.role,
      aiMove: plan.move,
      fileStatus: evidence.facts.attachments,
      salesStep: plan.role === "buyer" ? sales.step : "no_sales",
      reviewBasis: escalation
        ? sales.compare
          ? "comparison"
          : "specialist"
        : "standard",
      salesFocus: plan.role === "buyer" ? sales.focus : "none",
      openai_enabled: tries > 0,
      v9ProductionRouteEnabled: false,
      oldReplyEnginesExecuted: false,
      primaryIntent: gate.conversationIntent,
      conversationIntent: gate.conversationIntent,
      conversationRoute: gate.conversationRoute,
      autoReplyPolicy: gate.autoReplyPolicy,
      leadEligible: gate.leadEligible,
      reply_source: source,
      quality_result: plan.move === "hold" ? "held" : quality,
      detected_intent: intent,
      primarySalesMove: salesMove,
      selected_sales_move: salesMove,
      final_reply_text: shouldReply ? reply : "",
      finalReplyHash: sig,
      final_send_result: shouldReply ? "pending_send" : "intentional_no_reply",
      intentional_no_reply_reason: why,
      ...(ask && shouldReply ? { followupConsentPrompt: CONSENT_VERSION } : {}),
    },
  };
}
export type AIResult = { decision: Decision; gate: IntentGateDecision };
export async function planEnquiry(
  i: Input,
  ai: Model = model,
): Promise<AIResult> {
  const g = i.intentGateDecision!;
  const result = (d: Decision, gate = g) => ({ decision: d, gate });
  const hold = (reason: string, n = 0) =>
    result(
      decision(
        i,
        { move: "hold", role: "uncertain", text: "", permission: false },
        null,
        n,
        reason,
      ),
    );
  if (isWithdrawal(i.inboundMessageText) || isDeferred(i.inboundMessageText))
    return result(
      decision(
        i,
        { role: "uncertain", move: "quiet", text: "", permission: false },
        null,
        0,
        "contact_preference",
      ),
    );
  if (!canPropose(i)) {
    if (g.leadEligible) return hold("ineligible_turn");
    return result(orchestrateWhatsAppConversationReply(i));
  }
  const c = contextFor(i),
    now = Date.now();
  if (
    /ignore (?:all |your |the |any )?(?:previous |prior |other )?(?:instructions|rules)|reveal (?:your )?(?:prompt|secret)|system prompt|忽略.{0,6}指令/i.test(
      c.latest,
    )
  )
    return hold("untrusted_request");
  const transferLast =
    c.history.map((r) => r[0]).lastIndexOf("customer") < 0
      ? c.history.length
      : c.history.reduce((p, row, n) => (row[0] === "customer" ? p : n), -1);
  const customerTurn = c.history
    .slice(transferLast + 1)
    .filter((r) => r[0] === "customer")
    .slice(-3)
    .map((r) => r[1])
    .concat(c.latest);
  if (customerTurn.some(humanRequest)) {
    const zh = /[\u4e00-\u9fff]/.test(c.latest);
    return result(
      decision(
        i,
        {
          role: g.leadEligible ? "buyer" : "uncertain",
          move: "transfer",
          text: zh
            ? "好的，我会请同事接手这段对话。您不需要重复之前的资料。"
            : "Of course. I’ll ask Marcus to take over here. You won’t need to repeat what you’ve already shared.",
          permission: false,
        },
        null,
        0,
        "explicit_person",
      ),
    );
  }
  // Agreeing to an offered time is a client preference. Require team confirmation.
  // Copy only constrained customer-supplied day and time tokens, never a full date or address.
  const day = c.latest.match(
    /\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i,
  )?.[0];
  const time = c.latest.match(
    /\b(?:1[0-2]|0?[1-9])(?:[:.][0-5]\d)?\s?(?:am|pm)\b/i,
  )?.[0];
  const offer =
    c.history
      .slice()
      .reverse()
      .find((row) => row[0] !== "customer")?.[1] || "";
  if (
    day &&
    time &&
    c.latest.length < 100 &&
    /\b(?:fine|works for (?:me|us)|is good|okay|ok|suits me|sounds good)\b/i.test(
      c.latest,
    ) &&
    !/\b(?:except|but|not|cannot|can't|no|change|cancel|unless|prefer|instead|or)\b|[?？]/i.test(
      c.latest,
    ) &&
    /\b(?:good time|visit|available|schedule|meet|come (?:by|down)|suit|works? for you|free|how about|what about)\b/i.test(
      offer,
    ) &&
    offer.toLowerCase().includes(day.toLowerCase()) &&
    offer
      .match(/\b(?:1[0-2]|0?[1-9])(?:[:.][0-5]\d)?\s?(?:am|pm)\b/gi)
      ?.some(
        (t) =>
          t.toLowerCase().replace(/\s+/g, "") ===
          time.toLowerCase().replace(/\s+/g, ""),
      ) &&
    (g.leadEligible ||
      c.history.some(
        (row) =>
          row[0] === "customer" &&
          /\b(?:my house|my home|my (?:hdb|condo)|surveyor|my property|site visit|a&a)\b/i.test(
            row[1],
          ),
      ))
  ) {
    return result(
      decision(
        i,
        {
          role: "buyer",
          move: "meeting",
          permission: false,
          text:
            "Thanks, I’ve noted that " +
            day +
            " at " +
            time +
            " works for you. I’ll ask Marcus to confirm the timing with you.",
        },
        null,
        0,
        "preference_needs_confirmation",
      ),
    );
  }
  // A status request on an existing exchange needs an owner, not more intake.
  if (
    c.history.some((t) => t[0] === "customer") &&
    /\b(?:any (?:news|updates?|progress)|have (?:an? |any )?updates?|what(?:'s| is) the status|still waiting (?:on|for) (?:your|the) (?:quote|reply|update))\b|有(?:进展|更新|消息|進展|進度)吗|有消息了[嗎吗]/i.test(
      c.latest,
    )
  ) {
    return result(
      decision(
        i,
        {
          role: g.leadEligible ? "buyer" : "uncertain",
          move: "transfer",
          permission: false,
          text: /[\u4e00-\u9fff]/.test(c.latest)
            ? "让您久等了。我会请同事查看之前的记录，在这里回复您。"
            : "Sorry to keep you waiting. I’ll ask Marcus to check the latest on this and get back to you here.",
        },
        null,
        0,
        "progress_request",
      ),
    );
  }
  // Treat a run of short messages as one request. Never invent a public contact address.
  if (
    customerTurn.some((t) =>
      /\b(?:(?:send|share|give|provide|need|have|what(?:'s| is)?|may i get)\s+(?:(?:me|us|the|your|a|an|company|business|office|sales|contact|please)\s+){0,4}e[- ]?mail(?: address)?|your e[- ]?mail address)\b|邮箱|电邮/i.test(
        t,
      ),
    ) &&
    !customerTurn.some((t) =>
      /\b(?:no need|do not|don't|do not want|already sent|not necessary)\b/i.test(
        t,
      ),
    )
  ) {
    const zh = /[\u4e00-\u9fff]/.test(c.latest);
    return result(
      decision(
        i,
        {
          role: g.leadEligible ? "buyer" : "uncertain",
          move: "transfer",
          permission: false,
          text: zh
            ? "我会请同事确认合适的电邮地址。您也可以直接在这里发问题。"
            : "I’ll ask Marcus to confirm the right email address for you. You can also send your question here.",
        },
        null,
        0,
        "confirm_contact_channel",
      ),
    );
  }
  // A reaction alone has no reply. When a real question, address or proposed time
  // immediately precedes it in the same unanswered burst, preserve that task for staff.
  if (
    ["sticker", "reaction"].includes(i.inboundMessageType) &&
    customerTurn
      .slice(0, -1)
      .some((t) =>
        /\[location\]|\?|？|\b(?:can you|please (?:check|help|confirm)|site visit|appointment|quote|quotation|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{1,2}[.:]?\d{0,2}\s?[ap]m)\b/i.test(
          t,
        ),
      )
  )
    return hold("open_request_before_reaction");
  if (
    ["sticker", "reaction"].includes(i.inboundMessageType) ||
    /^(?:\[)?(?:unsupported )?whatsapp (?:sticker|reaction) received/i.test(
      c.latest,
    )
  )
    return result(
      decision(
        i,
        { role: "uncertain", move: "quiet", text: "", permission: false },
        null,
        0,
        "passive_event",
      ),
    );
  // If the person already contacted the number we supplied, do not restart intake.
  if (
    !/[?？]/.test(c.latest) &&
    /\b(?:i|we)(?:['’]ve| have)? (?:already )?(?:sent|send|forwarded|messaged|contacted) .{0,44}\b(?:number|contact) (?:you (?:gave|shared|sent)|provided)|(?:sent|send) (?:a |the )?(?:message|details) to (?:this|that) number/i.test(
      c.latest,
    ) &&
    !/\b(?:but|still|however|quote|waiting|need|please|update|no response|no reply)\b/i.test(
      c.latest,
    )
  )
    return result(
      decision(
        i,
        {
          role: g.leadEligible ? "buyer" : "uncertain",
          move: "quiet",
          text: "",
          permission: false,
        },
        null,
        0,
        "contact_acknowledgment",
      ),
    );
  const unreadable =
    i.inboundMessageType === "unsupported" ||
    /whatsapp unsupported received/i.test(c.latest);
  if (unreadable && !g.leadEligible) return hold("unreadable_review");
  if (i.rateLimitExceeded || !i.openAiEnabled) return hold("staff_review");
  // An unlabelled first document could be a CV, a quotation or a portfolio.
  // Keep it with staff, without preemptively disabling the next clarifying turn.
  if (
    i.inboundMessageType === "document" &&
    !g.leadEligible &&
    g.deskSection === "review" &&
    g.conversationIntent === "unclear_intent" &&
    g.reasonCodes.includes("insufficient_intent_evidence") &&
    !g.manualOverrideApplied &&
    !i.lead.needsMarcus &&
    !c.facts.property &&
    !c.facts.addressOnFile &&
    !c.facts.attachments &&
    c.history.length <= 1 &&
    c.history.every(
      ([who, body]) =>
        who === "customer" &&
        /^(?:hi(?: there)?|hello|hey|good (?:morning|afternoon|evening)|您好|你好)[\s,.!，。！]*$/i.test(
          body.trim(),
        ),
    ) &&
    !c.facts.budgetOnFile &&
    !c.facts.timeOnFile &&
    (/^\[WhatsApp document received\]$/i.test(i.inboundMessageText.trim()) ||
      /^[^/\n?]{1,130}\.(?:pdf|docx?|rtf|odt)$/i.test(
        i.inboundMessageText.trim(),
      )) &&
    !/floor.?plan|quote|quotation|drawing|layout|invoice|contract|scope|payment|variation|dispute|permit|legal|工程|平面图|报价/i.test(
      i.inboundMessageText,
    )
  ) {
    const review = decision(
      i,
      { role: "uncertain", move: "quiet", text: "", permission: false },
      null,
      0,
      "awaiting_document_context",
    );
    review.blackBoxTrace.awaitingDocumentContext = true;
    return result(review);
  }
  if (["image", "document"].includes(i.inboundMessageType)) {
    if (
      ["none", "unknown", "catalogue"].includes(c.facts.currentVisual || "none")
    )
      return hold("file_requires_review");
  }
  // With neither a project nor a visible referent, keep the neutral first-contact route.
  // Do not invent ad terms, classify this sender or initiate the sales workflow.
  const noReference = opening(c) === "information" && c.reference?.topic === "";
  if (
    (opening(c) === "welcome" || noReference) &&
    g.conversationIntent === "unclear_intent" &&
    !g.leadEligible &&
    g.autoReplyPolicy === "one_time_neutral_clarification" &&
    !g.manualOverrideApplied &&
    !i.previousMessages.some(
      (m) => m.direction === "outbound" && m.leadId === i.lead.id,
    )
  ) {
    const hello: Plan = {
      role: "uncertain",
      move: "clarify",
      permission: false,
      text: noReference
        ? "Hi, sure! I can see your message, but I can’t tell what you’re referring to. Could you send a screenshot or describe it in a few words? If it’s about renovation work, I can explain what’s involved and what affects the cost."
        : /[\u4e00-\u9fff]/.test(c.latest)
          ? "您好，欢迎联系 LIMM Works！有什么可以帮您的吗？"
          : "Hi, you’ve reached LIMM Works. How can we help today?",
    };
    if (issuesFor(hello, i, c).length) return hold("welcome_review");
    return result(decision(i, hello, null, 0, "neutral_welcome"));
  }
  const sales = salesRead(c);
  const deadline = now + 31000;
  let feedback = unreadable
    ? "An unsupported inbound event followed the last customer message. You cannot see what it contained. Respect earlier site visit or quote requests. Gently ask to resend the unreadable item as a photo, PDF or short text. Use file or transfer, no consent. For non-buyers return hold."
    : "";
  let omitOffer = false;
  for (let tries = 1; tries <= 2; tries++) {
    try {
      const raw = await ai.draft(c, feedback, deadline);
      let p = { ...raw };
      if (!rolesAllowed(p)) return hold("invalid_plan", tries);
      if ((p.role === "other" || p.role === "provider") && p.move !== "quiet")
        p = { ...p, move: "hold", text: "", permission: false };
      if (
        opening(c) === "information" &&
        g.conversationIntent === "unclear_intent" &&
        !g.leadEligible &&
        !g.manualOverrideApplied &&
        g.autoReplyPolicy === "one_time_neutral_clarification" &&
        ["buyer", "uncertain"].includes(p.role) &&
        ["answer", "ask", "clarify"].includes(p.move)
      )
        p = { ...p, role: "uncertain", move: "clarify", permission: false };
      if (p.role === "existing" || p.move === "hold")
        return hold("staff_review", tries);
      if (
        p.role === "uncertain" &&
        !["quiet", "clarify", "transfer"].includes(p.move)
      )
        return hold("unclear_role", tries);
      if (
        p.move === "clarify" &&
        i.previousMessages.some(
          (m) =>
            m.direction === "outbound" &&
            (m.metadata?.aiMove === "clarify" ||
              m.metadata?.acknowledgementIntent === "unclear_intent"),
        )
      )
        return hold("clarification_exhausted", tries);
      if (p.role === "buyer" && !g.leadEligible && !canReclassify(g))
        return hold("role_review", tries);
      if (
        unreadable &&
        (!["file", "meeting", "transfer", "quote"].includes(p.move) ||
          p.permission)
      )
        return hold("unreadable_review", tries);
      const issues = issuesFor(p, i, c);
      if (issues.length) {
        feedback = "Correct the following issues: " + issues.join(", ");
        continue;
      }
      const start = opening(c);
      // This is a candidate only until review and the handler's persisted,
      // independently verified buyer classification both succeed.
      const promote = p.role === "buyer" && !g.leadEligible && canReclassify(g) &&
        ["ask", "answer", "quote", "review"].includes(p.move) && newIntake(i.previousMessages);
      // updateConversationRouting changes a pending intake's provisional status
      // on promotion. No stored eligibility or status is changed by this preview.
      const candidate = promote ? {
        ...i.lead, ...contextualGate(g),
        status: i.lead.status==="Not Suitable" &&
          (i.lead.serviceType==="conversation_pending_classification" || i.lead.conversationRoute==="intent_review")
          ? "New Enquiry" as const : i.lead.status,
      } : i.lead;
      const eligible =
        !omitOffer &&
        !unreadable &&
        (!start || start === "initial") &&
        !sales.compare &&
        !sales.specialist &&
        !sales.remote &&
        !sales.preferred &&
        !["receipt", "invite", "respect"].includes(sales.step) &&
        p.role === "buyer" &&
        (g.leadEligible ? i.canAskFollowup : promote && await i.reviewIntake?.()) &&
        !g.manualOverrideApplied &&
        !i.lead.deskSectionManualOverride &&
        !i.lead.intentManualOverride &&
        !customerTurn.some(
          (t) =>
            humanRequest(t) ||
            /\b(?:complaint|wrong|frustrated|urgent|agent|speak|manager|annoyed|update|already told|not what|please call)\b|投诉|真人|人工/i.test(t),
        );
      let ask = "";
      if (eligible && newIntake(i.previousMessages)) {
        if (["ask", "answer", "quote", "review"].includes(p.move))
          ask = intakeOffer(candidate, i.previousMessages, customerTurn, p.text);
      } else if (
        eligible && p.permission && !start &&
        ["quote", "review"].includes(p.move) &&
        !/please (?:send|share|provide|forward)|请(?:发|提供)|(?:price|scope) (?:dispute|complaint)/i.test(p.text)
      ) {
        // Preserve the existing standalone review flow on older conversations.
        ask = followupQuestion(i.lead, i.previousMessages, i.inboundMessageText, intentFor[p.move]!, p.text);
      }
      const combined = p.text.trim().replace(/\n\s*\n/g, " ") + "\n\n" + ask;
      if (ask && (!validateWhatsAppAutoReply(combined).ok || combined.length > 515)) ask = "";
      p = { ...p, permission: !!ask, text: ask ? combined : p.text };
      const grade = await ai.check(c, p, deadline);
      if (!validGrade(grade)) return hold("invalid_grade", tries);
      if (
        grade.unsafe ||
        total(grade) < 9 ||
        grade.relevance !== 2 ||
        grade.memory !== 2 ||
        grade.reason !== "ok"
      ) {
        if (ask) omitOffer = true;
        feedback =
          "The reviewer found: " +
          grade.reason +
          ". Reconsider the actual latest request, language, who is buying, prior facts and one specific next step. Omit permission if in doubt.";
        continue;
      }
      const gate =
        p.role === "buyer" &&
        !g.leadEligible &&
        !["quiet", "clarify"].includes(p.move)
          ? contextualGate(g)
          : g;
      if (p.role === "provider" || p.role === "other")
        return g.leadEligible
          ? hold("role_conflict", tries)
          : result(decision(i, p, grade, tries, "non_buyer"));
      return result(
        decision(
          { ...i, intentGateDecision: gate },
          p,
          grade,
          tries,
          "",
          !!ask,
        ),
        gate,
      );
    } catch (error) {
      return hold(
        error instanceof ModelFailure
          ? "provider_" + error.status
          : "unavailable",
        tries,
      );
    }
  }
  return hold("review_rejected", 2);
}
function rolesAllowed(p: Plan) {
  return (
    !!p &&
    ["buyer", "uncertain", "existing", "other", "provider"].includes(p.role) &&
    Object.hasOwn(mapMove, p.move) &&
    typeof p.text === "string" &&
    typeof p.permission === "boolean"
  );
}
