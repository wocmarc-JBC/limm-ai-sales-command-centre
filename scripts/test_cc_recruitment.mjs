// Artificial examples only. No model, database, email, WhatsApp, or real documents.
import assert from "node:assert/strict";
import {
  request,
  synthetic,
  planEnquiry,
  classifyWhatsAppHandoffTier,
  validateWhatsAppAutoReply,
} from "./cc_replay_runtime.mjs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url),
  JOB = "recruitment_job_enquiry";
const { projectMessages } = require("@/lib/cc-visual");
let checks = 0;
const ok = (x, n) => {
  assert(x, n);
  checks++;
};
const deny = async () => {
  throw Error("Unexpected call");
};
globalThis.fetch = deny;
const noAI = { draft: deny, check: deny };
const doc = (filename, caption = "") => ({ filename, caption });
const row = (t, k) =>
  typeof t === "string"
    ? synthetic(t, k)
    : {
        ...synthetic(
          t.caption || t.filename || "[WhatsApp document received]",
          k,
        ),
        metadata: {
          ...t,
          messageType: "document",
          mimeType: "application/pdf",
        },
      };
const prepare = (list, lead) => request(list.map(row), lead);
const view = async (list, lead = {}) => {
  const i = prepare(list, lead),
    g = i.intentGateDecision;
  const { decision: d } = await planEnquiry(i, noAI);
  const tier = classifyWhatsAppHandoffTier({
    decision: d,
    lead: i.lead,
    latestMessage: i.inboundMessageText,
    recentMessages: i.previousMessages,
  });
  return { d, g, i, tier };
};
const checkJob = async (list) => {
  const { d, g, i, tier } = await view(list);
  const name = "case " + JSON.stringify(list.at(-1));
  ok(
    g.conversationIntent === JOB &&
      g.deskSection === "job_subcon" &&
      g.conversationRoute === "recruitment_review",
    name + " route " + g.conversationIntent,
  );
  ok(
    !g.leadEligible &&
      !g.salesEligible &&
      !g.shouldExtractLeadFacts &&
      g.excludeFromFollowUps &&
      g.excludeFromSalesMetrics,
    name + " exclusions",
  );
  ok(
    d.shouldReply &&
      d.acknowledgementIntent === JOB &&
      d.replySource === "intent_gate_policy" &&
      !d.blackBoxTrace.followupConsentPrompt &&
      !tier.pauseRequired,
    name + " one reply",
  );
  ok(
    validateWhatsAppAutoReply(d.replyText).ok &&
      !/floor plan|property|renovation|budget|consultation|interview booked|预[算约]|装修/i.test(
        d.replyText,
      ),
    name + " safety",
  );
  ok(!projectMessages(i).length && !d.blackBoxTrace.model, name + " private");
  ok(/shortlist|入围|合适|甄选/i.test(d.replyText), name + " next step");
};
for (const v of [
  ["Applying for a position as a quantity surveyor"],
  ["Hi, applying for the position of designer"],
  ["I saw your job ad. I am interested in the Interior Designer position."],
  [
    "I'm an interior designer applying for a job. Here's my portfolio of condo kitchens.",
  ],
  ["Applying as an interior designer"],
  ["个人简历 张三"],
  [doc("scan.pdf", "CV")],
  [doc("CV_Example_Updated_2026.pdf")],
  [doc("Sarah Wong – Résumé.pdf")],
  [doc("curriculum_vitae-John.docx")],
  [doc("个人简历.pdf")],
  [doc("CV.PDF")],
  [doc("Architect CV (2).pdf")],
  [doc("Electrical_Engineer_CV.pdf")],
  [doc("Jan_CV2026.pdf")],
  [doc("scan.pdf", "My CV for the interior designer position")],
  [
    "I am writing to apply for an Interior Designer / Architectural Designer position with LIMM Works.",
  ],
  ["I'd like to apply as a carpenter."],
  [
    "I am applying for the role of draughtsman. Please find my portfolio attached.",
  ],
  ["您好，我想应聘室内设计师。"],
  [doc("file.pdf"), "Hello, I’d like to apply for the designer position."],
  [doc("CV_A.pdf"), "I am an interior designer with 6 years of experience."],
  [doc("CV_A.pdf"), doc("Portfolio.pdf")],
  ["I would like to apply for a designer position", doc("Work_Portfolio.pdf")],
  [doc("01.pdf", "Here is my résumé for your consideration.")],
  ["Hi", doc("Sam-Resume-2026.pdf")],
  ["I wish to join your team as a site supervisor."],
  ["I am submitting my job application for the designer role."],
  [
    doc("CV_Applicant.pdf"),
    "I am writing to apply for a design role",
    doc("Portfolio_2026.pdf"),
  ],
])
  await checkJob(v);
for (const list of [
  ["I saw your renovation ad. Are you hiring a designer to work on my home?"],
  ["Hi applying for a renovation permit"],
  ["I'm not applying for a job. Can you quote for the bathroom?"],
  ["I'm interested in the position of the sink in my kitchen."],
  ["I want to get a job done in my kitchen"],
  ["Can I get a job quote for the works?"],
  ["We can help you find a job. We are a recruitment agency."],
  [
    "We provide painting services. If you have job please can give me sometimes.",
  ],
  ["Do you have hacking jobs for our team? We provide hacking services."],
  ["I need to find job references for my builder."],
  [doc("floor_plan.pdf")],
  [doc("CV-01_floor_plan.pdf")],
  [doc("CCTV-layout.pdf")],
  [doc("CV-02.pdf")],
  [doc("ACV-valves.pdf")],
  [doc("Resume_works_schedule.pdf")],
  [doc("resume_project.pdf")],
  [doc("CV-electrical-layout.pdf")],
  [doc("Project Portfolio.pdf")],
  ["I want to resume my renovation."],
  ["Can we resume work at my condo?"],
  [
    "We are a recruitment agency supplying experienced workers. Can we send CVs?",
  ],
  [
    doc(
      "CV_Jack.pdf",
      "We supply manpower to contractors. Our candidate's CV.",
    ),
  ],
  ["Can you quote for a small job in my HDB flat?"],
  ["We supply timber to interior designers."],
  ["Can I see your portfolio?"],
  ["What time does the work resume?"],
  ["I want to renovate my condo", doc("CV_design.pdf")],
  ["We would like to apply for a renovation permit."],
  ["Can you send your project manager’s CV?"],
  ["我想请你们装修厨房。"],
  [doc("CV.pdf", "Please quote for my HDB kitchen renovation.")],
  ["We are hiring subcontractors for our projects."],
  ["I am not looking for a job. I need a quotation for my bathroom."],
  [doc("CV.pdf", "STOP")],
  [doc("CV.pdf", "I do not want a job. I need a quote.")],
]) {
  const g = prepare(list).intentGateDecision;
  ok(g.conversationIntent !== JOB, JSON.stringify(list) + " false positive");
}
for (const lead of [
  { botPaused: true },
  { isSpam: true },
  { intentManualOverride: "genuine_new_renovation_lead" },
  { deskSectionManualOverride: true, deskSection: "client" },
  {
    conversationIntent: "genuine_new_renovation_lead",
    conversationRoute: "sales_lead",
    leadEligible: true,
    propertyType: "Condo",
  },
  { projectId: "ongoing" },
]) {
  const v = prepare([doc("CV.pdf")], lead);
  ok(
    v.intentGateDecision.conversationIntent !== JOB,
    "protected role " + JSON.stringify(lead),
  );
}
for (const msg of [
  "Can I get job in your compny?",
  "Do you hiring painter please?",
  "I am a painter, I work in Singapore. Your company hiring painter?",
  "Find job hacking painting disposal electrical plumbing",
  "Can you help me to give job I do reno job",
  "I’m looking for a job.",
  "Are you hiring?",
  "Any vacancies?",
  "Can I send my CV?",
  "请问有招聘吗？",
]) {
  const { d, g } = await view([msg]);
  ok(
    g.conversationIntent === JOB &&
      d.shouldReply &&
      !/received your (?:cv|application)|收到您的简历|shortlist/i.test(
        d.replyText,
      ),
    "vacancy " + msg,
  );
}
for (const msg of [
  doc("CV.pdf"),
  "Please find my CV attached.",
  doc("portfolio.pdf"),
  "Thank you",
]) {
  const { d, g } = await view([doc("CV.pdf"), msg], {
    conversationIntent: JOB,
    conversationRoute: "recruitment_review",
    deskSection: "job_subcon",
    conversationSafetyState: { acknowledgedIntents: [JOB] },
  });
  ok(
    !d.shouldReply && g.conversationIntent === JOB,
    "durable single acknowledgement",
  );
}
for (const r of [
  ["Hello! Can I get more info on this?", "can i get job in your compny", "?"],
  ["Find job hacking painting", "Can you help me to give job I do reno job"],
  ["Do you hiring painter?", "me some another work also knowledge have"],
]) {
  const a = await view(r);
  ok(
    a.g.conversationIntent === JOB &&
      a.d.shouldReply &&
      !a.g.salesEligible &&
      !/received your cv/i.test(a.d.replyText),
    "job enquiry " + r.join(" "),
  );
}
const thanks = await view(["Are you hiring?", "Thank you"], {
  conversationIntent: JOB,
  conversationRoute: "recruitment_review",
  deskSection: "job_subcon",
  conversationSafetyState: {
    acknowledgedIntents: [JOB],
    applicantAcknowledgement: "vacancy",
  },
});
ok(
  !thanks.d.shouldReply,
  "a vacancy question followed by thanks is not a submission",
);
const muted = await view([doc("CV.pdf")], { botPaused: true });
ok(!muted.d.shouldReply, "manual pause");
const blank = await view([doc("document.pdf")]);
ok(
  !blank.d.shouldReply && blank.tier.notifyMarcus && !blank.tier.pauseRequired,
  "unidentified first file stays reviewable",
);
const greeting = await view(["Hi!", doc("document.pdf")]);
ok(
  !greeting.d.shouldReply &&
    greeting.tier.notifyMarcus &&
    !greeting.tier.pauseRequired,
  "unidentified first document after greeting remains reviewable",
);
const other = prepare([doc("Portfolio.pdf")]);
other.previousMessages.unshift({ ...row(doc("CV.pdf"), 1), leadId: "another" });
const { classifyConversationIntent } = require("@/lib/whatsapp-intent-gate");
ok(
  classifyConversationIntent({
    currentMessageText: other.inboundMessageText,
    currentMessageType: "document",
    recentMessages: other.previousMessages,
    lead: other.lead,
  }).conversationIntent !== JOB,
  "other lead isolation",
);
console.log(
  "PASS",
  checks,
  "applicant routing, privacy, safety and one-time acknowledgement checks",
);
