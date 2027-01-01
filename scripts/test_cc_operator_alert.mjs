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
const admin = require("@/lib/data/supabase-admin");
const { processWhatsAppHandoffEmail } = require("@/lib/handoff-email");
let good = true,
  reserve = true,
  saved = null,
  altered = false,
  missingId = false,
  calls = 0;
admin.getSupabaseAdminClient = () => ({
  async rpc(name, args) {
    if (name.startsWith("reserve_human_handoff")) {
      assert.equal(args.p_lead_id, "local");
      return {
        data: [
          { reserved: reserve, event_id: missingId ? "" : "reservation-01" },
        ],
      };
    }
    assert.equal(name, "complete_human_handoff");
    saved = {
      lead_id: "local",
      status: args.p_status,
      provider: args.p_provider,
      provider_message_id: args.p_provider_message_id,
      error_code: args.p_error_code,
    };
    return { data: good };
  },
  from(table) {
    assert.equal(table, "human_handoff_events");
    return {
      select() {
        return this;
      },
      eq(k, v) {
        assert.equal(v, k === "id" ? "reservation-01" : "local");
        return this;
      },
      async single() {
        return { data: altered ? { ...saved, lead_id: "other" } : saved };
      },
    };
  },
});
delete process.env.HANDOFF_EMAIL_TO;
globalThis.fetch = async (url, opts) => {
  calls++;
  const packet = JSON.parse(opts.body);
  assert.equal(packet.to, "operator@example.test");
  assert(!opts.body.includes("PRIVATE"));
  assert.match(packet.text, /inbox\?lead=local/);
  assert.doesNotMatch(packet.subject, /^URGENT/);
  assert.doesNotMatch(packet.text, /conversation now/);
  return Response.json(payload, { status });
};
const action = () =>
  processWhatsAppHandoffEmail({
    lead: { id: "local", clientName: "PRIVATE" },
    phone: "PRIVATE",
    latestMessage: "PRIVATE",
    botReply: "PRIVATE",
    traceId: "PRIVATE",
    recentMessages: [],
    decision: {
      blackBoxTrace: { urgentTransfer: true },
      intent: "call_request",
      shouldReply: false,
    },
  });
let result = await action();
assert(
  result.sent &&
    result.pauseApplied &&
    result.trace.handoffProviderAccepted &&
    !result.trace.handoffDeliveryVerified,
);
assert.equal(saved.status, "sent");
assert.equal(saved.provider_message_id, "provider-receipt");
reserve = false;
assert((await action()).cooldownApplied);
assert.equal(calls, 1);
reserve = true;
missingId = true;
await assert.rejects(action, /reservation/);
assert.equal(calls, 1);
missingId = false;
status = 403;
payload = {};
assert(!(await action()).sent);
assert.equal(saved.status, "delivery_failed");
assert.equal(saved.error_code, "provider_error_403");
good = false;
await assert.rejects(action, /persist/);
good = true;
altered = true;
await assert.rejects(action, /verified/);
altered = false;
process.env.HANDOFF_EMAIL_ENABLED = "false";
assert(!(await action()).sent);
assert.equal(saved.status, "disabled");
console.log(
  "PASS complete operator email path including failed writes, read-back, cooling down, privacy and holds",
);

// A real vendor-style listing must not reserve or trigger an operator email,
// even when a stale AI transfer trace says quotation / appointment.
const priorCalls = calls;
const promo = await processWhatsAppHandoffEmail({
  lead: { id:"local", botPaused:true }, phone:"PRIVATE", traceId:"PRIVATE",
  latestMessage:"We offer LIMM Works a free listing, homeowner enquiries and a business profile. Claim your studio profile.", recentMessages:[],
  decision:{ blackBoxTrace:{urgentTransfer:true}, intent:"quotation_request", shouldReply:false, conversationIntent:"genuine_new_renovation_lead" }, botReply:""
});
assert.equal(promo.triggered,false);
assert.equal(promo.sent,false);
assert.equal(promo.botContinues,false);
assert.equal(calls,priorCalls);
console.log("PASS promotional handoff skips reservation/email and retains manual pause");
