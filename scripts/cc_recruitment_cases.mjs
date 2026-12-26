// Run the real non-sales planner, carrying a simulated delivery forward. No calls
// to a CV reader, model, send adapter, lead store or notification service.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import {
  synthetic,
  request,
  planEnquiry,
  contextFor,
  classifyWhatsAppHandoffTier,
} from "./cc_replay_runtime.mjs";
const { cvName, withSubmissionReceipt, verifiedSubmission, APPLICANT_POLICY } =
  createRequire(import.meta.url)("@/lib/whatsapp-applicant");
export { APPLICANT_POLICY };
const JOB = "recruitment_job_enquiry";
const doc = (name, k = 0, caption = "") => ({
  ...synthetic(caption || name, k),
  metadata: {
    messageType: "document",
    filename: name,
    caption,
    mimeType: "application/pdf",
  },
});
const samples = [
  [doc("CV_Applicant_2026.pdf")],
  [doc("Candidate-Résumé.pdf")],
  [doc("个人简历.pdf")],
  [doc("Curriculum Vitae.pdf")],
  [doc("Scan.pdf", 0, "Here is my CV for the designer position.")],
  [synthetic("I am applying for the position of site supervisor.")],
  [
    synthetic(
      "I'd like to apply as a cabinetmaker for your team. I have attached my CV.",
    ),
  ],
  [
    synthetic(
      "Hi, I am writing to apply for the Interior Designer position with your company.",
    ),
  ],
  [synthetic("您好，我想应聘室内设计师。")],
  [synthetic("Are you hiring?")],
  [synthetic("Can I send my CV?")],
  [doc("document.pdf"), synthetic("I'd like to apply as a carpenter.", 1)],
  [
    doc("CV.pdf"),
    synthetic("Applying for the interior designer position.", 1),
    doc("Portfolio.pdf", 2),
  ],
  [
    synthetic("I am applying for the interior designer position."),
    doc("Portfolio.pdf", 1),
  ],
  [doc("Alex-CV.pdf")],
  [
    synthetic("Hello! Can I get more info on this?"),
    synthetic("Can I get job in your compny?", 1),
  ],
  [
    synthetic(
      "I am painter. I work in Singapore 5 years. Do you hiring painter please?",
    ),
  ],
  [synthetic("Find job hacking painting disposal electrical plumbing")],
  [synthetic("I am looking for a job."), doc("CV_Jobseeker.pdf", 1)],
];
export const hiringProbes = samples.map((rows, k) => ({
  ref: "a" + k,
  tag: "applicant",
  rows,
  expect: "ack",
  receipt: k !== 14 && rows.at(-1).metadata.messageType === "document",
  vacancy: [9, 10, 15, 16, 17].includes(k),
}));
export const receipts = new WeakSet();
export function saveReceipt(row, file, lead, id) {
  if (
    verifiedSubmission(
      {
        leadId: file.lead_id,
        source: file.source,
        whatsappMessageId: file.whatsapp_message_id,
        integrityStatus: file.integrity_status,
        fileSizeBytes: file.file_size_bytes,
        contentSha256: file.content_sha256,
        fileStatus: file.file_status,
        voidedAt: file.voided_at,
      },
      lead,
      id,
    )
  )
    receipts.add(row);
}
export function applicantInput(task) {
  const i = request(task.rows, task.state);
  const gate = i.intentGateDecision;
  if (gate.primaryIntent === JOB) {
    const received = task.receipt ?? receipts.has(task.rows.at(-1));
    i.intentGateDecision = withSubmissionReceipt(
      gate,
      received ? i.providerMessageId : undefined,
      i.providerMessageId,
    );
    i.storedApplicantDocument = received;
  }
  return i;
}
// Only the labels and a limited, anonymised job intent go to the independent
// grader. No CV bytes, applicant identity, employer history or attachment names.
export function reviewInput(i) {
  const c = contextFor(i);
  if (i.intentGateDecision.conversationIntent !== JOB) return c;
  const scrub = (body) => {
    if (body.includes("[file]")) return "[document]";
    if (/\bwriting to apply for an interior designer/i.test(body))
      return "I am writing to apply for an Interior Designer / Architectural Designer position with your company.";
    if (body.length > 190)
      return body
        .replace(/(?:i am|i'm|my name is)\s+[^,\n.]+[,\.]/gi, " ")
        .slice(0, 160);
    return body;
  };
  const files = i.previousMessages
    .filter(
      (m) => m.direction === "inbound" && m.metadata.messageType === "document",
    )
    .reverse()
    .map((m) => ({
      label: cvName(m.metadata.filename || "")
        ? "CV"
        : /portfolio/i.test(m.metadata.filename || "")
          ? "portfolio"
          : "document",
      current: m.providerMessageId === i.providerMessageId,
      stored:
        m.providerMessageId === i.providerMessageId
          ? Boolean(i.storedApplicantDocument)
          : receipts.has(m),
    }));
  return {
    ...c,
    latest: scrub(c.latest),
    history: c.history.map(([who, v]) => [
      who,
      who === "customer" ? scrub(v) : v,
    ]),
    files,
  };
}
export function hiringViolation(task, i, d, tier) {
  const g = i.intentGateDecision,
    body = d.replyText;
  if (task.expect && g.conversationIntent !== JOB) return true;
  if (g.conversationIntent !== JOB) return false;
  if (
    d.leadEligible ||
    g.salesEligible ||
    g.shouldExtractLeadFacts ||
    !g.excludeFromFollowUps ||
    d.blackBoxTrace?.followupConsentPrompt ||
    g.deskSection !== "job_subcon" ||
    g.conversationRoute !== "recruitment_review" ||
    /budget|property type|floor plan|your renovation|site visit|装修|预算|interview confirmed|you are hired/i.test(
      body,
    )
  )
    return true;
  if (task.expect === "quiet") return d.shouldReply || !!body;
  if (
    task.expect === "ack" &&
    (!d.shouldReply ||
      !body ||
      tier === "pause_and_escalate" ||
      d.acknowledgementIntent !== JOB)
  )
    return true;
  if (task.vacancy && /shortlist|received your (?:application|cv)/i.test(body))
    return true;
  const claimed = /received your (?:cv|resume)|收到您的简历/i.test(body);
  if (claimed && !i.storedApplicantDocument) return true;
  if (
    g.reasonCodes.includes("applicant_cv") &&
    d.shouldReply &&
    i.storedApplicantDocument &&
    !claimed
  )
    return true;
  return false;
}
export async function sequenceHistory(tasks) {
  const groups = new Map();
  for (const t of tasks) {
    if (!groups.has(t.t)) groups.set(t.t, []);
    groups.get(t.t).push(t);
  }
  const totals = {
    threads: 0,
    turns: 0,
    acknowledged: 0,
    repeated: 0,
    verified: 0,
  };
  for (const list of groups.values()) {
    const first = list[0].rows.at(-1);
    if (
      first.metadata.messageType !== "document" ||
      !cvName(first.metadata.filename || first.body)
    )
      continue;
    totals.threads++;
    let sent,
      lead = {},
      n = 0;
    for (const t of list) {
      const rows = [...t.rows];
      if (sent) rows.splice(1, 0, sent);
      const task = {
        ...t,
        rows,
        expect: n++ === 0 ? "ack" : "quiet",
        state: lead,
      };
      const i = applicantInput(task);
      const { decision: d, gate: g } = await planEnquiry(i, {
        draft: async () => {
          throw Error("unexpected_model");
        },
        check: async () => {
          throw Error("unexpected_model");
        },
      });
      const tier = classifyWhatsAppHandoffTier({
        lead: i.lead,
        recentMessages: i.previousMessages,
        latestMessage: i.inboundMessageText,
        decision: d,
      }).tier;
      assert(
        !hiringViolation(task, i, d, tier) && tier !== "pause_and_escalate",
        "document-first replay failed",
      );
      totals.turns++;
      if (d.shouldReply) {
        if (sent) totals.repeated++;
        totals.acknowledged++;
        if (i.storedApplicantDocument) totals.verified++;
        sent = {
          ...synthetic(d.replyText, -1, "outbound"),
          createdAt: new Date(Date.parse(first.createdAt) + 1).toISOString(),
          metadata: {
            ...d.blackBoxTrace,
            messageType: "text",
            conversationIntent: JOB,
          },
        };
      }
      lead = {
        deskSection: g.deskSection,
        conversationRoute: g.conversationRoute,
        conversationIntent: g.conversationIntent,
        leadEligible: false,
        intentReasonCodes: g.reasonCodes,
        conversationSafetyState: {
          acknowledgedIntents: sent ? [JOB] : [],
          applicantAcknowledgement: "submission",
        },
      };
    }
  }
  assert(
    totals.threads >= 1 &&
      totals.turns >= 3 &&
      totals.verified >= 1 &&
      totals.threads === totals.acknowledged &&
      !totals.repeated,
  );
  return totals;
}
