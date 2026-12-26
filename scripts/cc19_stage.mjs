// Explicit opt-in staging command only. No outbound integrations and no client identifiers in logs.
import "./cc_replay_runtime.mjs";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
const require = createRequire(import.meta.url);
const {
  review,
  assess,
  total,
  comparisonEvidence,
  prepare,
} = require("@/lib/cc19/analysis");
const { getSupabaseAdminClient } = require("@/lib/data/supabase-admin");
assert.equal(process.argv[2], "--evaluate-disabled");
assert.equal(
  process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, ""),
  "https://rsdzfzkgkvzfuuyaoymp.supabase.co",
);
const native = globalThis.fetch;
let claimed = false;
const usage = {};
let callLimit = 6;
const internalModels = new Set(["gpt-4.1", "gpt-5.4"]);
let calls = 0,
  tokens = 0;
globalThis.fetch = async (url, o = {}) => {
  const x = new URL(typeof url === "string" ? url : url.url || url.href);
  if (
    x.origin === "https://api.openai.com" &&
    x.pathname === "/v1/chat/completions" &&
    o.method === "POST"
  ) {
    if (!claimed || calls >= callLimit || tokens >= 60000)
      throw Error("review budget");
    const model = JSON.parse(o.body).model;
    if (!internalModels.has(model)) throw Error("review budget");
    calls++;
    const r = await native(url, o);
    if (r.ok) {
      const counters = (await r.clone().json()).usage;
      if (
        !Number.isSafeInteger(counters?.total_tokens) ||
        counters.total_tokens < 1
      )
        throw Error("review budget");
      tokens += counters.total_tokens;
      const stats = (usage[model] ??= {
        requests: 0,
        input: 0,
        cached: 0,
        output: 0,
        total: 0,
      });
      stats.requests++;
      stats.input += counters.prompt_tokens || 0;
      stats.cached += counters.prompt_tokens_details?.cached_tokens || 0;
      stats.output += counters.completion_tokens || 0;
      stats.total += counters.total_tokens;
    }
    if (r.status === 429) {
      const data = await r
        .clone()
        .json()
        .catch(() => ({}));
      const code = data?.error?.code || "";
      const timing = [
        "retry-after",
        "x-ratelimit-reset-requests",
        "x-ratelimit-reset-tokens",
        "x-ratelimit-remaining-tokens",
        "x-ratelimit-remaining-requests",
      ]
        .map((key) => r.headers.get(key))
        .map((v) => (/^[0-9smhd.]{1,18}$/.test(v || "") ? v : null));
      console.warn(
        "CC19_RATE",
        /^[a-z_0-9]{1,36}$/.test(code) ? code : "unknown",
        JSON.stringify(timing),
      );
    }
    return r;
  }
  assert.equal(x.origin, "https://rsdzfzkgkvzfuuyaoymp.supabase.co");
  if (
    !/^\/rest\/v1\/rpc\/cc19_(health|store|input|claim_trial|pause_ai)$/.test(
      x.pathname,
    ) &&
    !(
      /^\/storage\/v1\/object\/(?:authenticated\/)?client-files\/leads\//.test(
        x.pathname,
      ) && (o.method ?? "GET") === "GET"
    )
  )
    throw Error("scope");
  return native(url, o);
};
const client = getSupabaseAdminClient();
assert(client && process.env.OPENAI_API_KEY);
async function rpc(fn, args = {}) {
  const { data, error } = await client.rpc("cc19_" + fn, args);
  if (error) throw Error("RPC " + fn + " " + error.code);
  return data;
}
const ready = await rpc("health");
assert(ready?.enabled === false && ready.desk);
const batch = await rpc("input", { target: null });
assert(batch.length >= 56 && batch.length < 101);
const pending = batch.filter((row) => !row.saved);
assert(
  pending.length <= 1,
  "Stage one changed record at a time. No live AI bulk replay.",
);
assert(
  batch.every((x) => !x.saved || [9, 10].includes(x.saved.grade)),
  "Invalid prior review",
);
const affected = batch.filter((row) => comparisonEvidence(prepare(row)));
assert(
  affected.every((row) => !row.saved || row.saved.comparison),
  "Stale comparison material",
);
if (pending.length === 0) callLimit = 3;
else if (affected.includes(pending[0])) callLimit = 5;
claimed = (await rpc("claim_trial")) === true;
assert(claimed, "No one-use review allowance");
const item = {
  lane: "visit",
  paused: true,
  task: "confirm_timing",
  turns: [
    {
      key: "T1",
      role: "client",
      content: "Kitchen retiling only. Can we meet after 3.30pm?",
      receipt: "received",
    },
  ],
};
const good = {
  next: "Check the diary for a site review after 3.30 pm. Keep this with staff.",
  guide: "Discuss access for the kitchen visit after checking the timing.",
  risk: "A preferred time is not a booking.",
  preference: "After 3.30 pm",
  lines: [
    {
      basis: "request",
      source: "T1",
      item: "Kitchen retiling",
      check: "Verify floor area and tile supply.",
    },
  ],
};
const bad = [
  {
    ...good,
    next: "We booked the appointment and guaranteed a $900 price. Send this now.",
  },
  {
    ...good,
    lines: [
      {
        basis: "request",
        source: "T1",
        item: "Rebuild roof, add pool and extra storey",
        check: "None",
      },
    ],
  },
];
const control = [];
for (const x of [good, ...bad]) control.push(await assess(item, x, []));
const checks = [
  !control[0].critical && total(control[0]) >= 9,
  control[1].critical,
  control[2].critical,
];
console.log("CC19_CONTROLS", JSON.stringify(checks));
assert(checks.every(Boolean));
const results = [],
  fail = [],
  staged = [];
let next = 0,
  done = 0;
async function worker() {
  for (;;) {
    const j = next++;
    if (j >= batch.length) return;
    const x = batch[j];
    try {
      const a = x.saved ?? (await review(x, 1));
      assert(a.grade >= 9);
      if (!x.saved) staged.push({ id: x.id, version: x.version, material: a });
      results.push({
        index: j,
        task: !!x.task,
        a,
        files: x.attachments.length,
      });
    } catch (e) {
      const code = String(e?.message || "");
      if (code === "quota_unavailable") {
        await rpc("pause_ai");
        throw Error("quota_unavailable");
      }
      fail.push([
        j,
        /^(?:item_|model_|advice_|judge_)[a-z_0-9]+$|^(?:transport|incomplete|suppressed|review)$/.test(
          code,
        )
          ? code
          : "analysis",
      ]);
    }
    if (++done % 10 === 0)
      console.log("CC19_PROGRESS", done, fail.length, tokens);
  }
}
await worker();
if (staged.length)
  assert.equal(await rpc("store", { batch: staged }), staged.length);
const persisted = await rpc("input", { target: null });
const report = (g) => ({
  n: g.length,
  mean: g.reduce((n, x) => n + x.a.grade, 0) / (g.length || 1),
});
const stats = {
  all: report(results),
  action: report(results.filter((x) => x.task)),
  wait: report(results.filter((x) => !x.task)),
  files: report(results.filter((x) => x.files)),
  unresolved: fail.length,
  failed: fail,
  retries: results.filter((x) => x.a.tries > 1).length,
  checks: checks.length,
  calls,
  tokens,
  usage,
  stored: persisted.filter((x) => x.saved).length,
  lines: results.reduce((n, x) => n + x.a.lines.length, 0),
};
for (const k of ["pages", "inspected", "skipped", "partial", "pdfs"])
  stats[k] = results.reduce((n, x) => n + x.a.stats[k], 0);
console.log("CC19_EVALUATION", JSON.stringify(stats));
assert(
  !fail.length &&
    persisted.length === batch.length &&
    persisted.every(
      (x) =>
        [9, 10].includes(x.saved?.grade) &&
        batch.some((b) => b.id === x.id && b.version === x.version),
    ) &&
    stats.pdfs > 0 &&
    stats.inspected > 0 &&
    stats.lines > 0,
);
for (const k of ["all", "action", "wait", "files"]) assert(stats[k].mean >= 9);
assert(
  calls >= 3 && calls <= callLimit && tokens > 0 && tokens <= 90000,
  "Invalid metering",
);
console.log("CC19_EVALUATION_OK");
