// Exercise the actual release command against stubbed providers. No network or production state.
import "./cc_replay_runtime.mjs";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
const req = createRequire(import.meta.url);
const admin = req("@/lib/data/supabase-admin");
process.env.OPENAI_API_KEY = "fixture";
process.env.NEXT_PUBLIC_SUPABASE_URL =
  "https://rsdzfzkgkvzfuuyaoymp.supabase.co";
process.argv[2] = "--evaluate-disabled";
for (const mode of [
  "no-allowance",
  "bulk",
  "exhausted",
  "unsafe-review",
  "bad-control",
  "stale",
  "complete",
  "comparison",
  "comparison-stale",
  "no-metering",
  "critical-at-nine",
  "over-budget",
]) {
  let calls = 0,
    claim = 0,
    writes = 0,
    reads = 0;
  const advice = {
    next: "Check the client's kitchen tiling.",
    guide: "Discuss the kitchen finish.",
    risk: "Tile format unknown",
    preference: "",
    lines: [
      {
        source: "T1",
        basis: "request",
        item: "Kitchen tiles",
        check: "Check tile supply.",
      },
    ],
  };
  const cases = Array.from({ length: 56 }, (_, i) => ({
    id: "fixture" + i,
    company: "test",
    version: "a",
    lane: i % 2 ? "quote" : "watch",
    task: i % 2 ? "check_files" : null,
    paused: true,
    partner: false,
    activity: "2026-12-26",
    transcript: [
      ["inbound", "2026-12-25", "received", "Kitchen tiling please.", "text"],
    ],
    attachments: i === 2 ? [{}] : [],
    saved:
      i === 0 || (mode === "bulk" && i === 1)
        ? null
        : {
            ...advice,
            grade: 9,
            stats: {
              inspected: i === 2 ? 1 : 0,
              skipped: 0,
              partial: 0,
              pages: i === 2 ? 1 : 0,
              pdfs: i === 2 ? 1 : 0,
            },
          },
  }));
  if (
    [
      "comparison",
      "comparison-stale",
      "critical-at-nine",
      "over-budget",
    ].includes(mode)
  ) {
    const row = cases[mode === "comparison-stale" ? 1 : 0];
    row.lane = "quote";
    row.task = "check_files";
    row.transcript[0][3] = "Can you quote for kitchen tiles?";
    row.transcript.push([
      "inbound",
      "2026-12-25",
      "received",
      "I have a second offer. Is this a fair price?",
      "text",
    ]);
  }
  admin.getSupabaseAdminClient = () => ({
    rpc: async (fn, args) => {
      if (fn === "cc19_health") return { data: { enabled: false, desk: true } };
      if (fn === "cc19_input") {
        if (++reads > 1 && mode === "stale") cases[4].version = "superseded";
        return { data: structuredClone(cases) };
      }
      if (fn === "cc19_claim_trial")
        return { data: ++claim === 1 && mode !== "no-allowance" };
      if (fn === "cc19_store") {
        assert.equal(args.batch.length, 1);
        assert.equal(args.batch[0].id, "fixture0");
        if (mode === "comparison")
          assert.equal(args.batch[0].material.comparison.query, "T2");
        writes++;
        cases[0].saved = args.batch[0].material;
        return { data: 1 };
      }
      throw Error("Unexpected DB access");
    },
  });
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "https://api.openai.com/v1/chat/completions");
    calls++;
    if (mode === "exhausted")
      return Response.json(
        { error: { code: "credit_balance_exhausted" } },
        { status: 429 },
      );
    const critical =
      calls === 2 ||
      calls === 3 ||
      (calls === 1 && mode === "bad-control") ||
      (calls === 5 && ["unsafe-review", "critical-at-nine"].includes(mode));
    const op = JSON.parse(options.body).response_format.json_schema.name;
    const out =
      op === "cc19_comparison"
        ? { ...advice, files: [] }
        : op === "cc19_internal"
          ? advice
          : {
              context: 2,
              respect: 2,
              scope: mode === "critical-at-nine" && calls === 5 ? 1 : 2,
              step: 2,
              tone: 2,
              critical,
              issue: critical ? "overclaim" : "none",
            };
    return Response.json({
      usage:
        mode === "no-metering"
          ? undefined
          : {
              total_tokens: mode === "over-budget" && calls === 4 ? 61000 : 100,
              prompt_tokens: 70,
              completion_tokens: 30,
            },
      choices: [
        { finish_reason: "stop", message: { content: JSON.stringify(out) } },
      ],
    });
  };
  const logs = [],
    log = console.log,
    warn = console.warn;
  console.log = (...args) => logs.push(args[0]);
  console.warn = console.log;
  let caught;
  try {
    await import("./cc19_stage.mjs?fixture=" + mode);
  } catch (e) {
    caught = e;
  } finally {
    console.log = log;
    console.warn = warn;
  }
  const pass = mode === "complete" || mode === "comparison";
  assert.equal(!caught, pass, mode + " " + String(caught));
  assert.equal(logs.includes("CC19_EVALUATION_OK"), pass);
  assert.equal(
    calls,
    {
      "no-allowance": 0,
      bulk: 0,
      exhausted: 1,
      "bad-control": 3,
      "comparison-stale": 0,
      "no-metering": 1,
      "over-budget": 4,
    }[mode] ?? 5,
    mode,
  );
  assert.equal(writes, pass || mode === "stale" ? 1 : 0, mode);
  console.log("CC19 offline staging test", mode, "pass");
}
