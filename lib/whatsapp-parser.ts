import { OPTIONS } from "./whatsapp-followup-options";
export type ParsedWhatsAppMessage = {
  followupChoice?: string;
  senderPhone: string;
  providerMessageId: string;
  timestamp: string | null;
  text: string;
  type: string;
  caption: string;
  filename: string;
  mimeType: string;
  mediaId: string;
  isVoiceMessage: boolean;
  contactName: string;
  businessPhoneNumberId: string;
  quotedProviderMessageId?: string;
  forwarded?: boolean;
};

export type ParsedWhatsAppStatus = {
  providerMessageId: string;
  status: "sent" | "delivered" | "read" | "failed" | "deleted";
  timestamp: string | null;
  recipientPhone: string;
  errorCode: string;
  errorTitle: string;
  metadata: Record<string, unknown>;
};

function parseProviderTimestamp(timestamp: unknown) {
  if (timestamp === null || timestamp === undefined || timestamp === "") return null;
  const seconds = Number(timestamp);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;

  const date = new Date(seconds * 1000);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export function parseWhatsAppInbound(payload: any): ParsedWhatsAppMessage[] {
  const parsed: ParsedWhatsAppMessage[] = [];
  const entries = Array.isArray(payload?.entry) ? payload.entry : [];

  for (const entry of entries) {
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];
    for (const change of changes) {
      const value = change?.value ?? {};
      const contacts = Array.isArray(value.contacts) ? value.contacts : [];
      const messages = Array.isArray(value.messages) ? value.messages : [];
      for (const message of messages) {
        const senderPhone = String(message?.from ?? "");
        const providerMessageId = String(message?.id ?? "");
        const type = String(message?.type ?? "");
        const media = message?.[type] && typeof message?.[type] === "object" ? message[type] : {};
        const caption = String(media?.caption ?? "").trim();
        const filename = String(media?.filename ?? "").trim();
        const mimeType = String(media?.mime_type ?? "").trim();
        const mediaId = String(media?.id ?? "").trim();
        // Only convert exact buttons on our own follow-up template. An unrelated
        // business button is never a positive consent response.
        const choice = type==="button" && message?.context?.id
          ? OPTIONS.find(b=>b.payload===message?.button?.payload && b.text===message?.button?.text)
          : undefined;
        const text = choice?.text ?? (type === "text" ? String(message?.text?.body ?? "").trim() : caption);
        const contact = contacts.find((item: any) => String(item?.wa_id ?? "") === senderPhone) ?? contacts[0] ?? {};
        parsed.push({
          senderPhone,
          providerMessageId,
          timestamp: parseProviderTimestamp(message?.timestamp),
          text,
          type: choice ? "text" : type,
          ...(choice ? {followupChoice:choice.payload} : {}),
          caption,
          filename,
          mimeType,
          mediaId,
          isVoiceMessage: type === "voice" || (type === "audio" && Boolean(message?.audio?.voice)),
          contactName: String(contact?.profile?.name ?? ""),
          ...(message?.context?.id ? { quotedProviderMessageId: String(message.context.id) } : {}),
          ...(message?.context?.forwarded || message?.context?.frequently_forwarded ? {forwarded:true} : {}),
          businessPhoneNumberId: String(value?.metadata?.phone_number_id ?? "")
        });
      }
    }
  }

  return parsed;
}

export function parseWhatsAppStatuses(payload: any): ParsedWhatsAppStatus[] {
  const parsed: ParsedWhatsAppStatus[] = [];
  for (const entry of Array.isArray(payload?.entry) ? payload.entry : []) {
    for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
      for (const status of Array.isArray(change?.value?.statuses) ? change.value.statuses : []) {
        const value = String(status?.status ?? "");
        if (!["sent", "delivered", "read", "failed", "deleted"].includes(value)) continue;
        const error = Array.isArray(status?.errors) ? status.errors[0] : undefined;
        parsed.push({
          providerMessageId: String(status?.id ?? ""),
          status: value as ParsedWhatsAppStatus["status"],
          timestamp: parseProviderTimestamp(status?.timestamp),
          recipientPhone: String(status?.recipient_id ?? ""),
          errorCode: String(error?.code ?? ""),
          errorTitle: String(error?.title ?? error?.message ?? "").slice(0, 300),
          metadata: {
            conversationId: String(status?.conversation?.id ?? ""),
            pricingModel: String(status?.pricing?.pricing_model ?? ""),
            category: String(status?.pricing?.category ?? "")
          }
        });
      }
    }
  }
  return parsed.filter((status) => status.providerMessageId);
}
