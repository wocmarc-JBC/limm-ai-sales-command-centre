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
