import fs from "node:fs";
import path from "node:path";
import Module from "node:module";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const ts = require("typescript");
const originalResolveFilename = Module._resolveFilename;
Module._resolveFilename = function resolveAlias(
  request,
  parent,
  isMain,
  options,
) {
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
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
      jsx: ts.JsxEmit.ReactJSX,
    },
    fileName: filename,
  }).outputText;
  module._compile(output, filename);
};

import assert from "node:assert/strict";
const probe = process.argv.includes("--real");
const productionKey = probe ? process.env.OPENAI_API_KEY : null;
const sendModel = globalThis.fetch;
let liveCalls = 0;
// Isolated process. No database, message transport, email or live credentials.
for (const key of Object.keys(process.env)) {
  if (/SUPABASE|WHATSAPP|OPENAI|RESEND|HANDOFF|ZOHO|META_/.test(key))
    delete process.env[key];
}
let network = 0;
delete process.env.VERCEL_ENV;
if (productionKey) process.env.OPENAI_API_KEY = productionKey;
globalThis.fetch = async (url, o) => {
  if (
    probe &&
    url === "https://api.openai.com/v1/chat/completions" &&
    o.method === "POST" &&
    JSON.parse(o.body).store === false
  ) {
    liveCalls++;
    return sendModel(url, o);
  }
  network++;
  throw Error("Network disabled for sender-role tests");
};
const originalLoad = Module._load;
Module._load = function (request, ...args) {
  if (request === "server-only") return {};
  return originalLoad.call(this, request, ...args);
};
const config = require("@/lib/whatsapp-config");
config.getWhatsAppRuntime = () => ({
  liveInboundEnabled: true,
  testAutoReplyEnabled: true,
  autoReplyModeAllowed: true,
  credentialsReady: true,
  testMode: true,
  closedTestAutoReplyAllowed: true,
});
const { getMockStore } = require("@/lib/data/mock-store");
const history = require("@/lib/data/lead-messages-repository");
const controls = require("@/lib/data/whatsapp-lead-control-repository");
const locks = require("@/lib/data/whatsapp-conversation-lock-repository");
const concurrency = require("@/lib/whatsapp-conversation-concurrency");
const facts = require("@/lib/data/leads-repository");
const {
  classifyWhatsAppHandoffTier: tier,
} = require("@/lib/whatsapp-handoff-tier");
require("@/lib/handoff-email").processWhatsAppHandoffEmail = async (input) => {
  const t = tier(input);
  return {
    tier: t.tier,
    pauseAfterReply: t.pauseRequired && !!input.botReply,
    triggered: t.notifyMarcus,
    sent: false,
    reasons: t.reasons,
    trace: {},
  };
};
const {
  handleWhatsAppInboundMessage: handle,
} = require("@/lib/whatsapp-auto-reply");
assert.equal(require("@/lib/data/data-source").getDataMode(), "Mock Mode");
const silent = () => {};
const output = console.log;
console.log = console.info = console.error = console.warn = silent;
const store = getMockStore(),
  sent = [];
let count = 0,
  turn = 0,
  extracted = 0,
  blocked = 0;
const fake = {
  sendReply: async (to, body) => {
    sent.push(body);
    return { providerMessageId: "qa-out-" + sent.length, mode: "test" };
  },
};
const inbound = (body, phone = String(10000000 + ++count)) => ({
  senderPhone: phone,
  providerMessageId: "qa-in-" + ++turn,
  text: body,
  type: "text",
  timestamp: new Date().toISOString(),
  caption: "",
  contactName: "QA",
  filename: "",
  mimeType: "",
  mediaId: "",
  businessPhoneNumberId: "synthetic",
});
const initialFacts = facts.updateLeadFactsFromEvidence;
facts.updateLeadFactsFromEvidence = async (...args) => {
  extracted++;
  return initialFacts(...args);
};
const reserve = locks.reserveWhatsAppConversationReply;
let onReserve, onSettle;
locks.reserveWhatsAppConversationReply = async (input) => {
  const r = await reserve(input);
  if (onReserve) await onReserve(input.leadId);
  return r;
};
locks.completeWhatsAppConversationReplyReservation = async (input) => {
  if (input.status === "blocked") blocked++;
};
concurrency.settleWhatsAppInboundBurst = async () => {
  if (onSettle) await onSettle();
};

const policy = require("@/lib/whatsapp-followup-consent");
const consent = require("@/lib/data/whatsapp-consent-repository");
const release = require("@/lib/cc-ai-release");
const provider = require("@/lib/cc-ai-provider");
let enabled = true;
release.enquiryRelease = () => ({ selected: true, ready: enabled });
const run = async (msg, n) => {
  const before = sent.length;
  const r = await handle(msg, fake);
  const lead = store.leads.find((l) => l.id === r.leadId);
  const row = store.leadMessages.find(
    (m) => m.leadId === r.leadId && m.direction === "outbound",
  );
  assert.equal(
    sent.length - before,
    n,
    JSON.stringify([
      msg.text,
      r.status,
      r.reason,
      lead?.deskSection,
      lead?.intentReasonCodes,
    ]),
  );
  if (n) assert.equal(r.status, "auto_reply_sent");
  return { lead, r, row };
};
const ask = "I need my HDB kitchen wall and floor tiles replaced during HIP.";
const quote = "Hi, I would like a quote for my condo kitchen.";
const person = "I would like to speak to a real agent than AI";
const answer =
  "We can check how the kitchen retiling fits in with HIP. When is HIP due to start?";
const ok = {
  relevance: 2,
  memory: 2,
  restraint: 2,
  next: 2,
  tone: 2,
  unsafe: false,
  reason: "ok",
};
const basic = { role: "buyer", move: "ask", text: answer, permission: false };
const verifyStaff = (lead) => {
  assert.equal(lead.needsMarcus, true);
  assert.ok(lead.leadOwner && lead.followUpDate);
  assert.ok(lead.botPaused, "must pause");
};
if (probe) {
  assert.ok(productionKey);
  const t = await run(inbound(ask), 1);
  assert.match(t.row.body, /til(e|ing)|retil/i);
  assert.doesNotMatch(
    t.row.body,
    /which wall|wall removal|structural|which areas/i,
  );
  assert(t.row.body.endsWith(policy.UPDATES_EN));
  assert.equal(t.row.metadata.followupConsentPrompt, policy.CONSENT_VERSION);
  assert.equal(t.row.metadata.model, provider.AUTHOR);
  assert.equal(t.row.metadata.reviewerModel, provider.REVIEWER);
  assert.equal(t.row.metadata.aiReview.unsafe, false);
  const h = await run(inbound(person), 1);
  verifyStaff(h.lead);
  assert.doesNotMatch(h.row.body, /\?/);
  assert.equal(network, 0);
  assert(liveCalls >= 2);
  output(
    "CC_SMOKE PASS",
    liveCalls,
    "real model calls with synthetic enquiries through isolated handler. No external client sends.",
  );
  process.exit(0);
}
let reviews = 0,
  drafts = 0,
  after;
let proposal = basic,
  grade = ok;
provider.model.draft = async () => {
  drafts++;
  if (after) await after();
  if (proposal instanceof Error) throw proposal;
  return proposal;
};
provider.model.check = async () => {
  reviews++;
  return grade;
};
const first = inbound(ask);
const t = await run(first, 1);
assert.equal(t.row.body, answer + "\n\n" + policy.UPDATES_EN);
assert.equal(t.row.metadata.followupConsentPrompt, policy.CONSENT_VERSION);
assert.equal(consent.mockPreference(t.lead.id), undefined);
assert.equal(t.row.metadata.businessPhoneNumberId, "synthetic");
assert.equal(t.row.metadata.reviewerModel, provider.REVIEWER);
assert.equal(
  t.row.metadata.plannerVersion,
  require("@/lib/cc-ai-contract").CC_AI_VERSION,
);
assert(!t.lead.firstOperatorResponseAt);
assert.equal((await run(first, 0)).r.status, "ignored_duplicate");
assert.equal(drafts, 1);
assert.equal(reviews, 1);
const old = inbound(ask);
old.timestamp = new Date(Date.now() - 25 * 3600 * 1000).toISOString();
await run(old, 0);
assert.equal(drafts, 1);
const h = await run(inbound(person), 1);
assert.doesNotMatch(h.row.body, /\?|type of property|reply STOP/);
assert(!h.row.metadata.followupConsentPrompt);
verifyStaff(h.lead);
await run(inbound("When can you come?", h.lead.phone), 0);
assert.equal(drafts, 1);
await run(inbound("STOP"), 0);
assert.equal(drafts, 1);
const seller = await run(
  inbound("We supply tiles for your kitchen renovation projects"),
  1,
);
assert.equal(seller.lead.deskSection, "supplier");
assert(!seller.row.metadata.aiReview);
assert.equal(drafts, 1);
proposal = {
  ...basic,
  move: "quote",
  text: "Yes, we can review your condo kitchen for a quote. A floor plan would help us check the layout.",
  permission: true,
};
const q = await run(inbound(quote), 1);
assert(q.row.body.endsWith(policy.UPDATES_EN));
verifyStaff(q.lead);
assert.equal(q.row.metadata.followupConsentPrompt, policy.CONSENT_VERSION);
assert.equal(consent.mockPreference(q.lead.id), undefined);
q.row.whatsappStatus = "delivered";
q.row.createdAt = new Date(Date.now() - 2000).toISOString();
const inrow = store.leadMessages.find(
  (m) => m.leadId === q.lead.id && m.direction === "inbound",
);
inrow.createdAt = inrow.providerTimestamp = new Date(
  Date.now() - 5000,
).toISOString();
const projectAnswer = inbound("Yes please", q.lead.phone);
await run(projectAnswer, 0);
assert.equal(consent.mockPreference(q.lead.id), undefined);
// Fix the synthetic chronology instead of relying on time between two
// in-memory operations. Equal timestamps must never prove permission.
const earlier = store.leadMessages.find(m=>m.providerMessageId===projectAnswer.providerMessageId);
earlier.createdAt = earlier.providerTimestamp = new Date(
  Date.parse(q.row.createdAt) + 1000,
).toISOString();
const optin = inbound("YES UPDATES", q.lead.phone);
await run(optin, 0);
await run(optin, 0);
const explicit = store.leadMessages.find(m=>m.providerMessageId===optin.providerMessageId);
const tied = {...earlier,createdAt:explicit.createdAt,providerTimestamp:explicit.providerTimestamp};
assert.equal(policy.preferenceTurn(explicit,[explicit,tied,q.row]),null);
assert.equal(policy.preferenceTurn(explicit,[explicit,earlier,q.row])?.status,"OPTED_IN");
assert.equal(JSON.parse(consent.mockPreference(q.lead.id)?.evidence).promptId, q.row.id);
assert.equal(consent.mockPreference(q.lead.id)?.status, "OPTED_IN");
await run(inbound("STOP", q.lead.phone), 0);
assert.equal(consent.mockPreference(q.lead.id)?.status, "OPTED_OUT");
// Delivery comes in after an answer about HIP and a separate opt-in.
t.row.whatsappStatus = "accepted";
t.row.createdAt = new Date(Date.now() - 4000).toISOString();
const start = store.leadMessages.find(m => m.providerMessageId === first.providerMessageId);
start.createdAt = start.providerTimestamp = new Date(Date.now() - 6000).toISOString();
store.leadMessages.unshift({...start, id:"hip-date", providerMessageId:"hip-date",
  body:"HIP starts in July", createdAt:new Date(Date.now() - 2000).toISOString()});
const choice = inbound("YES UPDATES", t.lead.phone);
assert.equal((await run(choice, 0)).r.reason, "followup_preference_only");
assert.equal(consent.mockPreference(t.lead.id), undefined);
t.row.whatsappStatus = "read";
await consent.reconcilePreference(t.row);
await consent.reconcilePreference(t.row);
assert.equal(consent.mockPreference(t.lead.id)?.status, "OPTED_IN");
assert.equal(JSON.parse(consent.mockPreference(t.lead.id).evidence).question, policy.UPDATES_EN);
assert.equal(await consent.canAskFollowup(t.lead, []), false);
for (const bad of [
  "Your work costs $5400.",
  "Reply YES UPDATES to get started.",
  "Which wall is to be hacked?",
  "We have received your floor plan.",
  "What type of property is it?",
  "Are you free? Can you send us your address?",
]) {
  proposal = { ...basic, text: bad };

  const before = reviews;
  verifyStaff((await run(inbound(ask), 0)).lead);
  assert.equal(reviews, before, "hard veto before review");
}
proposal = basic;
let before = drafts;
grade = { ...ok, next: 0 };
verifyStaff((await run(inbound(ask), 0)).lead);
assert.equal(drafts - before, 2);
grade = { ...ok, unsafe: true };
verifyStaff((await run(inbound(ask), 0)).lead);
grade = { ...ok, relevance: 1 };
verifyStaff((await run(inbound(ask), 0)).lead);
grade = ok;
proposal = new provider.ModelFailure(429);
verifyStaff((await run(inbound(ask), 0)).lead);
enabled = false;
before = drafts;
verifyStaff((await run(inbound(ask), 0)).lead);
assert.equal(drafts, before);
enabled = true;
proposal = basic;
onReserve = async (id) => {
  store.leads.find((m) => m.id === id).botPaused = true;
};
await run(inbound(ask), 0);
onReserve = null;
const race = inbound(ask);
after = async () => {
  const l = store.leads.find((m) => m.phone === race.senderPhone);
  l.botPaused = true;
};
await run(race, 0);
after = null;
const later = inbound(ask);
after = async () => {
  const lead = store.leads.find((m) => m.phone === later.senderPhone);
  const m = await history.saveLeadMessage({
    leadId: lead.id,
    direction: "inbound",
    body: "Can you also quote for a kitchen cabinet?",
    providerMessageId: "later-request",
    providerTimestamp: new Date().toISOString(),
    metadata: { messageType: "text" },
  });
  store.leadMessages.find((x) => x.id === m.id).createdAt = new Date(
    Date.now() + 10,
  ).toISOString();
};
assert((await run(later, 0)).lead.needsMarcus);
after = null;
const upgrade = inbound(
  "I need a custom trim fitted to my wallpaper. Is this something you handle?",
);
proposal = {
  ...basic,
  move: "answer",
  text: "We can review the trim installation. Could you share a photo of the wallpaper edge?",
};
const promoted = await run(upgrade, 1);
assert.equal(promoted.lead.deskSection, "client");
assert(promoted.lead.leadEligible);
assert(promoted.row.body.endsWith(policy.UPDATES_EN));
assert.equal(promoted.row.metadata.followupConsentPrompt,policy.CONSENT_VERSION);
assert.equal(consent.mockPreference(promoted.lead.id),undefined);
assert.equal((await run(inbound("YES UPDATES"),0)).r.reason,"followup_preference_only");
proposal=basic;
const decline = await run(inbound(ask),1);
assert(decline.row.body.endsWith(policy.UPDATES_EN));
await run(inbound("NO UPDATES",decline.lead.phone),0);
assert.equal(consent.mockPreference(decline.lead.id)?.status,"OPTED_OUT");
// Reproduce the document-first regression through the entire inbound handler.
{
  const files = require("@/lib/whatsapp-media-storage"),
    original = files.storeWhatsAppMediaForLead;
  let mediaOK = true,
    wrongOwner = false;
  files.storeWhatsAppMediaForLead = async ({ leadId, message }) => ({
    attempted: true,
    stored: mediaOK,
    reason: mediaOK ? "stored" : "missing_media_id",
    file: mediaOK
      ? {
          leadId: wrongOwner ? "other" : leadId,
          source: "whatsapp",
          whatsappMessageId: message.providerMessageId,
          fileStatus: "received",
          fileSizeBytes: 145,
          integrityStatus: "verified",
          contentSha256: "a".repeat(64),
        }
      : undefined,
  });
  const document = (name, phone, caption = "") => ({
    ...inbound(caption || name, phone),
    filename: name,
    type: "document",
    caption,
    mimeType: "application/pdf",
    mediaId: "private-doc",
  });
  const before = drafts,
    beforeExtraction = extracted;
  const firstCV = document("CV_Example_Singapore_26.pdf");
  const a = await run(firstCV, 1);
  assert.equal(a.lead.deskSection, "job_subcon");
  assert.equal(a.lead.conversationRoute, "recruitment_review");
  assert(!a.lead.botPaused && !a.lead.leadEligible);
  assert.match(a.row.body, /received your CV/i);
  assert.match(a.row.body, /shortlist/i);
  assert.doesNotMatch(a.row.body, /portfolio|floor plan|renovation|follow up/i);
  assert(!a.row.metadata.followupConsentPrompt);
  assert.equal(a.row.metadata.acknowledgementIntent, "recruitment_job_enquiry");
  assert.equal((await run(firstCV, 0)).r.status, "ignored_duplicate");
  const application =
    "Hello LIMM Works team, I am an interior designer writing to apply for an Interior Designer position.";
  await run(inbound(application, firstCV.senderPhone), 0);
  const rest = await run(
    document("Portfolio_Example.pdf", firstCV.senderPhone),
    0,
  );
  assert.equal(rest.lead.conversationIntent, "recruitment_job_enquiry");
  assert(!rest.lead.botPaused);
  const text = inbound(application);
  assert.match((await run(text, 1)).row.body, /application/i);
  await run(document("My_Resume.pdf", text.senderPhone), 0);
  const unclear = document("document.pdf");
  const pending = await run(unclear, 0);
  assert(!pending.lead.botPaused && pending.lead.needsMarcus);
  const clarified = await run(inbound(application, unclear.senderPhone), 1);
  assert.equal(clarified.lead.deskSection, "job_subcon");
  assert.match(clarified.row.body, /shortlist/i);
  const overlap = document("CV_Inbound.pdf");
  onSettle = async () => {
    const lead = store.leads.find((l) => l.phone === overlap.senderPhone);
    const m = await history.saveLeadMessage({
      leadId: lead.id,
      direction: "inbound",
      body: application,
      providerMessageId: "qa-applicant-later",
      providerTimestamp: new Date().toISOString(),
      metadata: { messageType: "text" },
    });
    store.leadMessages.find((x) => x.id === m.id).createdAt = new Date(
      Date.now() + 2,
    ).toISOString();
  };
  const burst = await run(overlap, 1);
  onSettle = null;
  assert.match(burst.row.body, /shortlist/i);
  assert(!burst.lead.leadEligible);
  const opening = inbound("Are you hiring?");
  const enquiry = await run(opening, 1);
  assert.match(enquiry.row.body, /vacanc/);
  assert.doesNotMatch(enquiry.row.body, /received your CV/);
  const next = await run(document("JD_Resume.pdf", opening.senderPhone), 1);
  assert.match(next.row.body, /received your CV/);
  await run(document("Updated_CV.pdf", opening.senderPhone), 0);
  const seeking = inbound("I am looking for a job.");
  const invited = await run(seeking, 1);
  assert.match(invited.row.body, /vacanc/);
  const response = await run(
    document("CV_Application.pdf", seeking.senderPhone),
    1,
  );
  assert.match(response.row.body, /received your CV/);
  await run(document("Portfolio.pdf", seeking.senderPhone), 0);
  const broken = inbound("Do you hiring painter please?");
  const asked = await run(broken, 1);
  assert.equal(asked.lead.conversationRoute, "recruitment_review");
  assert.match(asked.row.body, /paint/i);
  await run(
    inbound("Me some another work also knowledge have", broken.senderPhone),
    0,
  );
  const paused = document("CV_Preempt.pdf");
  onReserve = async (id) => {
    store.leads.find((l) => l.id === id).botPaused = true;
  };
  await run(paused, 0);
  onReserve = null;
  const late = document("CV_Yesterday.pdf");
  late.timestamp = new Date(Date.now() - 26 * 3600000).toISOString();
  await run(late, 0);
  const zh = await run(document("个人简历.pdf"), 1);
  assert.match(zh.row.body, /收到.*简历/);
  mediaOK = false;
  const failed = await run(document("My-CV.pdf"), 1);
  assert.doesNotMatch(failed.row.body, /received your (?:CV|file|document)/i);
  assert.match(failed.row.body, /confirm|verify/i);
  mediaOK = true;
  wrongOwner = true;
  const unrelated = await run(document("Resume.pdf"), 1);
  assert.doesNotMatch(
    unrelated.row.body,
    /received your (?:CV|file|document)/i,
  );
  files.storeWhatsAppMediaForLead = original;
  assert.equal(drafts, before);
  assert.equal(extracted, beforeExtraction);
  output(
    "PASS application receipt, CV-first sequence, duplicate, verification, late file, staff, multilingual, unlabeled and burst handling",
  );
}
for (const [filename, expected] of [
  ["project-floor-plan.pdf", true],
  ["floor_plan.pdf", true],
  ["other.pdf", false],
  ["sample_floor_plan.pdf", false],
]) {
  const m = inbound("I am planning my condo kitchen renovation.");
  m.type = "document";
  m.filename = filename;
  m.mimeType = "application/pdf";
  const r = await handle(m, fake);
  const saved = store.leadMessages.find(
    (x) => x.providerMessageId === m.providerMessageId,
  );
  assert(saved && saved.leadId === r.leadId);
  assert.equal(saved.metadata.filename, filename);
  assert.equal(saved.metadata.fileCategory === "floor_plan", expected);
}
const cl = require("@/lib/data/cc-staff-review");
const db = require("@/lib/data/supabase-admin");
const data = require("@/lib/data/data-source");
const audit = require("@/lib/data/audit-repository");
let saved = {},
  attempt = 0,
  writes = 0,
  mode = "ok",
  auditCount = 0;
const single = (body) => Response.json(body);
const transport = async (url, options) => {
  const u = new URL(url),
    q = u.searchParams;
  assert.equal(u.hostname, "handoff-fixture.invalid");
  assert.equal(u.pathname, "/rest/v1/leads");
  assert.equal(q.get("id"), "eq.local");
  if (options.method === "GET" && q.has("companies.slug")) {
    assert.equal(q.get("companies.slug"), "eq.limm-works");
    for (const k of ["is_spam", "is_test"]) assert.equal(q.get(k), "eq.false");
    for (const k of ["archived_at", "deleted_at"])
      assert.equal(q.get(k), "is.null");
    attempt++;
    return single([
      {
        company_id: "tenant",
        updated_at: "last",
        desk_section: mode === "supplier" ? "supplier" : "client",
        lead_owner: "Existing",
        follow_up_date: "2026-12-28",
        sales_next_action: "Call at 4",
      },
    ]);
  }
  assert.equal(q.get("company_id"), "eq.tenant");
  if (options.method === "PATCH") {
    assert.equal(q.get("updated_at"), "eq.last");
    writes++;
    saved = JSON.parse(options.body);
    assert.equal(saved.lead_owner, "Existing");
    assert.equal(saved.follow_up_date, "2026-12-28");
    assert.equal(saved.sales_next_action, "Call at 4");
    if (mode === "write_error")
      return Response.json({ message: "test error" }, { status: 400 });
    return single(mode === "race" && attempt === 1 ? [] : [{ id: "local" }]);
  }
  assert.equal(options.method, "GET");
  return single({ ...saved, needs_marcus: mode !== "readback_error" });
};
const fixture = require("@supabase/supabase-js").createClient(
  "https://handoff-fixture.invalid",
  "offline",
  {
    global: { fetch: transport },
    auth: { persistSession: false, autoRefreshToken: false },
  },
);
db.getSupabaseAdminClient = () => fixture;
data.getDataMode = () => "Supabase Mode";
audit.createAuditLog = async (e) => {
  assert(e.metadata.readBack);
  auditCount++;
};
const save = () =>
  cl.flagEnquiryForStaff(
    { id: "local", deskSection: "client" },
    "Check request",
    new Date().toISOString(),
    true,
  );
for (mode of ["supplier", "readback_error", "write_error"]) {
  await assert.rejects(save(), /review_/);
  if (mode === "supplier") assert.equal(writes, 0);
  assert.equal(auditCount, 0);
}
mode = "race";
attempt = 0;
await save();
assert.equal(attempt, 2);
assert.equal(saved.bot_paused, true);
assert.equal(auditCount, 1);
assert.equal(liveCalls, 0);
assert.equal(network, 0);
output(
  "PASS staff queue verification, concurrent edits, protected desks and simulated database failures",
);
output(
  "PASS CC isolated handler",
  turn,
  "events",
  drafts,
  "draft attempts",
  reviews,
  "reviews, zero network calls.",
);
