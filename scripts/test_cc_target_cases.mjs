// Frozen role and attachment examples. Only synthetic strings in source.
export const examples = [
  ["I want to work in this country", "job"],
  ["I supply laminates and can bring a catalogue", "seller"],
  ["Can I send you our rate card for kitchen worktops?", "seller"],
  ["Do you have advertising space available in your magazine?", "noSales"],
  ["Would your company like to advertise in our magazine?", "seller"],
  ["We offer floor tiling. Do you have projects for me?", "seller"],
  ["We want to promote your website for a monthly charge", "seller"],
  ["I am looking for any kind of metal job", "job"],
  ["Can you quote for my metal gate? I don't want a job.", "buyer"],
  ["I need to hire somebody to retile my bathroom", "buyer"],
  ["I want someone to install laminates in my home", "buyer"],
  ["I need to replace the wallpaper in the kitchen of my condo", "buyer"],
  ["Can a real person WhatsApp me?", "person"],
  ["I have sent the details to the number you shared. Thanks.", "noSales"],
  ["https://example.invalid/standalone", "noSales"],
];
import assert from "node:assert/strict";
import { request, synthetic, planEnquiry } from "./cc_replay_runtime.mjs";
const offline = {
  draft: async () => {
    throw new Error("unexpected drafting");
  },
  check: async () => {
    throw new Error("unexpected review");
  },
};
for (const [s, expected] of examples) {
  const i = request([synthetic(s)]),
    g = i.intentGateDecision;
  assert.equal(g.leadEligible, expected === "buyer", s);
  if (expected === "seller")
    assert(["supplier", "job_subcon"].includes(g.deskSection), s);
  if (expected === "job")
    assert.equal(g.conversationIntent, "recruitment_job_enquiry", s);
  if (expected === "person")
    assert(
      (await planEnquiry(i, offline)).decision.blackBoxTrace.urgentTransfer,
    );
  if (/^https:|^I have sent/.test(s))
    assert(!(await planEnquiry(i, offline)).decision.shouldReply, s);
}
for (const [first, second] of [
  [
    "I supply laminate boards",
    "Can I visit your office to show you our samples?",
  ],
  ["I want to work in this country", "[WhatsApp image received]"],
  [
    "We would like to invite your company to participate in advertising in our magazine",
    "[WhatsApp document received]",
  ],
  ["We offer search engine marketing", "Looking for the person in charge"],
  [
    "We rent trucks and equipment. We are dealing in rental of equipment.",
    "[WhatsApp image received]",
  ],
]) {
  const i = request([
    synthetic(first),
    synthetic("Which HDB flat are you renovating?", 1, "outbound"),
    synthetic(second, 2),
  ]);
  assert(!i.intentGateDecision.leadEligible, first);
  assert(!(await planEnquiry(i, offline)).decision.shouldReply, first);
}
for (const s of [
  "I need a small job done at my condo",
  "I saw your advert in a magazine, can you quote for my kitchen?",
  "I am looking for someone to do a tiling job in my flat",
])
  assert(request([synthetic(s)]).intentGateDecision.leadEligible, s);
console.log(
  "PASS buyer, provider, employment, attachment bursts, contact requests and isolated links",
);

for (const [intro, expected] of [
  ["Can you quote my condo kitchen?", "client"],
  [
    "Our ad space is available. Would your company like to advertise in our magazine?",
    "supplier",
  ],
  ["I am looking for any kind of metal job", "job_subcon"],
]) {
  const rows = [
    synthetic(intro),
    ...Array.from({ length: 18 }, (_, n) => ({
      ...synthetic("[WhatsApp image received]", n + 1),
      metadata: { messageType: "image" },
    })),
  ];
  const i = request(rows);
  assert.equal(i.intentGateDecision.deskSection, expected, intro);
  if (expected !== "client")
    assert(!(await planEnquiry(i, offline)).decision.shouldReply);
}
console.log("PASS sender direction survives 18 successive images");

const job = request([
  synthetic("I want to work in this country"),
  synthetic("What property is this?", 1, "outbound"),
  synthetic("I want to do aircon work", 2),
]);
assert.equal(
  job.intentGateDecision.conversationIntent,
  "recruitment_job_enquiry",
);
assert.match((await planEnquiry(job, offline)).decision.replyText, /vacanc/);
const buyer = request([
  synthetic("I am looking for work"),
  synthetic("Can you install aircon for my home?", 1),
]);
assert.notEqual(
  buyer.intentGateDecision.conversationIntent,
  "recruitment_job_enquiry",
);
const direct = request([
  synthetic("Can you provide your email?"),
  synthetic("I want to send my query", 1),
]);
const answered = await planEnquiry(direct, offline);
assert(
  !!answered.decision.blackBoxTrace.urgentTransfer &&
    answered.decision.shouldReply &&
    /email/i.test(answered.decision.replyText) &&
    !/@/.test(answered.decision.replyText),
);
const { contextFor } = await import("./cc_replay_runtime.mjs");
assert(
  !contextFor(
    request([
      synthetic("I represent the HDB association"),
      synthetic("We offer advertising in a condo magazine", 1),
    ]),
  ).facts.property,
);
assert.equal(
  contextFor(
    request([
      synthetic("I saw your advert in a magazine, my property is a condo"),
    ]),
  ).facts.property,
  "condo",
);
console.log(
  "PASS fragmented job application, split contact request and organisation references",
);

const quote = synthetic("I need a quote for renovating my landed house");
const schedule = synthetic(
  "When is a good time for our team to review your site?",
  1,
  "outbound",
);
const address = synthetic("55 Example Road", 2);
const reaction = {
  ...synthetic("[WhatsApp reaction received]", 3),
  metadata: { messageType: "reaction" },
};
const outstanding = (
  await planEnquiry(request([quote, schedule, address, reaction]), offline)
).decision;
assert(!outstanding.shouldReply && outstanding.blackBoxTrace.urgentTransfer);
const nothing = (
  await planEnquiry(request([quote, schedule, reaction]), offline)
).decision;
assert(!nothing.shouldReply && !nothing.blackBoxTrace.urgentTransfer);
console.log(
  "PASS a reaction preserves an open site detail without reopening a completed exchange",
);

for (const query of ["Hi any update on the above?", "有进展吗？"]) {
  const r = await planEnquiry(
    request([quote, schedule, synthetic(query, 2)]),
    offline,
  );
  assert.equal(r.decision.blackBoxTrace.urgentTransfer, true);
  assert.equal(r.decision.blackBoxTrace.customerRequestedPerson, false);
  assert(
    r.decision.shouldReply && !r.decision.blackBoxTrace.followupConsentPrompt,
  );
}
assert(
  request([synthetic("Walk-up apartment"), synthetic("55 Example Road", 1)])
    .intentGateDecision.leadEligible,
);
console.log(
  "PASS address after walk-up apartment and follow-up questions in both languages",
);

const ambiguous = [
  synthetic("I doing tiling work living room and toilet wall"),
  {
    ...synthetic("[WhatsApp image received]", 1),
    metadata: { messageType: "image" },
  },
];
const unsure = request(ambiguous);
assert(
  !["supplier", "job_subcon"].includes(unsure.intentGateDecision.deskSection),
);
const held = (await planEnquiry(unsure, offline)).decision;
assert(held.blackBoxTrace.urgentTransfer && !held.shouldReply);
console.log(
  "PASS unclear work descriptions cannot send a potential client upload to the subcontractor desk",
);

const proposed = synthetic(
  "Would Saturday at 2pm be a good time?",
  1,
  "outbound",
);
const response = synthetic("This Saturday 2pm is fine. Thanks", 3);
const pending = (
  await planEnquiry(request([quote, proposed, address, response]), offline)
).decision;
assert(
  pending.shouldReply &&
    pending.blackBoxTrace.urgentTransfer &&
    !pending.blackBoxTrace.followupConsentPrompt,
);
assert.equal(pending.appointmentStatus, "requested_pending_review");
assert.match(pending.replyText, /Saturday.*2pm.*Marcus.*confirm/i);
assert.doesNotMatch(pending.replyText, /confirmed|see you|booked in|[?]/i);
const different = await planEnquiry(
  request([
    quote,
    proposed,
    address,
    synthetic("Saturday at 3pm is better", 3),
  ]),
  offline,
);
assert(!/2pm/.test(different.decision.replyText));
assert(
  !request([synthetic("Chris from the HDB association")]).intentGateDecision
    .leadEligible,
);
console.log(
  "PASS preference recorded without confirming or changing a proposed booking",
);
