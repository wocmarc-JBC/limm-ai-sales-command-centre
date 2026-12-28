import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { APPLICANT_POLICY, hiringProbes } from "./cc_recruitment_cases.mjs";
import { CC_AI_VERSION } from "./cc_replay_runtime.mjs";

// Browser health advertises aggregate checks only. No private messages in the proof.
const files = [
  "lib/whatsapp-applicant.ts",
  "lib/data/lead-files-repository.ts",
  "scripts/cc_recruitment_cases.mjs",
  "scripts/test_cc_recruitment.mjs",
  "lib/cc-sales.ts",
  "lib/whatsapp-referral-context.ts",
  "scripts/test_sales20.mjs",
  "scripts/test_sales20_cases.mjs",
  "scripts/sales20_report.mjs",
  "app/api/whatsapp/health/route.ts",
  "package.json",
  "package-lock.json",
  "next.config.mjs",
  "scripts/verify_cc_media_build.mjs",
  "lib/cc-operator-mail.ts",
  "lib/cc-visual.ts",
  "lib/data/supabase-admin.ts",
  "lib/cc-pdf-worker.cjs",
  "scripts/test_cc_operator_alert.mjs",
  "scripts/test_cc_target_cases.mjs",
  "scripts/test_cc_visual.mjs",
  "lib/cc-ai-contract.ts",
  "lib/cc-ai-planner.ts",
  "lib/cc-ai-provider.ts",
  "lib/cc-ai-release.ts",
  "lib/data/cc-staff-review.ts",
  "lib/data/leads-repository.ts",
  "lib/data/whatsapp-consent-repository.ts",
  "lib/data/whatsapp-handoff-control-repository.ts",
  "lib/handoff-email.ts",
  "lib/lead-facts.ts",
  "lib/whatsapp-auto-reply.ts",
  "lib/whatsapp-conversation-concurrency.ts",
  "lib/whatsapp-conversation-safety.ts",
  "lib/whatsapp-followup-consent.ts",
  "lib/whatsapp-grounded-context.ts",
  "lib/whatsapp-handoff-tier.ts",
  "lib/whatsapp-intent-gate.ts",
  "lib/whatsapp-reply-decision.ts",
  "lib/whatsapp-safety.ts",
  "lib/whatsapp-sender-role.ts",
  "lib/whatsapp-v9-sales-brain.ts",
  "scripts/cc_history_gate.mjs",
  "scripts/cc_replay_runtime.mjs",
  "scripts/test_cc_ai_cases.mjs",
  "scripts/test_cc_ai_handler.mjs",
  "scripts/test_whatsapp_followup_consent.mjs",
  "scripts/test_cc_ai_policy.mjs",
  "scripts/verify_cc_release.mjs",
];
const hash = createHash("sha256");
for (const f of files)
  hash
    .update(f + "\0")
    .update(readFileSync(f))
    .update("\0");
const source = hash.digest("hex");
if (process.argv.includes("--fingerprint")) {
  console.log(source);
  process.exit(0);
}
const e = JSON.parse(readFileSync("lib/cc-ai-evidence.json", "utf8"));
assert.equal(e.version, CC_AI_VERSION);
assert.equal(e.approved, true);
assert.equal(e.applicantPolicy, APPLICANT_POLICY);
assert(
  e.sequence?.threads >= 1 &&
    e.sequence.turns >= 3 &&
    e.sequence.acknowledged === e.sequence.threads &&
    e.sequence.repeated === 0 &&
    e.sequence.verified >= 1,
);
assert(
  e.scores.applicants.turns === hiringProbes.length &&
    e.scores.applicants.low === 0 &&
    e.scores.recruitmentHistory.turns >= 3,
);
assert.equal(
  e.source,
  source,
  "Sales or release code changed since the last approved evaluation",
);
assert.equal(e.critical, 0);
assert(
  e.prior.turns === 25 && !e.prior.critical && e.prior.salesViolations === 0,
);
assert(
  e.media.inspected > 0 &&
    e.media.photos > 0 &&
    e.media.pdfs > 0 &&
    e.media.inspected === e.media.eligible &&
    e.media.unavailable === 0,
);
if (process.env.VERCEL_ENV === "production" && process.env.CC_AI_HOLD !== "1") {
  const { createRequire } = await import("node:module");
  const config = createRequire(import.meta.url)(
    "@/lib/cc-operator-mail",
  ).operatorMailConfig();
  assert(config.configured, "Unconfigured operator mail");
}
assert.equal(e.coverage, "FULL");
assert.match(e.evaluatedCommit, /^[a-f0-9]{40}$/);
assert.match(e.digest, /^[a-f0-9]{64}$/);
assert.equal(e.calibration, "PASS");
assert.equal(e.threads, e.scores.all.threads);
assert.equal(e.messages, e.scores.all.turns);
assert(
  e.threads >= 156 &&
    e.messages >= 645 &&
    e.scores.clientDesk.turns >= 428 &&
    e.scores.challenges.turns >= 31,
);
const checks = [];
for (const k of [
  "all",
  "applicants",
  "recruitmentHistory",
  "buyers",
  "preStaffBuyers",
  "clientDesk",
  "active",
  "spoken",
  "drafted",
  "challenges",
]) {
  const s = e.scores[k];
  assert(s.turns > 0 && s.threads > 0 && s.critical === 0);
  for (const x of [s.mean, s.byThread]) {
    assert(
      Number.isFinite(x) && x >= 9 && x <= 10,
      k + " needs a new full replay",
    );
    checks.push(x);
  }
}
const { qualified, lowerSales, covered } = await import("./sales20_report.mjs");
assert(covered(e.inventory, e.threads, e.messages));
assert.equal(e.inventory.eligibleFiles, e.media.inspected);
assert(qualified(e.sales));
assert(e.scores.challenges.turns >= 59);
assert(
  e.scores.webReview.turns === e.inventory.website &&
    !e.scores.webReview.critical,
);
checks.push(
  lowerSales(e.sales),
  e.scores.webReview.mean,
  e.scores.webReview.byThread,
);
assert(Math.min(...checks) >= 9);
assert.equal(e.score, Math.min(...checks));
assert.equal(e.scores.challenges.low, 0);
assert(e.scores.all.drafted > 0 && e.scores.all.speak > 0);
if (process.env.VERCEL_ENV === "production" && process.env.CC_AI_HOLD !== "1") {
  assert(
    process.env.OPENAI_WHATSAPP_REPLY_ENABLED === "true" &&
      !!process.env.OPENAI_API_KEY,
    "AI runtime is unavailable",
  );
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
  const key =
    process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  assert(
    base === "https://rsdzfzkgkvzfuuyaoymp.supabase.co" && key,
    "Expected LIMM database",
  );
  const response = await fetch(
    base +
      "/rest/v1/leads?select=company_id,lead_owner,assigned_to,follow_up_date,sales_next_action,bot_paused,updated_at,desk_section,needs_marcus,companies!inner(slug)&companies.slug=eq.limm-works&is_test=is.false&deleted_at=is.null&archived_at=is.null&is_spam=is.false&limit=1",
    {
      headers: { apikey: key, Authorization: "Bearer " + key },
      redirect: "error",
      signal: AbortSignal.timeout(18000),
    },
  );
  assert(
    response.ok && (await response.json()).length === 1,
    "Staff queue could not be verified",
  );
}
console.log(
  "CC_RELEASE PASS",
  e.version,
  e.messages,
  e.score,
  source.slice(0, 12),
);
