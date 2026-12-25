import "server-only";
import { createHash } from "node:crypto";

const address = /^[\w.!#$%&'*+/=?^_{}|~-]+@[\w.-]+\.[a-z]{2,}$/i;
export function operatorMailConfig() {
  const explicit = process.env.HANDOFF_EMAIL_TO?.trim() || "";
  const operator = process.env.RELIABILITY_ALERT_EMAIL_TO?.trim() || "";
  const one = explicit || operator;
  const to = address.test(one) && !/[\r\n,;]/.test(one) ? one : "";
  const from =
    process.env.HANDOFF_EMAIL_FROM?.trim() ||
    "LIMM CRM <onboarding@resend.dev>";
  const validFrom =
    !/[\r\n,;]/.test(from) &&
    address.test(from.match(/<([^<>]+)>$/)?.[1] || from);
  const providerConfigured =
    Boolean(process.env.RESEND_API_KEY?.trim()) && validFrom;
  const enabled = process.env.HANDOFF_EMAIL_ENABLED
    ? process.env.HANDOFF_EMAIL_ENABLED.toLowerCase() === "true"
    : providerConfigured;
  const route = to ? (explicit ? "explicit" : "operator") : "missing";
  const domain = to.split("@")[1] || "";
  return {
    available: true,
    enabled,
    to,
    from,
    toDomain: domain,
    toConfigured: !!to,
    providerConfigured,
    configured: enabled && !!to && providerConfigured,
    maskedTo: to ? to[0] + "***@" + domain : "",
    route,
  };
}

export async function sendOperatorMail(input: {
  eventId: string;
  subject: string;
  body: string;
}) {
  const runtime = operatorMailConfig();
  const fail = (skippedReason: string) => ({
    sent: false,
    providerMessageId: "",
    skippedReason,
  });
  if (!runtime.enabled) return fail("handoff_email_disabled");
  if (!runtime.configured || !input.eventId || /[\r\n]/.test(input.subject))
    return fail("provider_not_configured");
  const key =
    "cc-handoff/" + createHash("sha256").update(input.eventId).digest("hex");
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
      headers: {
        Authorization: "Bearer " + process.env.RESEND_API_KEY,
        "Content-Type": "application/json",
        "Idempotency-Key": key,
      },
      body: JSON.stringify({
        from: runtime.from,
        to: runtime.to,
        subject: input.subject,
        text: input.body,
      }),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const message = String(data?.message || "");
      const reason =
        response.status !== 403
          ? ""
          : /only send testing emails|own email address/i.test(message)
            ? "_recipient"
            : /domain.*verif/i.test(message)
              ? "_domain"
              : /API key|restricted/i.test(message)
                ? "_permissions"
                : "";
      return fail("provider_error_" + response.status + reason);
    }
    if (typeof data?.id !== "string" || !/^[A-Za-z0-9_-]{6,150}$/.test(data.id))
      return fail("provider_receipt_missing");
    return {
      sent: true,
      skippedReason: "",
      providerMessageId: String(data.id),
    };
  } catch (e) {
    return fail(
      e instanceof Error && e.name === "TimeoutError"
        ? "provider_timeout"
        : "provider_request_failed",
    );
  }
}
