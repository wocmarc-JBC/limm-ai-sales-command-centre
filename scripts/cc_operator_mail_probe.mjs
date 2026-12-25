// Explicit one-off owner probe. Never executed by the application, cron, or standard test suite.
import "./cc_replay_runtime.mjs";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
const { operatorMailConfig, sendOperatorMail } = createRequire(import.meta.url)(
  "@/lib/cc-operator-mail",
);
const config = operatorMailConfig();
const [digest, label] = process.argv.slice(2);
const fingerprint = createHash("sha256")
  .update(config.to.toLowerCase())
  .digest("hex");
const allowed =
  config.configured &&
  process.env.VERCEL_ENV === "production" &&
  /^[A-Z0-9-]{9,32}$/.test(label || "") &&
  fingerprint === digest;
console.log(
  "CC_MAIL_PREFLIGHT",
  config.route,
  config.configured,
  config.from.includes("@resend.dev") ? "default_sender" : "custom_sender",
  allowed ? "MATCH" : "BLOCK",
);
if (!allowed) process.exit(1);
const result = await sendOperatorMail({
  eventId: "internal-qa-" + label,
  subject: "LIMM CC delivery check " + label,
  body: "Marcus, this is a one-time check of the CC handoff email. No customer was contacted and no lead was changed. No action is needed.",
});
console.log(
  "CC_MAIL_RESULT",
  result.sent ? "ACCEPTED" : result.skippedReason,
  !!result.providerMessageId,
);
if (!result.sent) process.exit(1);
