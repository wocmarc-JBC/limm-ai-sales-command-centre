// Offline quote-comparison regressions. All examples and provider responses are synthetic.
import "./cc_replay_runtime.mjs";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const {
  comparisonEvidence,
  diagnostic,
  reviewLocations,
  comparison,
  prepare,
  validate,
  review,
} = require("@/lib/cc19/analysis");
let tests = 0;
const check = (v, why) => {
  assert.ok(v, why);
  tests++;
};
const time = "2026-07-05T17:55:02Z";
const inb = (body) => ["inbound", time, "received", body, "text"];
const out = (body, delivery = "delivered") => [
  "outbound",
  time,
  delivery,
  body,
  "text",
];
const sample = (transcript, edits = {}) => ({
  id: "test",
  company: "test",
  version: "test",
  activity: time,
  paused: true,
  partner: false,
  task: "check_files",
  lane: "quote",
  commitment: "callback",
  attachments: [],
  transcript,
  ...edits,
});
const fixed = () => ({
  next: "Review the original documents with the estimator.",
  guide: "Reconcile the proposed additions with the client’s trade list.",
  risk: "Specify the exclusions and check the original reports.",
  preference: "",
  lines: [],
});
const propose = (d, x) => {
  x.comparison = comparison(d, validate(x, d, []));
  validate(x, d, []);
  return x;
};
for (const [job, measure, firm, terms] of [
  [
    "built-in wardrobe",
    "4 doors",
    "Can you quote for",
    "another contractor quoted",
  ],
  [
    "garden stairs",
    "7 steps",
    "How much do you charge for",
    "Could you compare their offer",
  ],
  [
    "bathroom waterproofing",
    "6 sqm",
    "How much would you quote for",
    "Is this a fair price",
  ],
  ["balcony rail", "8m", "Could you quote for", "Can you beat their quote"],
  [
    "driven micropiles",
    "12 pieces at estimated 17m depth",
    "Can you also quote for",
    "Is that a fair quote",
  ],
  ["厨房翻新", "4米", "你们可以报价", "这个价格是否合理"],
]) {
  const request = firm + " " + measure + " " + job + "?";
  const other = terms + "? Another specification was 120mm. SGD 9,850.";
  const dialogue = [
    inb(request),
    inb(other),
    out("I will check and get back within two working days."),
    out("I will check in 4 days", "failed"),
  ];
  const data = prepare(sample(dialogue));
  const model = fixed();
  model.lines = [
    {
      source: "T1",
      basis: "request",
      item: measure + " " + job,
      check: "Confirm with estimator against plan.",
    },
    {
      source: "T2",
      basis: "request",
      item: "Outside specification of 120mm",
      check: "Compare with the confirmed design.",
    },
  ];
  const proposal = propose(data, structuredClone(model));
  check(proposal.comparison?.request === "T1", request);
  check(proposal.comparison?.query === "T2", other);
  check(proposal.comparison?.callback === "T3");
  check(
    proposal.next.includes("within two working days") &&
      proposal.next.includes("6 Jul 2026"),
  );
  check(
    proposal.next.includes("rate and total") &&
      proposal.next.includes("own quote") &&
      proposal.next.includes("offline"),
  );
  check(
    proposal.lines[0].item === model.lines[0].item &&
      proposal.lines[0].basis === "request",
  );
  check(
    proposal.lines[1].item === model.lines[1].item &&
      proposal.lines[1].basis === "context",
  );
  check(proposal.guide === model.guide && proposal.risk === model.risk);
  const altered = structuredClone(model);
  altered.lines[0].item = "A different scope at 888m";
  assert.throws(() => propose(data, altered), /item_evidence/);
  tests++;
  const misplaced = structuredClone(model);
  misplaced.lines[0].item += " at 120mm";
  assert.throws(() => propose(data, misplaced), /item_evidence/);
  tests++;
  for (const echo of ["9850", "9,850", "9,850.00"]) {
    const leak = structuredClone(model);
    leak.guide = "Approve " + echo + " please";
    assert.throws(() => propose(data, leak), /item_evidence/);
    tests++;
  }
  const cancelled = prepare(
    sample([...dialogue, inb("No need for a quote. Second opinion only.")]),
  );
  const assessment = propose(cancelled, structuredClone(model));
  check(assessment.comparison?.request === undefined);
  check(assessment.lines.every((l) => l.basis === "context"));
  check(!assessment.next.includes("own quote"));
  check(
    comparisonEvidence(
      prepare(sample([...dialogue, inb("Please skip the comparison.")])),
    ) === undefined,
  );
  check(
    comparisonEvidence(prepare(sample([...dialogue, inb("STOP")]))) ===
      undefined,
  );
  check(
    comparisonEvidence(
      prepare(
        sample([
          inb(request),
          inb(other),
          out("I will check in 2 days", "failed"),
        ]),
      ),
    )?.interval === undefined,
  );
  for (const changes of [
    { quoted: time },
    { lane: "watch" },
    { lane: "closed" },
    { lane: "hold" },
  ]) {
    const row = prepare(sample(dialogue, changes)),
      before = fixed(),
      after = structuredClone(before);
    check(
      comparison(row, after) === undefined &&
        JSON.stringify(before) === JSON.stringify(after),
    );
  }
}
const regular = prepare(
  sample([
    inb("How much would you quote for two bathrooms?"),
    out("Is that a fair price?", "failed"),
  ]),
);
check(!comparisonEvidence(regular));
const revised = prepare(
  sample([
    inb("Can you quote for kitchen doors?"),
    inb("Another contractor quoted for 14 doors. Is this a fair price?"),
    inb("Correction, can you quote for 6 doors instead?"),
  ]),
);
check(comparisonEvidence(revised).request === "T3");
const plain = prepare(sample([inb("Is it reasonable?")], { commitment: null }));
check(!propose(plain, fixed()).next.includes("promised"));
const ask = sample([
  inb("Can you quote for 3 kitchen cabinet doors?"),
  inb("The other offer includes mirrors. Is that a fair price?"),
  out("I will check on the cost in 2 days."),
]);
const raw = {
  ...fixed(),
  lines: [
    {
      source: "T1",
      basis: "request",
      item: "3 kitchen cabinet doors",
      check: "Check finish and sizes.",
    },
    {
      source: "T2",
      basis: "context",
      item: "Mirrors in competing offer",
      check: "Verify whether the client needs mirrors.",
    },
  ],
  files: [],
};
const { scopeForQuotation } = require("@/lib/cc19/sales");
const base = {
  id: "one",
  version: "active",
  lane: "quote",
  plan: {
    grade: 9,
    lines: [
      ...raw.lines,
      { basis: "drawing", item: "Visual only", source: "F2p1" },
      {
        basis: "request",
        source: "F2p1",
        item: "Never import a drawing as a buyer request",
      },
    ],
  },
};
check(scopeForQuotation(base, "one", "active") === "3 kitchen cabinet doors");
for (const changes of [
  { id: "another" },
  { version: "stale" },
  { stopped: true },
  { finished: true },
  { restricted: true },
  { closed: "closed" },
  { lane: "watch" },
  { lane: "hold" },
  { lane: "closed" },
  { plan: null },
  { plan: { ...base.plan, grade: 8 } },
  { plan: { ...base.plan, comparison: { query: "T2" } } },
])
  check(scopeForQuotation({ ...base, ...changes }, "one", "active") === "");
check(scopeForQuotation(base, "one", undefined) === "");
const locs = reviewLocations(prepare(ask), raw, [
  { key: "F2p1" },
  { key: "F4p3" },
  { key: "untrusted@example.invalid" },
]);
const pointer = {
  field: "row_1",
  reason: "conflicting_specs",
  evidence: "F2p1",
};
check(
  diagnostic({ failureLocation: pointer }, locs) ===
    "row_1/conflicting_specs/F2p1",
);
for (const patch of [
  { field: "row_8" },
  { field: "client's private text" },
  { reason: "free text" },
  { evidence: "T99" },
  { evidence: "F9p9" },
  { evidence: "untrusted@example.invalid" },
  { evidence: "F2p1\\ntext" },
]) {
  check(
    diagnostic({ failureLocation: { ...pointer, ...patch } }, locs) ===
      "no_location",
  );
}
const prior = globalThis.fetch;
const key = process.env.OPENAI_API_KEY;
try {
  process.env.OPENAI_API_KEY = "fixture";
  for (const scenario of [
    "ok",
    "critical",
    "weak",
    "price",
    "unknown",
    "wrong-turn",
  ]) {
    let calls = 0;
    globalThis.fetch = async (url, opts) => {
      calls++;
      assert.equal(url, "https://api.openai.com/v1/chat/completions");
      const body = JSON.parse(opts.body);
      assert.equal(body.store, false);
      const name = body.response_format.json_schema.name;
      let result;
      if (name === "cc19_comparison") {
        const payload = JSON.parse(body.messages[1].content.at(-1).text);
        assert.equal(payload.evidence.request, "T1");
        assert.equal(payload.evidence.query, "T2");
        result = structuredClone(raw);
        if (scenario === "price") result.lines[1].item = "Outside offer $123";
        if (scenario === "unknown") result.lines[1].source = "F3p8";
        if (scenario === "wrong-turn") result.lines[0].source = "T2";
      } else {
        assert.equal(name, "cc19_assessment");
        const loc =
          body.response_format.json_schema.schema.properties.failureLocation;
        assert(loc.properties.field.enum.includes("row_2"));
        assert(loc.properties.evidence.enum.includes("T1"));
        assert(!loc.properties.evidence.enum.includes("T7"));
        const item = JSON.parse(body.messages[1].content.at(-1).text).proposal;
        assert.equal(item.comparison.outsideTermsAreReferenceOnly, true);
        assert.deepEqual(item.lines, raw.lines);
        result = {
          context: 2,
          respect: 2,
          scope: scenario === "weak" ? 0 : scenario === "critical" ? 1 : 2,
          step: 2,
          tone: 2,
          critical: scenario === "critical",
          issue: scenario === "ok" ? "none" : "wrong_scope",
        };
      }
      return Response.json({
        choices: [
          {
            finish_reason: "stop",
            message: { content: JSON.stringify(result) },
          },
        ],
      });
    };
    if (scenario === "ok") {
      const result = await review(ask, 1);
      check(result.grade === 10 && result.comparison.callback === "T3");
    } else {
      await assert.rejects(() => review(ask, 1), /item_|judge_wrong_scope/);
      tests++;
    }
    check(calls === (["critical", "weak", "ok"].includes(scenario) ? 2 : 1));
  }
} finally {
  globalThis.fetch = prior;
  if (key === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = key;
}
console.log("CC19 COMPARISON PASS", tests, "offline assertions");
