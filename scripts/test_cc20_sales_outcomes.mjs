import assert from "node:assert/strict";
import { createRequire } from "node:module";
import "./cc_replay_runtime.mjs";
import {
  qualified,
  salesReport,
  lowerSales,
  covered,
} from "./sales20_report.mjs";
const { cohorts, winRate, nextReview, closeReview } = createRequire(
  import.meta.url,
)("@/lib/cc-sales-evidence");
let n = 0;
function check(s) {
  assert(s);
  n++;
}
const row = {
  engine: "enquiry-v20.0",
  buyers: 10,
  replied: 5,
  bookings: 3,
  visits: 2,
  quotes: 1,
  wins: 1,
  mature: 6,
  mature_wins: 1,
};
check(cohorts([]).every((r) => r.buyers === 0));
check(cohorts([row])[1].buyers === 0);
check(winRate(row) === "16.7% · 1 of 6");
check(winRate({ ...row, mature: 0, mature_wins: 0 }) === "Awaiting 30 days");
for (const p of [
  null,
  {},
  [row, row],
  [null],
  ...[
    { engine: "unknown" },
    { buyers: 0 },
    { mature_wins: 3 },
    { mature: 0 },
    { visits: 99 },
    { replied: "5" },
    { bookings: -1 },
    { wins: 0.4 },
  ].map((t) => [{ ...row, ...t }]),
])
  check(cohorts(p) === null);
for (const reason of [
  "confirm_timing",
  "visit_check",
  "quote_promise",
  "verify_quote",
  "prepare_quote",
  "quote_followup",
  "check_files",
]) {
  check(closeReview({ reason }) && nextReview({ reason }));
  for (const block of [{ restricted: true }, { result: "handled" }])
    check(
      !closeReview({ reason, ...block }) && !nextReview({ reason, ...block }),
    );
}
check(!closeReview({ commitment: "quote", issuer: true }));
check(!closeReview({ commitment: "timing", broken: true }));
check(nextReview({ issuer: true }).includes("issuer"));
check(
  nextReview({ commitment: "timing" }).includes("availability") ||
    nextReview({ commitment: "timing" }).includes("calendars"),
);
const ratings = Array.from({ length: 10 }, (_, t) => ({
  t,
  sales: { value: 2, initiative: 2, technical: 2, progress: 2 },
}));
const a = salesReport(ratings);
check(qualified(a) && lowerSales(a) === 10);
for (const k of Object.keys(a)) {
  for (const p of [
    { threads: 0 },
    { turns: 9 },
    { mean: 8.9999 },
    { byThread: 8.9 },
    { mean: 11 },
  ]) {
    check(!qualified({ ...a, [k]: { ...a[k], ...p } }));
  }
}
const inv = {
  threads: 158,
  inbound: 649,
  website: 1,
  whatsapp: 195,
  empty: 37,
  outbound: 415,
  eligibleFiles: 26,
};
check(covered(inv, 158, 649));
for (const k of Object.keys(inv)) check(!covered({ ...inv, [k]: 0 }, 158, 649));
console.log("PASS", n, "outcome and release checks");
