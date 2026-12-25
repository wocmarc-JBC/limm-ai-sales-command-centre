import "./cc_replay_runtime.mjs";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
const require = createRequire(import.meta.url);
const {
  operatorMailConfig,
  sendOperatorMail,
} = require("@/lib/cc-operator-mail");
for (const k of [
  "RESEND_API_KEY",
  "HANDOFF_EMAIL_ENABLED",
  "HANDOFF_EMAIL_TO",
  "HANDOFF_EMAIL_FROM",
  "RELIABILITY_ALERT_EMAIL_TO",
])
  delete process.env[k];
let hits = 0;
globalThis.fetch = async () => {
  hits++;
  throw Error("unexpected");
};
const input = {
  eventId: "event-01",
  subject: "Test-only subject",
  body: "Synthetic body",
};
assert(!operatorMailConfig().configured);
Object.assign(process.env, {
  RESEND_API_KEY: "fixture",
  RELIABILITY_ALERT_EMAIL_TO: "operator@example.test",
});
assert.equal(operatorMailConfig().to, "operator@example.test");
assert.equal(operatorMailConfig().route, "operator");
process.env.HANDOFF_EMAIL_TO = "first@example.test,other@example.test";
assert(!(await sendOperatorMail(input)).sent);
process.env.HANDOFF_EMAIL_TO = "one@example.test";
assert.equal(operatorMailConfig().to, "one@example.test");
process.env.HANDOFF_EMAIL_ENABLED = "false";
assert(!(await sendOperatorMail(input)).sent);
delete process.env.HANDOFF_EMAIL_ENABLED;
assert(!(await sendOperatorMail({ ...input, eventId: "" })).sent);
assert.equal(hits, 0);
let status = 403,
  payload = {
    message:
      "You can only send testing emails to your own email address (PRIVATE)",
  };
const keys = [];
globalThis.fetch = async (url, o) => {
  hits++;
  assert.equal(url, "https://api.resend.com/emails");
  assert.equal(o.redirect, "error");
  keys.push(o.headers["Idempotency-Key"]);
  const packet = JSON.parse(o.body);
  assert.equal(packet.to, "one@example.test");
  return Response.json(payload, { status });
};
const err = await sendOperatorMail(input);
assert(!err.sent && !JSON.stringify(err).includes("PRIVATE"));
assert.equal(err.skippedReason, "provider_error_403_recipient");
status = 200;
payload = {};
assert(!(await sendOperatorMail(input)).sent);
payload = { id: "provider-receipt" };
assert((await sendOperatorMail(input)).sent);
assert(keys[0] && new Set(keys).size === 1);
await sendOperatorMail({ ...input, eventId: "event-02" });
assert.notEqual(keys[3], keys[0]);
console.log(
  "PASS owner-only alerts, receipt validation, deduplication, refusal details and disabled route",
);
