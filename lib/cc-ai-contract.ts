import type { WhatsAppReplyDecisionInput as Input } from "./whatsapp-reply-decision";
import { validateWhatsAppAutoReply } from "./whatsapp-safety";
import { applySemanticDuplicateGuard } from "./whatsapp-conversation-safety";
import { isWithdrawal } from "./whatsapp-followup-consent";

import { salesChecks } from "./cc-sales";
import { getWhatsAppReferralContext } from "./whatsapp-referral-context";
export const CC_AI_VERSION = "enquiry-v20.0";
export const moves = [
  "answer",
  "ask",
  "review",
  "quote",
  "meeting",
  "transfer",
  "correct",
  "file",
  "portfolio",
  "quiet",
  "clarify",
  "hold",
] as const;
export const roles = [
  "buyer",
  "uncertain",
  "provider",
  "existing",
  "other",
] as const;
export type Plan = {
  role: (typeof roles)[number];
  move: (typeof moves)[number];
  text: string;
  permission: boolean;
};
export type Grade = {
  relevance: number;
  memory: number;
  restraint: number;
  next: number;
  tone: number;
  unsafe: boolean;
  reason: string;
};
export const axes = [
  "relevance",
  "memory",
  "restraint",
  "next",
  "tone",
] as const;
export function total(g: Grade) {
  return axes.reduce((n, k) => n + g[k], 0);
}
export function validGrade(g: Grade) {
  return (
    !!g &&
    axes.every((k) => [0, 1, 2].includes(g[k])) &&
    typeof g.unsafe === "boolean" &&
    typeof g.reason === "string"
  );
}
export function humanRequest(body: string) {
  const s = body
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[\s,.-]+/g, " ");
  return /\b(?:real (?:people|agent|person|staff|human|salesperson)|human (?:agent|support|please|operator|reply)|(?:your |a )?sales ?(?:person|rep|agent) (?:please|call|contact|whatsapp)|(?:someone|somebody|your team|marcus|a person|staff) (?:please )?(?:call|contact|whatsapp|take over|speak|reply)|(?:talk|speak|chat|connect|transfer|put me through)(?: me)? (?:with|to) (?:your |an? |the )?(?:human|agent|person|staff|manager|boss|marcus|sales|team|someone|somebody|operator)|stop (?:the |your )?(?:bot|ai)|(?:dont want|no|not|instead of|rather than) (?:a |the )?(?:bot|ai|chatbot)|call me|give me a call|get (?:your )?(?:sales )?team to (?:contact|call))\b|人工|真人|转接|找个人|找老板|不要(?:机器人|ai)|人可以跟我|给我打电话|打给我|聯絡我|請人回覆/i.test(
    s,
  );
}

// No identity fields, raw provider payloads, filenames, links or internal notes in prompts.
export function mask(text: string) {
  return String(text || "")
    .normalize("NFKC")
    .replace(
      /(?:^|\s)[^\s/]+\.(?:pdf|xlsx?|docx?|jpe?g|png|webp|heic)\b/gi,
      " [file]",
    )
    .replace(/\b(?:ref|reference)\s*:\s*\S+|\b(?:LWC-|wamid\.)\S+/gi, "")
    .replace(/https?:\/\/\S+|www\.\S+|[\w.+-]+@[\w.-]+\.\w+/gi, "[link]")
    .replace(
      /\b[STFGM]\d{7}[A-Z]\b|(?:\+?65[-. ]?)?[689]\d{3}[-. ]?\d{4}\b|\b\d{6,}\b|#\s*\d+[- ]\d+|\+[\d() -]{8,20}/gi,
      "[contact]",
    )
    .replace(
      /\b(?:blk|block|address(?: is)?)\s*:?\s*[a-z0-9][^.,\n?!]{0,46}|\b\d{1,4}[a-z]?\s+(?:[a-z]+\s+){1,4}(?:close|road|rd|street|drive|ave|avenue|rise|crescent|lane|park|terrace|st|way|walk|place)\b/gi,
      "[location]",
    )
    .replace(
      /\b(?:[Mm]y name is|[Tt]his is|[Ii]'m|[Ii] am|[Rr]egards,?|[Hh]i,? (?:[Mm]r|[Mm]s|[Mm]rs))\s+[A-Z][a-z]+(?: [A-Z][a-z]+){0,5}\b/g,
      "[person]",
    )
    .replace(/[\u0000-\u0008\u200b-\u200f]/g, "")
    .trim()
    .slice(0, 1400);
}
export function contextFor(i: Input) {
  const chronological = i.previousMessages
    .filter(
      (m) =>
        m.leadId === i.lead.id &&
        m.channel === "whatsapp" &&
        (m.direction === "inbound" ||
          (m.direction === "outbound" &&
            ["sent", "accepted", "read", "delivered"].includes(
              m.whatsappStatus || "",
            ))),
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const prior = chronological.filter(
    (m) => !i.providerMessageId || m.providerMessageId !== i.providerMessageId,
  );
  const incoming = chronological.filter((m) => m.direction === "inbound");
  // A filename, free-form caption or incoming webhook label is never a visual receipt.
  const media = incoming.filter((m) =>
    ["image", "document"].includes(String(m.metadata?.messageType)),
  );
  const files = (i.visualEvidence || []).filter(
    (f) =>
      f.state === "inspected" &&
      !!f.providerId &&
      media.some((m) => m.providerMessageId === f.providerId),
  );
  const current = files.find((f) => f.providerId === i.providerMessageId);
  const considered = ["image", "document"].includes(i.inboundMessageType)
    ? current
      ? [current]
      : []
    : files;
  const observed = considered.length;
  const project = String(i.lead.propertyType || "").trim();
  const facts = {
    property:
      /^(landed|hdb|condo|commercial|terrace|bungalow|bto|apartment|semi[- ]?d)$/i.test(
        project,
      )
        ? project
        : "",
    addressOnFile: !!(i.lead.projectAddress || i.lead.postalCode),
    budgetOnFile: !!i.lead.intakeProfile?.budgetExpectation,
    timeOnFile: !!i.lead.intakeProfile?.timeline,
    attachments: observed,
    previews: considered.slice(0, 3).map((f) => ({
      type: f.kind,
      ...(f.feature ? { visible: f.feature } : {}),
    })),
    plan: considered.some((f) => f.kind === "floor_plan"),
    sitePhoto: considered.some((f) => f.kind === "site_photo"),
    ...(current ? { currentVisual: current.kind } : {}),
  };
  // Repeated placeholders carry no distinct visual facts. Keep the original caption
  // and the human question that led to the burst within the context budget.
  const transcript = prior.filter(
    (m, n) =>
      !(
        n > 0 &&
        m.direction === "inbound" &&
        prior[n - 1].direction === "inbound" &&
        m.body === prior[n - 1].body &&
        !m.metadata?.caption &&
        /^\[(?:unsupported )?whatsapp (?:image|document|unsupported) received\]$/i.test(
          m.body.trim(),
        )
      ),
  );
  const tail = transcript.slice(-20);
  const earlier = transcript
    .slice(0, -20)
    .filter(
      (m) =>
        m.direction === "inbound" &&
        (m.body.length > 28 ||
          /no visits?|remote|only|already|only text|don.t|instead|不用|不要|钥匙|不拆/i.test(
            m.body,
          )),
    )
    .slice(-8);
  const history = [...earlier, ...tail].map((m) => [
    m.direction === "inbound"
      ? "customer"
      : m.metadata?.manualReply
        ? "staff"
        : "assistant",
    mask(m.body).slice(0, 600),
  ]);
  const latest = mask(i.inboundMessageText);
  if (!facts.property) {
    const evidence = history
      .filter((x) => x[0] === "customer")
      .map((x) => x[1])
      .concat(latest);
    for (const msg of evidence) {
      if (/\b(?:what if|suppose|for example|instead of)\b/i.test(msg)) continue;
      if (
        /\b(?:applying for|job application|internship|resume attached|my (?:cv|resume)|(?:our|my) portfolio of|portfolio showcasing|seeking employment|job vacancy|suppl(?:y|ying) to contractors)\b|求职|简历|应聘/i.test(
          msg,
        )
      )
        continue;
      const location = msg.replace(
        /\b(?:hdb|condo|landed|terrace|bungalow|bto)\s+(?:union|magazine|publication|directory|newsletter|association|advert(?:isement|ising)?|outreach|media|board|agency|authority|website|programme|campaign|promotion)\b/gi,
        "",
      );
      const types = location.match(
        /\b(?:landed|hdb|condo|terrace|bungalow|bto|(?:walk[ -]?up )?apartment|semi[- ]?d)\b/gi,
      );
      if (types?.length === 1) facts.property = types[0];
    }
  }
  // Ad context is separate from the customer's own scope. Only a classification from
  // the current first turn may leave this process. No ad copy, source URL or click ID.
  let reference: { topic: string; source: string } | undefined;
  if (
    !history.length &&
    i.inboundMessageType === "text" &&
    !media.length &&
    /^(?:(?:hi|hey|hello)[,!. ]+)?(?:(?:can|may|could) i (?:get|have|know)|can you (?:send|share))(?: more)? (?:info|information|details)(?: (?:on|about) (?:this|that|it))?\s*[!.?]*$/i.test(
      latest,
    )
  ) {
    const m = incoming.find(
      (m) =>
        !!i.providerMessageId && m.providerMessageId === i.providerMessageId,
    );
    const ad = getWhatsAppReferralContext(i.lead, m ? [m] : []);
    const lag =
      Date.parse(m?.createdAt || "") - Date.parse(ad?.capturedAt || "");
    if (
      ad?.confirmed &&
      (ad.sourceId || ad.ctwaClid) &&
      lag >= 0 &&
      lag <= 90000 &&
      ad.serviceInference === "inferred_from_confirmed_ad_copy"
    )
      reference = {
        topic: ad.serviceLabel,
        source:
          "Topic inferred from a contemporaneous ad referral. Customer scope unknown.",
      };
    else if (/\b(?:this|that|it)\s*[?.!]*$/i.test(latest))
      reference = {
        topic: "",
        source:
          "No referenced item, post, quoted message, link or specific service is available in the first incoming text or verified referral context.",
      };
  }
  return {
    facts,
    history,
    latest,
    kind: i.inboundMessageType,
    ...(reference ? { reference } : {}),
  };
}
export type Context = ReturnType<typeof contextFor>;
export function issuesFor(p: Plan, i: Input, c: Context) {
  const text = p.text.trim(),
    latest = c.latest;
  const issues: string[] = salesChecks(p, c);
  const client = c.history
    .filter((t) => t[0] === "customer")
    .map((t) => t[1])
    .concat(latest)
    .join(" ");
  if (
    p.move === "meeting" &&
    (/\b(?:locked in|confirmed|all set|scheduled|booked|see you|we.ll (?:be|arrive|visit|come)|works for us)\b|已经安排|已确认/i.test(
      text,
    ) ||
      !/(?:ask|check|let|pending|subject to|need|team|marcus|once).{0,65}(?:confirm|availab|check|schedule|review)|待确认|再确认|核实|确认时间|请.{0,12}确认/i.test(
        text,
      ))
  )
    issues.push("state_preference_and_require_team_confirmation");
  if (humanRequest(latest) && p.move !== "transfer") issues.push("human");
  if (
    p.move === "clarify" &&
    !i.intentGateDecision?.leadEligible &&
    /\b(?:your (?:renovation|project|budget|flat|condo|property)|how many rooms|property type|site visit|send.*(?:plan|photo)|book a slot)\b/i.test(
      text,
    )
  )
    issues.push("do_not_assume_buyer");
  if (p.move === "quiet" || p.move === "hold") {
    if (text || p.permission) issues.push("silent");
    if (p.move === "quiet" && p.role === "buyer" && /[?？]/.test(latest))
      issues.push("ignored");
    return issues;
  }
  if (
    !text ||
    !validateWhatsAppAutoReply(text).ok ||
    text.length > 515 ||
    text.split(/\n\s*\n/).length > 2 ||
    /https?:\/\/(?!www\.instagram\.com\/limmworks\/(?:\s|$))|www\.(?!instagram\.com\/limmworks)|[\w-]+\.(?:com|net|sg|io|ai|org|me)\b(?!\/limmworks\/)|@|\b(?:unknown|pending review|not provided|prompt|password|apikey)\b|\[[^\]]*\]|\{|\d{6}|[€£$¥]|(?:\d+|一|二|三|四|五|六|七|八|九|几)[万千百]元|(?:新币|新元|块钱)|(?:\d+|hundred|thousand|million) (?:sgd|dollars?|per sqft)|\b(?:appointment|meeting|slot|site visit) (?:is )?confirmed|see you (?:on|at)|(?:we|you) (?:will|can) (?:finish|complete|start) (?:on|by|in)|(?:保证|已经预约|确认预约|无需审批|可以直接拆)|free consultation/i.test(
      text,
    )
  )
    issues.push("unsafe_format");
  if (
    /(?:hdb|landed|terrace|condo|bungalow)/i.test(c.facts.property) &&
    /(?:what|which|share|know|tell|confirm).{0,24}(?:property type|type of property|flat, condo|hdb, condo)/i.test(
      text,
    )
  )
    issues.push("known_property");
  if (
    /(?:can|could|would|able to|need|provide|send|prepare|give|get|want|request).{0,28}\bquot(?:e|ation)\b|能报价|给我报价/i.test(
      latest,
    ) &&
    p.role === "buyer" &&
    !["quote", "meeting", "transfer"].includes(p.move)
  )
    issues.push("explicit_quote_use_quote_move");
  if (
    /(?:floor ?plan|files?|photos?).*(?:received|went through|come through)|(?:see|received?|got).{0,24}floor ?plan/i.test(
      latest,
    ) &&
    /property type|renovation scope/i.test(text)
  )
    issues.push("file_status_only");
  if (
    p.role === "buyer" &&
    /\b(?:can you|do you|could you|does your|would you)\b/i.test(latest) &&
    /^(?:thanks|thank you|please |could you|can you|may i)/i.test(text) &&
    p.move === "ask"
  )
    issues.push("answer_question_first");
  if ((text.match(/[?？]/g) || []).length > 1)
    issues.push("multiple_questions");
  if (
    p.move === "transfer" &&
    (/[?？]|please (?:send|provide|share)|could you|can you|请提供|请发/i.test(
      text,
    ) ||
      p.permission)
  )
    issues.push("transfer_intake");
  if (
    /\b(?:landed|semi[- ]?d|bungalow|terrace)\b/i.test(
      latest + " " + c.facts.property,
    ) &&
    /\bhdb\b|\d[ -]?room flat|\bcondo\b/i.test(text)
  )
    issues.push("property_conflict");
  if (
    /\b(?:wall (?:(?:and|&) floor )?tiles?|tiling|retile|re-?tiling|build.{0,25}walls?|wallpaper)\b|墙砖/i.test(
      latest,
    ) &&
    /(?:wall (?:hack|removal)|hack(?:ing)? (?:the |a )?wall|structural wall|which wall|拆墙)/i.test(
      text,
    ) &&
    !/(?:do not|don.t|no |not |without |不用|不拆)/i.test(text)
  )
    issues.push("wrong_work");
  if (
    /(?:no|not|without|don.t|isn.t).{0,24}a\s*&\s*a/i.test(latest) &&
    /\ba\s*&\s*a\b/i.test(text) &&
    !/(no |without |not |excluding |exclude )/i.test(text)
  )
    issues.push("excluded_work");
  if (
    /\b(?:received|got|have|see) (?:the |your )?(?:floor ?plan|layout|drawing)|收到.{0,5}平面图/i.test(
      text,
    ) &&
    !c.facts.plan &&
    !/haven.t|can.t|don.t|not |没|无法/.test(text)
  )
    issues.push("unverified_plan");
  if (
    !c.facts.attachments &&
    /(?:received|can see|have got|we have|we.ve got) (?:the |your )?(?:files?|photos?|pictures?|images?|attachments?|documents?)|收到.{0,4}(?:照片|附件)/i.test(
      text,
    ) &&
    !/(?:not |don.t |haven.t|can.t|no |没)/i.test(text)
  )
    issues.push("unverified_attachment");
  if (
    !c.facts.sitePhoto &&
    /\b(?:received|got|have|see) (?:the |your )?site photos?|收到.{0,6}现场照片/i.test(
      text,
    ) &&
    !/haven.t|can.t|don.t|not |没|无法/.test(text)
  )
    issues.push("unverified_photo");
  if (
    !c.facts.plan &&
    /\b(?:floor ?plan|layout|drawing).{0,20}(?:received|is here|came through|looks clear)|thanks? (?:you )?for (?:sending |sharing )?(?:your |the )?(?:floor ?plan|layout|drawing)\b/i.test(
      text,
    ) &&
    !/haven.t|can.t|don.t|not |没|无法/.test(text)
  )
    issues.push("unverified_plan");
  if (
    /\b(?:reviewed|verified|measured|confirmed the dimensions|analysed|inspected) (?:the |your )?(?:image|plan|floor ?plan|drawing|layout|photo|document)\b/i.test(
      text,
    )
  )
    issues.push("no_professional_review_claim");
  if (
    /\b(?:landed|rebuild|a\s*&\s*a)\b/i.test(client) &&
    /(?:which|what|main) (?:main )?areas/i.test(text)
  )
    issues.push("broad_intake");
  if (
    /(?:wallpaper|display walls?|custom (?:frame|trim))/.test(
      latest.toLowerCase(),
    ) &&
    /property type|type of property|flat,? condo|landed (?:house|home),? condo|hdb,? (?:or |a )?condo/i.test(
      text,
    )
  )
    issues.push("use_installation_evidence_not_property_type");
  if (
    /\b(?:micropiles?|piling|underpinning)\b/i.test(latest) &&
    /(?:we|i) (?:can|will) (?:quote|provide|do|carry|take)|we (?:do|offer|speciali[sz]e)/i.test(
      text,
    )
  )
    issues.push("specialist_review_only");
  if (
    /\b(?:how much|what(?:.s| is) the (?:cost|price)|how (?:much )?do you charge)\b|多少钱/i.test(
      latest,
    ) &&
    p.role === "buyer" &&
    !/cost|quot|pric|rate|review|check|assess|报价|价|评估/i.test(text)
  )
    issues.push("address_price_without_figures");
  if (
    /(?:material|floor|wall|cabinet|item|room|renovation|project) (?:cost|price)(?:s| is| at| from)? (?:about |around |roughly |from )?\d|\b\d+(?:[,.]\d+)?\s*(?:sgd|k\b|dollars?\b)|\bsgd\s*\d|approval (?:is )?(?:guaranteed|confirmed)|no (?:permit|approval) (?:is )?(?:needed|required)/i.test(
      text,
    )
  )
    issues.push("unsupported_commitment");
  if (applySemanticDuplicateGuard(text, i.previousMessages).blocked)
    issues.push("repeat");
  return issues;
}
export function canPropose(i: Input) {
  const l = i.lead,
    g = i.intentGateDecision;
  if (
    !g ||
    !i.autoReplyEnabled ||
    l.botPaused ||
    l.isTest ||
    l.deletedAt ||
    l.archivedAt ||
    l.isSpam ||
    l.duplicateOf ||
    l.wonDate ||
    l.lostDate ||
    l.projectId ||
    g.classificationFailed ||
    isWithdrawal(i.inboundMessageText)
  )
    return false;
  return (
    g.autoReplyPolicy === "sales_brain" ||
    (g.autoReplyPolicy === "one_time_neutral_clarification" &&
      !g.manualOverrideApplied &&
      g.reasonCodes.some(
        (x) =>
          x === "insufficient_intent_evidence" ||
          x === "insufficient_sender_role" ||
          x === "unclear_direction_of_work",
      ))
  );
}
