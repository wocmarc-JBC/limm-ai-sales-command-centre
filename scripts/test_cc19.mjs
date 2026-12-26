import "./cc_replay_runtime.mjs";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import sharp from "sharp";
const req = createRequire(import.meta.url);
const {
  boundary,
  preferredAfter,
  indicators,
  priority,
  action,
  proofFor,
  recovery,
  suggestions,
  local,
} = req("@/lib/cc19/sales");
const { prepare, comparison, validate, review, validText } = req(
  "@/lib/cc19/analysis",
);
const { previews, render } = req("@/lib/cc19/media");
const { defaultAppointmentSettings: settings } = req(
  "@/lib/appointment-engine",
);
let n = 0;
function check(value, msg) {
  assert(value, msg);
  n++;
}
function expectFail(fn) {
  assert.throws(fn);
  n++;
}
const clock = "2026-12-28T00:10:00+08:00",
  now = Date.parse(clock);
const h = 3600000,
  at = (q) => new Date(now + q * h).toISOString();
const C = {
  id: "demo",
  company: "local",
  created_at: at(-24),
  activity: at(-1),
  incoming: at(-1),
  outgoing: at(-0.7),
  source: "WhatsApp",
  lane: "staff",
  owner: "Owner",
  version: "a".repeat(32),
  rev: 0,
  files: 0,
};
const B = {
  now: clock,
  items: [C],
  holds: [],
  calendar: { checked: at(-0.1), until_at: at(336), busy: [], holidays: [] },
  rules: {
    zone: "Asia/Singapore",
    days: structuredClone(settings.days),
    types: structuredClone(settings.appointmentTypes),
    max: 2,
    notice: 0,
    buffer: 20,
    sameDay: "allowed",
    approval: false,
    bossRules: [],
    holiday: "blocked",
  },
};
const mod = (patch) => ({ ...B, rules: { ...B.rules, ...patch } });
check(local(now) === "2026-12-28", "local day");
check(suggestions(B).length === 4);
check(suggestions(B)[0].start === "2026-12-28T01:00:00.000Z");
for (const value of [
  { calendar: null },
  { calendar: { ...B.calendar, checked: at(-2.1) } },
  { calendar: { ...B.calendar, until_at: at(-1) } },
  { calendar: { ...B.calendar, busy: [["bad", "input"]] } },
  { holds: [[at(2), at(1)]] },
  { rules: null },
])
  check(!suggestions({ ...B, ...value }).length);
for (const value of [
  { max: -1 },
  { buffer: -1 },
  { days: {} },
  { types: {} },
  { zone: "Europe/London" },
  { sameDay: "bad" },
  { notice: 500 },
])
  check(!suggestions(mod(value)).length);
check(suggestions(mod({ max: 0 })).every((x) => x.manual));
check(suggestions(mod({ notice: 24 }))[0].start.startsWith("2026-12-29"));
check(
  suggestions(mod({ sameDay: "blocked" }))[0].start.startsWith("2026-12-29"),
);
check(
  suggestions({
    ...B,
    calendar: { ...B.calendar, holidays: ["2026-12-28"] },
  })[0].start.startsWith("2026-12-29"),
);
check(
  suggestions({
    ...B,
    holds: [
      [at(9), at(10)],
      [at(11), at(12)],
    ],
  })[0].start.startsWith("2026-12-29"),
);
const noOverlap = suggestions({
  ...B,
  calendar: {
    ...B.calendar,
    busy: [["2026-12-27T22:00:00+08:00", "2026-12-28T10:00:00+08:00"]],
  },
});
check(noOverlap[0].start === "2026-12-28T02:30:00.000Z", "travel buffer");
check(preferredAfter("After 3.30 pm on Monday") === "15:30");
check(preferredAfter("12:05 am") === "00:05");
check(preferredAfter("no preference") === "00:00");
check(!suggestions(B, "site_visit", "25:11").length);
check(suggestions(B, "site_visit", "15:30")[0].start.endsWith("07:30:00.000Z"));
for (const prop of [
  { restricted: true },
  { lane: "hold" },
  { finished: true },
  { lane: "closed" },
  { stopped: true },
  { closed: "done" },
]) {
  check(!action({ ...C, ...prop }));
  check(!recovery({ ...C, ...prop }, now));
}
check(!recovery({ ...C, lane: "watch" }, now));
check(!recovery({ ...C, lane: "watch", activity: at(-200) }, now));
check(recovery({ ...C, lane: "watch", files: 1, activity: at(-200) }, now));
check(
  !recovery(
    { ...C, lane: "watch", files: 1, booked: at(-100), activity: at(-200) },
    now,
  ),
);
check(priority({ ...C, chasing: true }, now) > priority(C, now));
check(
  priority(C, now) > priority({ ...C, chasing: true, activity: at(-900) }, now),
);
check(boundary({ ...C, incoming: at(-24) }, now).includes("closed"));
check(boundary({ ...C, incoming: at(-23.99) }, now).includes("Recent"));
check(
  boundary({ ...C, incoming: at(-24), consent: "granted" }, now).includes(
    "Recheck",
  ),
);
check(boundary({ ...C, paused: true }, now).includes("Bot paused"));
check(boundary({ ...C, stopped: true }, now).includes("suppressed"));
check(boundary({ ...C, source: "Website" }, now).includes("original channel"));
check(proofFor("no_reply") === "unverified");
check(proofFor("other_builder") === "client");
const all = indicators(
  [
    C,
    { ...C, booked: at(-1), issuer: true },
    { ...C, quoted: at(0), outcome: "other_builder", evidence: "unverified" },
    { ...C, restricted: true, won: true },
  ],
  now,
);
check(all.booked === 1 && all.visited === 0);
check(
  all.eligible === 3 &&
    all.quotes === 1 &&
    all.won === 0 &&
    all.quoteDays === "1.0",
);
check(all.causes.length === 0 && all.lost === 0);
check(
  indicators([{ ...C, outcome: "budget", evidence: "client" }], now).causes
    .length === 1,
);
const sample = {
  ...C,
  transcript: [
    ["inbound", at(-1), "received", "Kitchen tiling", "text"],
    ["outbound", at(-0.8), "failed", "Email received?", "text"],
  ],
  attachments: [],
};
const context = prepare(sample);
const x = {
  next: "Review kitchen tiling.",
  guide: "Verify the flooring specification.",
  risk: "Check the substrate.",
  preference: "",
  lines: [
    {
      item: "Kitchen tiling",
      source: "T1",
      basis: "request",
      check: "Verify area",
    },
  ],
};
check(validate(x, context, []) === x);
for (const k of ["T2", "F2p4", "Web", "T999"])
  expectFail(() =>
    validate({ ...x, lines: [{ ...x.lines[0], source: k }] }, context, []),
  );
for (const v of [
  "SGD 60",
  "$123",
  "free consultation",
  "[person]",
  "https://example.test",
  "88888888",
  "<tag>",
])
  check(!validText(v, 250));
const draft = structuredClone(x);
comparison(
  { ...context, turns: [{ role: "client", content: "Is this a fair price?" }] },
  draft,
);
check(
  draft.next.includes("fair") &&
    draft.guide === x.guide &&
    !draft.next.includes("own quote"),
);
for (const content of [
  "STOP",
  "Don't message me",
  "请勿再联系",
  "Unsubscribe",
]) {
  const input = {
    ...sample,
    transcript: [["inbound", at(-1), "received", content, "text"]],
  };
  check(prepare(input).blocked, content);
  await assert.rejects(() => review(input), /suppressed/);
}
await assert.rejects(() => review({ ...sample, lane: "hold" }), /suppressed/);
function pdf() {
  const commands =
    "8 w 20 20 460 340 re S 180 20 m 180 160 l S 180 200 m 180 360 l S 20 180 m 180 180 l S 180 210 m 276 210 l S 315 210 m 480 210 l S 338 210 m 338 360 l S BT /F1 14 Tf 42 96 Td (BEDROOM) Tj 0 168 Td (BEDROOM) Tj 170 0 Td (KITCHEN) Tj 150 0 Td (BATH) Tj -124 -165 Td (LIVING ROOM) Tj ET";
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 512 384] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    "<< /Length " +
      commands.length +
      " >>\nstream\n" +
      commands +
      "\nendstream",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n",
    offsets = "0000000000 65535 f \n";
  objs.forEach((x, i) => {
    offsets += String(out.length).padStart(10, "0") + " 00000 n \n";
    out += i + 1 + " 0 obj\n" + x + "\nendobj\n";
  });
  return Buffer.from(
    out +
      "xref\n0 6\n" +
      offsets +
      "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" +
      out.length +
      "\n%%EOF\n",
  );
}

const bytes = pdf();
const buf = await sharp({
  create: { width: 40, height: 50, channels: 3, background: "#761042" },
})
  .png()
  .toBuffer();
const file = (data, mime) => ({
  company_id: "local",
  lead_id: "demo",
  source: "whatsapp",
  whatsapp_message_id: "msg1",
  storage_bucket: "client-files",
  storage_path: "leads/demo/site-photos/demo.png",
  content_sha256: createHash("sha256").update(data).digest("hex"),
  file_size_bytes: data.length,
  file_category: "site_photos",
  mime_type: mime,
  original_file_name: "room.png",
  file_status: "received",
  integrity_status: "verified",
  voided_at: null,
});
const img = file(buf, "image/png");
const doc = file(bytes, "application/pdf");
let downloads = 0;
const reader = async (_, size) => {
  downloads++;
  return size === bytes.length ? bytes : buf;
};
const test = await previews([img, doc], "local", "demo", reader);
check(test.frames.length === 2 && test.stats.pdfs === 1);
check(test.frames[0].key === "F1p1");
for (const patch of [
  { company_id: "x" },
  { lead_id: "x" },
  { storage_path: "leads/demo/../other.png" },
  { voided_at: clock },
  { integrity_status: "unknown" },
  { original_file_name: "passport.pdf" },
  { mime_type: "image/gif" },
  { source: "other" },
]) {
  const r = await previews([{ ...img, ...patch }], "local", "demo", reader);
  check(r.stats.skipped === 1 && !r.frames.length);
}
check(downloads === 2);
check(
  (
    await previews(
      [{ ...img, content_sha256: "a".repeat(64) }],
      "local",
      "demo",
      reader,
    )
  ).stats.skipped === 1,
);
await assert.rejects(() => render(buf, "application/pdf", 1));
await assert.rejects(() => render(buf, "image/png", 0));
const terms = prepare({
  ...sample,
  commitment: "callback",
  transcript: [
    [
      "inbound",
      at(-90),
      "received",
      "Please can you quote for driven micropiles 11 pieces estimated 20m depth",
      "text",
    ],
    [
      "inbound",
      at(-89),
      "received",
      "Is this a fair price? 150mm each",
      "text",
    ],
    ["outbound", at(-89), "delivered", "I will check back in 3 days", "text"],
  ],
});
const cmp = structuredClone(x);
cmp.guide =
  "Compare the outside piling inclusions after confirming the design.";
cmp.lines = [
  {
    basis: "request",
    source: "T1",
    item: "Owner asks about 11 driven micropiles, estimated 20m depth",
    check: "Check final schedule and site access.",
  },
  {
    basis: "request",
    source: "T2",
    item: "Other offer mentions 150mm",
    check: "Compare the competing scope against drawings.",
  },
];
const cmpResult = comparison(terms, cmp);
check(
  cmpResult?.request === "T1" &&
    cmpResult?.query === "T2" &&
    cmpResult?.callback === "T3",
);
check(cmp.next.includes("own quote") && cmp.guide.includes("piling"));
check(
  cmp.next.includes("3 days") &&
    cmp.lines[0].item.includes("11") &&
    cmp.lines[1].item.includes("150"),
);
check(cmp.lines[0].basis === "request" && cmp.lines[1].basis === "context");
check(cmp.next.length <= 360 && validate(cmp, terms, []) === cmp);
const closed = structuredClone(x);
comparison({ ...terms, quoted: clock }, closed);
check(closed.next === x.next);
// No network access. Simulate provider causes and count requests across all retries.
const native = globalThis.fetch,
  previousKey = process.env.OPENAI_API_KEY;
try {
  process.env.OPENAI_API_KEY = "test-stub";
  for (const [status, code, err] of [
    [429, "credit_balance_exhausted", /quota_unavailable/],
    [429, "insufficient_quota", /quota_unavailable/],
    [429, "billing_hard_limit_reached", /quota_unavailable/],
    [402, "unknown", /quota_unavailable/],
    [429, "rate_limit_exceeded", /model_429/],
  ]) {
    let requests = 0;
    globalThis.fetch = async () => {
      requests++;
      return Response.json(
        { error: { code } },
        { status, headers: { "retry-after": "1" } },
      );
    };
    await assert.rejects(() => review(sample, 5), err);
    check(requests === 1, "A denied request must not loop");
  }
  let requests = 0;
  globalThis.fetch = async () => {
    requests++;
    return Response.json({
      choices: [
        {
          finish_reason: "stop",
          message: { content: JSON.stringify({ ...x, guide: "$876" }) },
        },
      ],
    });
  };
  await assert.rejects(() => review(sample, 50), /advice_format/);
  check(requests === 2, "Enforce attempt cap");
} finally {
  globalThis.fetch = native;
  if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = previousKey;
}
console.log("CC19 CASES PASS", n, "plus rejection guards");
