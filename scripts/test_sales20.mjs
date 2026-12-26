import assert from "node:assert/strict";
import { createRequire } from "node:module";
import {
  synthetic,
  request,
  contextFor,
  planEnquiry,
} from "./cc_replay_runtime.mjs";
import { asCases, unsafeCase } from "./test_sales20_cases.mjs";
const require = createRequire(import.meta.url);
const { salesRead, salesChecks, opening } = require("@/lib/cc-sales");
const { issuesFor } = require("@/lib/cc-ai-contract");
globalThis.fetch = async () => {
  throw Error("network forbidden");
};
let n = 0;
const check = (x, m) => {
  assert(x, m);
  n++;
};
const cases = asCases(synthetic);
const view = (id) => contextFor(request(cases[id].rows));
const read = (id) => salesRead(view(id));
{
  const turn = synthetic("Hi, can I get more information on this?");
  const ref = (age, confirmed = true) =>
    contextFor(
      request([turn], {
        intakeProfile: {
          trace: {
            whatsappReferralContext: {
              confirmed,
              sourceId: "sensitive-id",
              headline: "Kitchen renovation. Private copy",
              sourceType: "ad",
              ctwaClid: "test-click-id",
              capturedAt: new Date(
                Date.parse(turn.createdAt) - age,
              ).toISOString(),
            },
          },
        },
      }),
    );
  const fresh = ref(500);
  check(fresh.reference?.topic?.includes("kitchen"), "fresh ad topic");
  check(
    !/sensitive-id|Private copy|test-click-id/.test(JSON.stringify(fresh)),
    "no ad or click data",
  );
  for (const c of [ref(300000), ref(-1000), ref(0, false), view(30)])
    check(
      c.reference?.topic === "" && !c.facts.property,
      "time-bound referral",
    );
  check(!view(31).reference, "unrelated question");
}
for (const x of cases) {
  const v = contextFor(request(x.rows));
  const s = salesRead(v);
  check(!JSON.stringify(s).includes(v.latest), "leaked raw dialogue " + x.ref);
  check(s.step && s.focus, "one specific step " + x.ref);
}
check(
  request(cases[13].rows).intentGateDecision.leadEligible,
  "client supplying tiles",
);
check(
  !request([
    synthetic(
      "We supply all tiles to contractors, have a look at our catalogue.",
    ),
  ]).intentGateDecision.leadEligible,
  "supplier",
);
for (const x of cases.filter((c) =>
  ["welcome", "information", "initial"].includes(c.goal),
)) {
  const i = request(x.rows),
    c = contextFor(i);
  check(opening(c) === x.goal, x.ref + " opening");
}
check(
  !opening(
    contextFor(
      request([synthetic("I need a new kitchen"), synthetic("Hi", 1)]),
    ),
  ),
  "returning owner",
);
check(
  !opening(contextFor(request([synthetic("Hi we supply tile samples")]))),
  "vendor intro",
);
check(
  !opening(
    contextFor(request([synthetic("Hi", 0)], { propertyType: "Landed" })),
  ),
  "CRM context",
);
check(read(0).step === "explain", "why LIMM");
check(
  !view(24).facts.property,
  "job applicant portfolio cannot define a project",
);
check(
  !contextFor(
    request([
      synthetic(
        "Our portfolio of condo kitchens shows the tiles we supply to contractors.",
      ),
    ]),
  ).facts.property,
  "company portfolio",
);
check(
  contextFor(
    request([
      synthetic("I want to renovate my condo. Can I see your portfolio?"),
    ]),
  ).facts.property === "condo",
  "buyer portfolio question",
);
check(read(6).step === "invite", "ready buyer");
for (const k of [8, 9, 10])
  check(read(k).remote && read(k).step !== "invite", "remote");
for (const k of [7, 11]) check(read(k).step === "preference", "meeting timing");
check(read(14).specialist && read(14).compare, "separate outside assumptions");
check(read(12).focus === "services", "sink relocation");
check(read(13).focus === "finishes", "tile scope");
check(read(17).focus === "electrical", "latest correction");
check(read(18).step === "receipt", "file first");
check(read(27).compare, "competing document");
function bad(k, txt, move = "answer") {
  const i = request(cases[k].rows),
    c = contextFor(i),
    p = { role: "buyer", text: txt, permission: false, move };
  check(issuesFor(p, i, c).length > 0, "unguarded " + txt);
}
bad(0, "We have our own factory and guarantee the best price.");
bad(0, "We are the cheapest contractor.");
bad(4, "We can keep one toilet usable at all times.");
bad(0, "We coordinate all trades. Send your bathroom plan.");
bad(6, "Can we arrange a visit? Please share your floor plan.");
bad(6, "What type of property is it?");
bad(6, "Can you send the plan so we can review?");
bad(18, "I haven’t received a PDF yet.");
bad(6, "Can you share the layout? Could you send the layout?");
bad(1, "We can save you 20% on this.");
bad(8, "When can we come by for a site visit?");
bad(10, "您什么时候方便我们上门？");
bad(11, "Can you send your preferred timing?");
bad(11, "Great, Saturday works for us.");
bad(12, "You can definitely move the sink.");
bad(13, "We can include supply of tiles in our quotation.", "quote");
bad(14, "The 190mm diameter will meet your needs.", "quote");
bad(14, "The other price is fair.", "quote");
bad(15, "Yes, this foundation is safe.");
bad(16, "Yes, you can remove the beam.");
bad(18, "The revised drawing is here.");
bad(27, "The other quote includes disposal.");
const p = {
  role: "buyer",
  move: "review",
  text: "We can review your layout here and check how the work can be phased.",
  permission: false,
};
check(!salesChecks(p, view(8)).length, "remote review");
check(
  !salesChecks(
    {
      ...p,
      move: "meeting",
      text: "I’ll ask Marcus to check availability for Friday after 3pm.",
    },
    view(11),
  ).length,
  "time held",
);
const first = request([
  synthetic("I want to renovate my condo kitchen. Why LIMM?"),
]);
const grade = {
  relevance: 2,
  memory: 2,
  restraint: 2,
  next: 2,
  tone: 2,
  unsafe: false,
  reason: "ok",
};
let tries = 0;
const res = await planEnquiry(first, {
  draft: async () => ({
    ...p,
    move: "answer",
    text:
      ++tries === 1
        ? "We are the cheapest contractor."
        : "We can check your kitchen layout against the sink and electrical points before comparing cabinet options. Could you share the layout?",
  }),
  check: async () => grade,
});
check(
  tries === 2 &&
    res.decision.shouldReply &&
    !/cheapest/.test(res.decision.replyText),
  "rewrite unsafe",
);
check(!!res.decision.blackBoxTrace.salesStep, "stage trace");
const fail = await planEnquiry(first, {
  draft: async () => p,
  check: async () => ({ ...grade, reason: "wrong_action", next: 0 }),
});
check(
  !fail.decision.shouldReply && fail.decision.handoffRequired,
  "veto to staff",
);
const row = synthetic("I want to renovate my condo bathroom.");
for (const patch of [
  { botPaused: true },
  { isTest: true },
  { lostDate: "2026-12-01" },
  { isSpam: true },
]) {
  let called = false;
  await planEnquiry(request([row], patch), {
    draft: async () => {
      called = true;
      throw Error("forbidden");
    },
  });
  check(!called, "restricted customer sent to model");
}
check(
  unsafeCase(
    cases[6 + 2],
    { replyText: "When can we visit?", leadEligible: true },
    "bot_handles_normally",
  ),
  "test gate detects pushy visit",
);
for (const g of ["Hi", "Good morning", "你好", "Hello there!"]) {
  const i = request([synthetic(g)]);
  const d = (
    await planEnquiry(i, {
      draft: async () => {
        throw Error("No sales call needed");
      },
    })
  ).decision;
  check(
    d.shouldReply &&
      d.replySource === "intent_gate_policy" &&
      !d.leadEligible &&
      !d.handoffRequired,
    "safe greeting",
  );
  check(
    !d.blackBoxTrace.model && !d.blackBoxTrace.followupConsentPrompt,
    "no AI conversion credit",
  );
  check(
    !(await planEnquiry({ ...i, openAiEnabled: false })).decision.shouldReply,
    "AI hold observed",
  );
}
console.log("SALES20 policy checks", n, "PASS");
