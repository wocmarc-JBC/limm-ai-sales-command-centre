import type { Lead, LeadFile, LeadMessage } from "./types";
import type {
  IntentGateDecision,
  NormalizedInboundContent,
} from "./whatsapp-intent-gate";

export const APPLICANT_POLICY = "applicant-2026-12-27.1";
const fold = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, " ")
    .trim();
const cvTerm =
  /\b(?:cv|c v|resume|curriculum vitae|biodata|job application)\b|个人简历|简历|履歷|履历|求职信/;
const tradeFile =
  /\b(?:quotation|quote|estimate|contract|works?|invoice|floor ?plan|site plan|layout|drawing|schedule|renovation|tender|catalog(?:ue)?|proposal|supplier|product|brochure|price list|sample|template|example file|permit|cctv|specifications?|variation|electrical(?! (?:engineer|supervisor|technician|foreman))|resume (?:the )?(?:project|construction|site|installation|repair)|valve|purchase order|progress|checklist|report)\b|报价|户型图|平面图|施工图/;
const staffing =
  /\b(?:our (?:workers?|candidates?|staff|profiles?|manpower)|manpower (?:supply|agency|services?)|staffing (?:agency|solutions|company|services?)|recruitment (?:agency|firm|services?|consultant)|employment agency|recruiter|we (?:are hiring|(?:supply|provide|can supply|can provide|offer) (?:skilled |trained |experienced )?(?:workers?|manpower|labour|candidates?|staff))|candidates cvs?|cvs of|supply (?:workers?|manpower))\b|人力中介|人力供应|提供工人/;
const negated =
  /\b(?:not|dont|no longer|never) (?:a |an |want |currently |interested in |looking for |applying for ){0,4}(?:job|work|employment|vacancy|applicant|applying|seeking)|\b(?:your|manager[s]?|staff|contractor[s]?|candidates) (?:cv|resume)\b|不是求职|不找工作/;
const purchasing =
  /\b(?:(?:on|at|for|in) my (?:home|house|condo|kitchen|bathroom|hdb|unit|flat)\b|(?:quote|quotation|estimate) (?:us |me |for )|(?:my|our) (?:home|flat|unit|condo|apartment|hdb|renovation|kitchen|bathroom) (?:needs?|renovation|quote|project)|(?:can you|could you|looking for someone to) (?:renovate|install|quote|hack|redo|repair))|装修我|帮我装修/;
// A personal job search is a vacancy question, not proof of a submission.
// Keep short, informal requests separate from quoting a job or offering a crew.
const seeking =
  /\b(?:(?:can|could|may) i get (?:a )?job (?:at|in|with|from) (?:your |ur |this )?(?:company|compny|compay|firm|team|limm works)|(?:do|does|are|is) (?:you|u|your company|ur company) (?:hiring|hire) (?:a |an |any )?(?:painter|tiler|electrician|carpenter|designer|plumber|supervisor|worker|staff)s?|(?:your|ur) company hiring (?:painter|tiler|electrician|carpenter|designer|plumber|supervisor|worker|staff)s?|(?:help me (?:to )?|please )give (?:me )?(?:a )?job|(?:i |i am |im )?(?:looking for|seeking|need) (?:a |any )?(?:full time |part time )?job(?: in (?:singapore|your company))?$|find (?:a )?job (?:hacking|carpentry|painting|plumbing|tiling|as a |in your company|in singapore))\b/;
const asksAboutWork = (s: string) =>
  !/\b(?:we (?:can |will )?help|our team|our crew|our services|we provide|we do|our rates|we specialise|sub ?contractors?)\b/.test(
    s,
  ) &&
  (vacancy.test(s) || seeking.test(s));
const vacancy =
  /\b(?:can|could|may|shall|should|where (?:can|do)) i (?:send|share|submit|email|forward|drop|attach|upload) (?:in )?(?:my |a )?(?:cv|resume|application)\b|\b(?:are you hiring|any (?:job )?(?:vacancy|vacancies|openings?)|do you have (?:any )?(?:jobs|vacancies))\b|请问.{0,8}招聘|招人吗/;
const personal =
  /\b(?:apply|applying|be considered) (?:as |for (?!a permit|approval|a loan|renovation|a renovation|permission|an extension|a quotation))(?:(?:a|an|the|your|advertised|vacant) )?(?:(?:[a-z]+ ){0,6}(?:position|role|job|post|vacancy|opening|internship|opportunity)|(?:a |an )?(?:architectural |interior |graphic |site |project |assistant |senior |junior |general |quantity |civil |electrical |design |construction ){0,3}(?:designer|draughtsman|architect|supervisor|manager|engineer|carpenter|electrician|plumber|intern|painter|tiler|worker|surveyor|coordinator|drafter|estimator))\b|\b(?:job application|application for (?:the |an? )?(?:[a-z]+ ){0,5}(?:position|vacancy|role|job)|(?:like|wish|want|hoping) to join (?:limm works|your (?:company|team|firm))|(?:here is|heres|please find|attached|sharing|sending|enclosed|submitting|find attached) (?:my |the |my updated )?(?:cv|resume|curriculum vitae)|my (?:updated )?(?:cv|resume) (?:for|is attached|and portfolio))\b|^(?:my )?(?:cv|resume|curriculum vitae)(?: attached)?$|\b(?:i am|im) interested in (?:an? |the |your )?(?:(?:[a-z]+ ){1,5}(?:position|role|vacancy)|internship)\b|^个人简历|应聘|求职|申请.{0,12}(?:职位|岗位)|我的简历/;

export function cvName(value: string) {
  const name = value.normalize("NFKC").trim().split(/[\\/]/).pop() || "";
  if (!/\.(?:pdf|docx?|odt|rtf|png|jpe?g)$/i.test(name)) return false;
  const stem = fold(name.replace(/\.[^.]+$/, "")).replace(
    /\b(cv|resume)(20\d\d)\b/g,
    "$1 $2",
  );
  return (
    cvTerm.test(stem) &&
    !tradeFile.test(stem.replace(/\blimm works\b/g, "")) &&
    !/^c ?v \d{1,3}$/.test(stem) &&
    !staffing.test(stem)
  );
}
function docSignal(m: LeadMessage) {
  if (m.metadata?.messageType !== "document") return false;
  const name = String(m.metadata.filename || m.body);
  return cvName(name);
}
const textOf = (m: LeadMessage) =>
  fold(String(m.metadata?.caption || m.body || ""));
function same(m: LeadMessage, lead?: Lead | null) {
  return (
    m.direction === "inbound" &&
    m.channel === "whatsapp" &&
    (!lead?.id || m.leadId === lead.id)
  );
}

// A filename can establish the purpose of a submission. Only independent storage
// evidence for the same inbound message can establish that we kept the attachment.
export function applicantSignal(c: NormalizedInboundContent, l?: Lead | null) {
  const inbound = c.recentMeaningfulMessages.filter((m) => same(m, l));
  const last = inbound.at(-1);
  const matching =
    last &&
    last.body.trim() === c.currentText.trim() &&
    last.metadata?.messageType === c.currentMessageType
      ? last
      : null;
  const caption = matching?.metadata?.caption;
  const doc = c.currentMessageType === "document";
  const raw = fold(
    typeof caption === "string" && caption.trim() ? caption : c.currentText,
  );
  const currentCV =
    doc && (matching ? docSignal(matching) : cvName(c.currentText));
  if (staffing.test(raw)) return "agency";
  if (
    currentCV &&
    /\b(?:we supply|we provide|we offer|our company profile|our services)\b/.test(
      raw,
    )
  )
    return "exclude";
  if (negated.test(raw) || purchasing.test(raw)) return "exclude";
  if (
    !doc &&
    asksAboutWork(raw) &&
    !/\b(?:attached|applying for|i have sent|application for)\b|应聘|求职/.test(
      raw,
    )
  )
    return "vacancy";
  if (currentCV) return "cv";
  if (personal.test(raw)) return doc && cvTerm.test(raw) ? "cv" : "application";
  const earlier = matching ? inbound.slice(0, -1) : inbound;
  for (const m of earlier.slice().reverse()) {
    const text = textOf(m);
    if (staffing.test(text) || purchasing.test(text) || negated.test(text))
      break;
    if (docSignal(m) || (personal.test(text) && !asksAboutWork(text)))
      return "context";
    if (asksAboutWork(text)) return "vacancy";
  }
  if (
    l?.conversationIntent === "recruitment_job_enquiry" &&
    l.conversationRoute === "recruitment_review" &&
    l.deskSection === "job_subcon" &&
    (l.intentReasonCodes?.some((s) =>
      ["applicant_cv", "applicant_application", "applicant_context"].includes(
        s,
      ),
    ) ||
      (l.conversationSafetyState?.applicantAcknowledgement !== "vacancy" &&
        Array.isArray(l.conversationSafetyState?.acknowledgedIntents) &&
        l.conversationSafetyState.acknowledgedIntents.includes(
          "recruitment_job_enquiry",
        )))
  )
    return "context";
  return "";
}
export function verifiedSubmission(
  file: LeadFile | undefined,
  leadId: string,
  providerId: string,
) {
  return Boolean(
    file &&
      providerId &&
      file.leadId === leadId &&
      file.source === "whatsapp" &&
      file.whatsappMessageId === providerId &&
      file.integrityStatus === "verified" &&
      file.fileStatus === "received" &&
      !file.voidedAt &&
      file.fileSizeBytes > 0 &&
      /^[a-f0-9]{64}$/i.test(file.contentSha256 || ""),
  );
}
export function applicantReply(
  c: NormalizedInboundContent,
  reason: string,
  stored = false,
) {
  const chinese = /[\u4e00-\u9fff]/.test(
    c.currentText +
      String(
        c.recentMeaningfulMessages
          .filter((m) => m.direction === "inbound")
          .at(-1)?.metadata?.filename || "",
      ),
  );
  if (reason === "applicant_cv") {
    if (!stored)
      return chinese
        ? "谢谢您应聘 LIMM Works。我们已收到您的消息，但还无法确认简历是否上传成功。团队会核实，如您入围，我们会联系您。"
        : "Thanks for your interest in joining LIMM Works. Your message reached us, but I can’t confirm the CV upload yet. Our team will check and contact you if you’re shortlisted.";
    return chinese
      ? "感谢您应聘 LIMM Works。我们已收到您的简历，团队会审阅。如您入围，我们会与您联系。"
      : "Hi, thank you for your interest in joining LIMM Works. We’ve received your CV. Our team will review it and contact you if you’re shortlisted.";
  }
  if (reason === "applicant_application" || reason === "applicant_context")
    return chinese
      ? "感谢您应聘 LIMM Works。我们已收到您的求职信息。团队会审阅，如您入围，我们会与您联系。"
      : "Hi, thank you for your interest in joining LIMM Works. We’ve received your application message. Our team will review it and contact you if you’re shortlisted.";
  if (
    /\b(?:can|could|may|where can|should) i (?:send|share|email|submit|attach|forward|upload|drop)\b/i.test(
      c.currentText,
    )
  )
    return "Yes, you can share your CV and the role you’re interested in here. Our team can check for suitable vacancies.";
  if (
    !chinese &&
    /\b(?:hire|hiring) (?:a |any )?painters?\b/i.test(fold(c.currentText))
  )
    return "Thanks for your interest in a painting role at LIMM Works. I can’t confirm a vacancy right now, but you can share your CV here for our team to review.";
  return chinese
    ? "谢谢您关注 LIMM Works。我们暂时无法确认职位空缺。您可以在这里发送简历，并注明有兴趣的职位。"
    : "Thanks for your interest in working with LIMM Works. We can’t confirm vacancies here, but you can send your CV and the role you’re interested in for our team to review.";
}
export function isSubmission(g: IntentGateDecision) {
  return (
    g.conversationIntent === "recruitment_job_enquiry" &&
    g.reasonCodes.some((r) =>
      ["applicant_cv", "applicant_application", "applicant_context"].includes(
        r,
      ),
    )
  );
}
export function withSubmissionReceipt(
  g: IntentGateDecision,
  storedId: string | undefined,
  turnId: string,
) {
  if (
    !storedId ||
    turnId !== storedId ||
    g.primaryIntent !== "recruitment_job_enquiry" ||
    !g.reasonCodes.includes("applicant_cv") ||
    g.autoReplyPolicy !== "one_time_recruitment_acknowledgement"
  )
    return g;
  const latest = g.normalizedContent.recentMeaningfulMessages
    .filter((m) => m.direction === "inbound")
    .at(-1);
  if (latest?.providerMessageId !== turnId) return g;
  return {
    ...g,
    suggestedReply: applicantReply(g.normalizedContent, "applicant_cv", true),
  };
}
