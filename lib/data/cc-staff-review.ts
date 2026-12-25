import "server-only";
import type { Lead } from "@/lib/types";
import { getMockStore } from "./mock-store";
import { getDataMode } from "./data-source";
import { getSupabaseAdminClient } from "./supabase-admin";
import { createAuditLog } from "./audit-repository";

// A notification is best effort. The staff queue is the durable source of truth.
// Never replace an existing operator, due date, manual pause or promised next step.
export async function flagEnquiryForStaff(
  lead: Lead,
  reason: string,
  at: string,
  pause = false,
) {
  if (
    lead.isSpam ||
    lead.isTest ||
    lead.deletedAt ||
    lead.archivedAt ||
    !["client", "review"].includes(lead.deskSection || "")
  )
    return;
  const atMs = Date.parse(at) || Date.now();
  const due = new Date(atMs + 8 * 3600000).toISOString().slice(0, 10);
  const owner = "Marcus";
  const mock = getDataMode() === "Mock Mode";
  let verified = false;
  if (mock) {
    const item = getMockStore().leads.find((m) => m.id === lead.id);
    if (item) {
      item.needsMarcus = true;
      item.leadOwner ||= item.assignedTo || owner;
      item.followUpDate ||= due;
      item.salesNextAction ||= reason;
      if (pause && !item.botPaused) {
        item.botPaused = true;
        item.botPauseReason = reason;
        item.botPausedAt = new Date().toISOString();
      }
      verified = !!(
        item.needsMarcus &&
        item.leadOwner &&
        item.followUpDate &&
        (!pause || item.botPaused)
      );
    }
  } else {
    const db = getSupabaseAdminClient();
    if (!db) throw Error("review_store_unavailable");
    for (let n = 0; n < 2 && !verified; n++) {
      const { data: row, error } = await db
        .from("leads")
        .select(
          "company_id,lead_owner,assigned_to,follow_up_date,sales_next_action,bot_paused,updated_at,desk_section,companies!inner(slug)",
        )
        .eq("companies.slug", "limm-works")
        .eq("id", lead.id)
        .eq("is_test", false)
        .eq("is_spam", false)
        .is("deleted_at", null)
        .is("archived_at", null)
        .maybeSingle();
      if (
        error ||
        !row?.company_id ||
        !["client", "review"].includes(row.desk_section)
      )
        throw Error("review_scope_changed");
      const patch = {
        needs_marcus: true,
        lead_owner: row.lead_owner || row.assigned_to || owner,
        follow_up_date: row.follow_up_date || due,
        sales_next_action: row.sales_next_action || reason,
        updated_at: new Date().toISOString(),
        ...(pause && !row.bot_paused
          ? {
              bot_paused: true,
              bot_paused_at: new Date().toISOString(),
              bot_pause_reason: reason,
              bot_paused_by: "WhatsApp staff review",
            }
          : {}),
      };
      const saved = await db
        .from("leads")
        .update(patch)
        .eq("id", lead.id)
        .eq("company_id", row.company_id)
        .eq("updated_at", row.updated_at)
        .select("id")
        .maybeSingle();
      if (saved.error) throw Error("review_write_failed");
      if (!saved.data) continue;
      const after = await db
        .from("leads")
        .select("needs_marcus,lead_owner,follow_up_date,bot_paused")
        .eq("id", lead.id)
        .eq("company_id", row.company_id)
        .single();
      verified =
        !after.error &&
        Boolean(
          after.data?.needs_marcus &&
            after.data.lead_owner &&
            after.data.follow_up_date &&
            (!pause || after.data.bot_paused),
        );
    }
  }
  if (!verified) throw Error("review_readback_failed");
  await createAuditLog({
    actorType: "system",
    actorName: "LIMM WhatsApp",
    entityType: "lead",
    entityId: lead.id,
    action: "cc_staff_review_verified",
    summary: "Staff attention, owner and follow-up date verified.",
    metadata: { reason, pause, readBack: true },
  });
}
