import "server-only";
import type { Lead } from "@/lib/types";

import { getDataMode } from "./data-source";
import { getMockStore } from "./mock-store";
import { getSupabaseAdminClient } from "./supabase-admin";

export type WhatsAppLeadControlState = Pick<Lead,"deskSection" | "deskSectionManualOverride" | "conversationIntent" | "conversationRoute" | "leadEligible" | "intentManualOverride" | "isSpam" | "deletedAt" | "archivedAt" | "intentReasonCodes"> & {
  id: string;
  botPaused: boolean;
  botPausedAt: string | null;
  botPausedBy: string;
  botPauseReason: string;
  needsMarcus: boolean;
};

function mapControlState(row: Record<string, unknown>): WhatsAppLeadControlState {
  return {
    id: String(row.id ?? ""),
    deskSection:row.desk_section as Lead["deskSection"],
    deskSectionManualOverride:row.desk_section_manual_override === true,
    conversationIntent:row.conversation_intent as Lead["conversationIntent"],
    conversationRoute:row.conversation_route as Lead["conversationRoute"],
    leadEligible:row.lead_eligible === true,
    intentManualOverride:row.intent_manual_override as Lead["intentManualOverride"],
    intentReasonCodes:Array.isArray(row.intent_reason_codes) ? row.intent_reason_codes.map(String) : [],
    isSpam:row.is_spam === true,
    deletedAt:row.deleted_at ? String(row.deleted_at) : null,
    archivedAt:row.archived_at ? String(row.archived_at) : null,
    botPaused: Boolean(row.bot_paused),
    botPausedAt: row.bot_paused_at ? String(row.bot_paused_at) : null,
    botPausedBy: String(row.bot_paused_by ?? ""),
    botPauseReason: String(row.bot_pause_reason ?? ""),
    needsMarcus: Boolean(row.needs_marcus)
  };
}

/**
 * Trusted webhook-only read for the final bot/takeover safety decision.
 * Browser and operator reads must continue through the user-scoped RLS client.
 */
export async function getWhatsAppLeadControlState(leadId: string): Promise<WhatsAppLeadControlState | null> {
  if (getDataMode() === "Mock Mode") {
    const lead = getMockStore().leads.find((item) => item.id === leadId);
    return lead ? {
      ...lead,
      botPaused: Boolean(lead.botPaused),
      botPausedAt: lead.botPausedAt ?? null,
      botPausedBy: lead.botPausedBy ?? "",
      botPauseReason: lead.botPauseReason ?? "",
      needsMarcus: Boolean(lead.needsMarcus)
    } : null;
  }

  const admin = getSupabaseAdminClient();
  if (!admin) throw new Error("Trusted WhatsApp lead control client is unavailable.");
  const { data, error } = await admin
    .from("leads")
    .select("id,bot_paused,bot_paused_at,bot_paused_by,bot_pause_reason,needs_marcus,desk_section,desk_section_manual_override,conversation_intent,conversation_route,lead_eligible,intent_manual_override,intent_reason_codes,is_spam,deleted_at,archived_at")
    .eq("id", leadId)
    .maybeSingle();
  if (error) throw new Error(`Trusted WhatsApp lead control read failed: ${error.code || "unknown"}.`);
  return data ? mapControlState(data) : null;
}
