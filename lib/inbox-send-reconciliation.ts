import type { LeadMessage } from "@/lib/types";

export const SEND_CONFIRMATION_NOTICE = "Do not resend until WhatsApp confirms the original attempt.";

export function isUncertainSendResult(result: { ok: boolean; errorCode?: string; whatsappStatus?: LeadMessage["whatsappStatus"]; providerMessageId?: string }) {
  return !result.ok && !result.providerMessageId && !result.whatsappStatus &&
    ["send_timeout", "network_error", "response_unconfirmed", "provider_confirmation_pending"].includes(result.errorCode ?? "");
}

function metadataText(message: LeadMessage, key: string) {
  const value = message.metadata?.[key];
  return typeof value === "string" ? value : "";
}

function providerId(message: LeadMessage) {
  return message.providerMessageId || metadataText(message, "metaMessageId") || metadataText(message, "providerMessageId");
}

export function isAwaitingSendConfirmation(message: LeadMessage) {
  return message.direction === "outbound" && message.metadata?.awaitingSendConfirmation === true &&
    !providerId(message) && !message.whatsappStatus;
}

export function looksLikeSameOutboundAttempt(a: LeadMessage, b: LeadMessage) {
  if (a.direction !== "outbound" || b.direction !== "outbound" || a.leadId !== b.leadId) return false;
  const providerA = providerId(a);
  const providerB = providerId(b);
  // Different concrete provider IDs are distinct sends, even when the body matches.
  if (providerA && providerB) return providerA === providerB;
  const tempA = metadataText(a, "clientTempId");
  const tempB = metadataText(b, "clientTempId");
  return Boolean((a.id && a.id === b.id) || (tempA && tempA === tempB));
}

function localMessage(message: LeadMessage) {
  return message.id.startsWith("optimistic-") || message.metadata?.optimistic !== undefined ||
    message.metadata?.clientSendFailed !== undefined;
}

function statusRank(message: LeadMessage) {
  const status = message.whatsappStatus ?? "";
  if (status === "read") return 60;
  if (status === "delivered") return 50;
  if (status === "failed" && providerId(message)) return 45;
  if (status === "sent") return 40;
  if (status === "accepted" || providerId(message)) return 30;
  if (["failed", "blocked", "disabled"].includes(status)) return 20;
  return 10;
}

function preferredMessage(a: LeadMessage, b: LeadMessage) {
  if (localMessage(a) !== localMessage(b)) {
    // The stored server result takes precedence over the optimistic browser
    // state, including definitive provider failure. A local provider ID can
    // still carry more information than a server placeholder.
    const server = localMessage(a) ? b : a;
    const local = localMessage(a) ? a : b;
    if (statusRank(server) >= 20 || !providerId(local)) return server;
    return local;
  }
  return statusRank(b) >= statusRank(a) ? b : a;
}

export function reconcileInboxMessages(messages: LeadMessage[]) {
  const merged: LeadMessage[] = [];
  for (const message of messages) {
    const match = merged.findIndex((prior) => (
      (prior.id === message.id && prior.leadId === message.leadId && prior.direction === message.direction) ||
      looksLikeSameOutboundAttempt(prior, message)
    ));
    if (match < 0) merged.push(message);
    else merged[match] = preferredMessage(merged[match], message);
  }
  return merged.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function isUnresolvedRepeat(messages: LeadMessage[], body: string) {
  return messages.some((message) => isAwaitingSendConfirmation(message) && message.body.trim() === body.trim());
}
