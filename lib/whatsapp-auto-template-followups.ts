import { isWithdrawal, isDeferred } from "@/lib/whatsapp-followup-consent";
import "server-only";

import { mapLeadMessageRow, mapLeadRow } from "@/lib/data/mappers";
import { classifyConversationIntent, WHATSAPP_INTENT_CONTEXT_MESSAGE_LIMIT } from "@/lib/whatsapp-intent-gate";
import { createAuditLog } from "@/lib/data/audit-repository";
import { getSupabaseAdminClient } from "@/lib/data/supabase-admin";
import { saveLeadMessage } from "@/lib/data/lead-messages-repository";
import { beginVerifiedCompletion } from "@/lib/data/verified-completion-repository";
import { getWhatsAppRuntime, getWhatsAppPhoneNumberId, normalizeWhatsAppPhone } from "@/lib/whatsapp-config";
import { isQaE2EMode } from "@/lib/qa-e2e-mode";
import {
  FOLLOWUP_TEMPLATE_BODY,
  FOLLOWUP_TEMPLATE_CATEGORY,
  FOLLOWUP_TEMPLATE_LANGUAGE,
  getMetaFollowupTemplate,
  sendMetaApprovedFollowup
} from "@/lib/whatsapp-approved-template-followups";

const ONE_HOUR_MS = 60 * 60 * 1000;
const MAX_SENDS_PER_RUN = 5;
const MAX_CANDIDATES_PER_RUN = 40;
const STOP_PATTERN = /^\s*(?:stop|unsubscribe|opt\s*out|do\s*not\s*contact(?:\s*me)?|no\s*more\s*messages)\s*[.!]?\s*$/i;

type AutoFollowupResult = {
  enabled: boolean;
  templateApproved: boolean;
  considered: number;
  reserved: number;
  providerAccepted: number;
  failed: number;
  skipped: number;
};

type AdminClient = NonNullable<ReturnType<typeof getSupabaseAdminClient>>;

const consentColumns = "company_id,lead_id,category,status,source,evidence,recorded_by,consented_at";
const manualSources = new Set(["whatsapp_explicit","signed_document","website_form","other_documented"]);

export async function limmFollowupCompany(admin: AdminClient) {
  const {data,error}=await admin.from("companies").select("id").eq("slug","limm-works").single();
  if (error || !data?.id) throw new Error("template_company_unverified");
  return String(data.id);
}

function documented(row: Record<string, unknown>, companyId: string) {
  const at=Date.parse(String(row.consented_at));
  if (row.company_id!==companyId || !row.lead_id || row.status!=="OPTED_IN" ||
      row.category!==FOLLOWUP_TEMPLATE_CATEGORY || !Number.isFinite(at) || at>Date.now() ||
      typeof row.evidence!=="string" || row.evidence.trim().length<12) return false;
  if (manualSources.has(String(row.source))) return !!row.recorded_by;
  if (row.source!=="whatsapp_enquiry_reply") return false;
  try {
    const evidence=JSON.parse(row.evidence);
    return !!(evidence?.answerId && evidence.promptId && evidence.reply && evidence.question &&
      evidence.scope==="LIMM Works WhatsApp renovation enquiry and quotation only" &&
      Date.parse(evidence.at)===at);
  } catch { return false; }
}

function verifiedInbound(row: Record<string,unknown>, companyId: string) {
  const meta=row.metadata as Record<string,unknown> | null;
  const id=String(row.provider_message_id??"").trim();
  return !!id && !id.startsWith("missing-provider-id-") && row.company_id===companyId &&
    row.whatsapp_status==="received" && !meta?.forwarded && !!getWhatsAppPhoneNumberId() &&
    meta?.businessPhoneNumberId===getWhatsAppPhoneNumberId();
}

async function legacyPolicyBlocked(admin: AdminClient, leadId: string, companyId: string) {
  const { data, error } = await admin.rpc("whatsapp_v16_1_policy_block_state", {
    p_lead_id: leadId, p_company_id: companyId
  });
  if (error || !data || typeof data !== "object") {
    throw new Error("legacy_whatsapp_policy_check_failed");
  }
  return data.blocked !== false && data.blocked !== "false";
}

async function isBlocked(admin: AdminClient, leadId: string, companyId: string, phone: string) {
  const { data, error } = await admin.from("whatsapp_blocklist")
    .select("id").eq("company_id", companyId).eq("active", true)
    .or("lead_id.eq." + leadId + ",normalized_phone.eq." + phone).limit(1);
  if (error || !data) throw new Error("whatsapp_blocklist_check_failed");
  return Boolean(data?.length);
}

async function hasStopAfterConsent(admin: AdminClient, companyId: string, leadId: string, consentedAt: string) {
  const { data, error } = await admin.from("lead_messages")
    .select("body").eq("company_id",companyId).eq("lead_id", leadId).eq("channel", "whatsapp")
    .eq("direction", "inbound").gte("created_at", consentedAt)
    .order("created_at", { ascending: false }).limit(250);
  if (error || !data || data.length >= 250) throw new Error("customer_opt_out_check_incomplete");
  return data.some((m) => STOP_PATTERN.test(String(m.body ?? "")) || isWithdrawal(String(m.body ?? "")));
}

export const FOLLOWUP_LEAD_COLUMNS = "id,company_id,phone,duplicate_of,lost_date,conversation_route,conversation_intent,desk_section,desk_section_manual_override,intent_manual_override,project_id,won_date,confirmed_value,quotation_status,lead_eligible,is_spam,is_test,deleted_at,archived_at,bot_paused,needs_marcus,boss_approval_needed,status,sales_stage";
function eligibleLead(lead: Record<string, unknown>) {
  return Boolean(
    lead.conversation_route === "sales_lead" &&
    lead.conversation_intent === "genuine_new_renovation_lead" && lead.desk_section === "client" &&
    lead.lead_eligible === true &&
    !lead.is_spam && !lead.is_test && !lead.deleted_at && !lead.archived_at &&
    !lead.duplicate_of && !lead.lost_date && !lead.won_date && !lead.project_id &&
    !lead.desk_section_manual_override && !lead.intent_manual_override &&
    !lead.bot_paused && !lead.needs_marcus && !lead.boss_approval_needed &&
    !["won", "lost", "archived", "not suitable"].includes(String(lead.status ?? "").toLowerCase()) &&
    !["won", "lost", "archived"].includes(String(lead.sales_stage ?? "").toLowerCase())
  );
}

const INBOUND_EVIDENCE = "id,company_id,lead_id,provider_message_id,whatsapp_status,provider_timestamp,created_at,body,metadata";

// A historical sales label alone is insufficient for an automated follow-up.
// Require inbound evidence of a buyer, and re-evaluate after reservation.
export function verifiedFollowupBuyer(lead: Record<string, unknown>, rows?: Record<string, unknown>[] | null) {
  if (!eligibleLead(lead) || !rows?.length || rows.some(row => row.lead_id !== lead.id)) return false;
  const messages = rows.map(mapLeadMessageRow);
  const latest = messages[0];
  if (!latest.providerTimestamp || isDeferred(latest.body) || isWithdrawal(latest.body)) return false;
  const decision = classifyConversationIntent({
    currentMessageText: latest.body,
    currentMessageType: String(latest.metadata?.messageType ?? "text"),
    recentMessages: messages,
    lead: mapLeadRow(lead)
  });
  return !decision.classificationFailed && decision.leadEligible && decision.deskSection === "client";
}

async function countPriorTemplateFollowup(admin: AdminClient, companyId: string, leadId: string, lastSevenDays: string, currentAttempt?: string) {
  const { data, error } = await admin.from("lead_messages").select("id")
    .eq("company_id",companyId).eq("lead_id", leadId).eq("channel", "whatsapp").eq("direction", "outbound")
    .contains("metadata", { templateSend: true })
    .gte("created_at", lastSevenDays).limit(1);
  if (error || !data) throw new Error("prior_template_lookup_failed");
  if (data.length) return true;
  // The provider may have accepted a previous request before storage failed.
  let query=admin.from("whatsapp_auto_template_attempts").select("attempt_id")
    .eq("company_id",companyId).eq("lead_id",leadId)
    .in("status",["reserved","accepted","unknown"]).gte("requested_at",lastSevenDays);
  if (currentAttempt) query=query.neq("attempt_id",currentAttempt);
  const prior=await query.limit(1);
  if (prior.error || !prior.data) throw new Error("prior_attempt_lookup_failed");
  return prior.data.length>0;
}

/**
 * Scheduled re-engagement is deliberately narrower than Meta policy:
 * - explicit recorded marketing opt-in, no STOP, no spam/vendor/human takeover
 * - newest verified customer inbound is 25-71 hours old
 * - maximum one automatic attempt per inbound and one template per 7 days
 * - no retries after reservation (network ambiguity cannot cause duplicates)
 * - at most 5 sends per 09:15 SGT daily run
 * - totally off unless WHATSAPP_TEMPLATE_FOLLOWUPS_AUTO_ENABLED=true
 */
export async function runAutomaticApprovedTemplateFollowups(): Promise<AutoFollowupResult> {
  const result: AutoFollowupResult = {
    enabled: process.env.WHATSAPP_TEMPLATE_FOLLOWUPS_AUTO_ENABLED === "true" &&
      process.env.VERCEL_ENV==="production" && !isQaE2EMode() &&
      getWhatsAppRuntime().liveAutoReplyApproved && process.env.CC_AI_HOLD!=="1",
    templateApproved: false,
    considered: 0,
    reserved: 0,
    providerAccepted: 0,
    failed: 0,
    skipped: 0
  };
  if (!result.enabled) return result;
  const admin = getSupabaseAdminClient();
  if (!admin) throw new Error("whatsapp_template_followup_admin_unavailable");

  const companyId=await limmFollowupCompany(admin);
  const template = await getMetaFollowupTemplate();
  if (!template?.approved) return result;
  result.templateApproved = true;

  const { data: consents, error: consentsError } = await admin
    .from("whatsapp_followup_consents")
    .select(consentColumns)
    .eq("company_id",companyId)
    .eq("category", FOLLOWUP_TEMPLATE_CATEGORY)
    .eq("status", "OPTED_IN")
    .not("consented_at", "is", null)
    .order("consented_at", { ascending: false })
    .limit(MAX_CANDIDATES_PER_RUN);
  if (consentsError || !consents) throw new Error("whatsapp_template_consent_candidates_unavailable");
  const nowMs = Date.now();
  const lastSevenDays=new Date(nowMs - 7 * 24 * ONE_HOUR_MS).toISOString();
  for (const consent of consents) {
    if (result.reserved >= MAX_SENDS_PER_RUN) break;
    result.considered++;
    const leadId = String(consent.lead_id);
    if (!documented(consent,companyId)) { result.skipped++; continue; }
    try {
      const { data: lead, error: leadError } = await admin.from("leads")
        .select(FOLLOWUP_LEAD_COLUMNS)
        .eq("id", leadId).eq("company_id", companyId).maybeSingle();
      if (leadError || !lead) throw new Error("lead_state_unavailable");
      if (lead.company_id!==companyId || lead.id!==leadId || !eligibleLead(lead)) { result.skipped++; continue; }
      const phone = normalizeWhatsAppPhone(String(lead.phone ?? ""));
      if (!/^\d{8,15}$/.test(phone)) { result.skipped++; continue; }

      const { data: inboundRows, error: inboundError } = await admin.from("lead_messages")
        .select(INBOUND_EVIDENCE).eq("company_id",companyId).eq("lead_id", leadId).eq("channel", "whatsapp")
        .eq("direction", "inbound").not("provider_timestamp", "is", null)
        .order("provider_timestamp", { ascending: false }).limit(WHATSAPP_INTENT_CONTEXT_MESSAGE_LIMIT);
      if (inboundError) throw new Error("last_provider_inbound_unavailable");
      const inbound = inboundRows?.[0];
      if (!inbound?.id || !inbound.provider_timestamp || !verifiedInbound(inbound,companyId) || !verifiedFollowupBuyer(lead, inboundRows)) { result.skipped++; continue; }

      const inboundMs = Date.parse(String(inbound.provider_timestamp));
      if (!Number.isFinite(inboundMs)) { result.skipped++; continue; }
      const hoursSinceInbound = (nowMs - inboundMs) / ONE_HOUR_MS;
      if (hoursSinceInbound < 25 || hoursSinceInbound > 71) { result.skipped++; continue; }

      const consentedAt = String(consent.consented_at);
      if (await hasStopAfterConsent(admin, companyId, leadId, consentedAt) ||
          await isBlocked(admin, leadId, companyId, phone) ||
          await legacyPolicyBlocked(admin, leadId, companyId) ||
          await countPriorTemplateFollowup(admin, companyId, leadId, lastSevenDays)) {
        result.skipped++; continue;
      }

      // Reserve the exact customer inbound once, even across overlapping cron invocations.
      const { data: attempt, error: reserveError } = await admin.from("whatsapp_auto_template_attempts")
        .insert({
          company_id: companyId, lead_id: leadId, inbound_message_id: inbound.id,
          status: "reserved", recipient_phone: phone
        })
        .select("attempt_id").single();
      if (reserveError?.code === "23505") { result.skipped++; continue; }
      if (reserveError || !attempt?.attempt_id) throw new Error("template_attempt_reservation_failed");
      result.reserved++;
      const attemptId = String(attempt.attempt_id);

      try {
        // Reconfirm Meta approval immediately before the one irreversible provider send.
        const currentTemplate = await getMetaFollowupTemplate();
        if (!currentTemplate?.approved || currentTemplate.name!==template.name) {
          await admin.from("whatsapp_auto_template_attempts").update({
            status: "blocked", reason_code: "template_no_longer_approved",
            completed_at: new Date().toISOString(), updated_at: new Date().toISOString()
          }).eq("company_id",companyId).eq("attempt_id", attemptId);
          result.skipped++; continue;
        }

        // Final pre-send read-back, after reserving the one-shot attempt.
        // If the customer has replied, opted out, or a block appeared, cancel.
        const [{ data: finalConsent, error: finalConsentError }, { data: finalInbounds, error: finalInboundError }, {data: currentLead,error: leadCheckError}] = await Promise.all([
          admin.from("whatsapp_followup_consents").select(consentColumns)
            .eq("company_id", companyId).eq("lead_id", leadId)
            .eq("category", FOLLOWUP_TEMPLATE_CATEGORY).maybeSingle(),
          admin.from("lead_messages").select(INBOUND_EVIDENCE).eq("company_id",companyId).eq("lead_id", leadId)
            .eq("channel", "whatsapp").eq("direction", "inbound")
            .order("created_at", { ascending: false }).limit(WHATSAPP_INTENT_CONTEXT_MESSAGE_LIMIT),
          admin.from("leads").select(FOLLOWUP_LEAD_COLUMNS).eq("id",leadId).eq("company_id",companyId).maybeSingle()
        ]);
        if (finalConsentError || finalInboundError) throw new Error("final_pre_send_evidence_failed");
        const age=(Date.now()-inboundMs)/ONE_HOUR_MS;
        const finalAllowed = !leadCheckError && currentLead?.id===leadId && currentLead.company_id===companyId &&
          age>=25 && age<=71 && verifiedFollowupBuyer(currentLead, finalInbounds) &&
          normalizeWhatsAppPhone(String(currentLead.phone ?? ""))===phone && finalConsent?.status === "OPTED_IN" &&
          documented(finalConsent,companyId) && finalConsent.lead_id===leadId &&
          finalConsent.evidence===consent.evidence && finalConsent.source===consent.source &&
          String(finalConsent.consented_at ?? "") === consentedAt &&
          finalInbounds?.[0]?.id === inbound.id && verifiedInbound(finalInbounds[0],companyId) &&
          finalInbounds[0].provider_timestamp===inbound.provider_timestamp &&
          finalInbounds[0].provider_message_id===inbound.provider_message_id &&
          !(await countPriorTemplateFollowup(admin,companyId,leadId,lastSevenDays,attemptId)) &&
          !(await hasStopAfterConsent(admin, companyId, leadId, consentedAt)) &&
          !(await isBlocked(admin, leadId, companyId, phone)) &&
          !(await legacyPolicyBlocked(admin, leadId, companyId));
        if (!finalAllowed) {
          await admin.from("whatsapp_auto_template_attempts").update({
            status: "blocked", reason_code: "final_pre_send_policy_gate",
            completed_at: new Date().toISOString(), updated_at: new Date().toISOString()
          }).eq("company_id",companyId).eq("attempt_id", attemptId);
          result.skipped++; continue;
        }

        const receipt = await beginVerifiedCompletion({
          actionType: "whatsapp_message", entityType: "lead", entityId: leadId, leadId,
          intent: "Send one opted-in, Meta-approved renovation follow-up after the 24-hour reply window.",
          expectedPostcondition: { whatsappStatus: ["sent", "delivered", "read"], providerMessageId: "matching webhook" },
          actorType: "system", actorName: "CC Approved Template Scheduler",
          metadata: { sourceAction: "auto_whatsapp_template_followup", attemptId, templateName: currentTemplate.name }
        });

        const accepted = await sendMetaApprovedFollowup(phone,currentTemplate);
        result.providerAccepted++;
        const recorded=await admin.from("whatsapp_auto_template_attempts").update({
          status: "accepted", provider_message_id: accepted.providerMessageId,
          completed_at: new Date().toISOString(), updated_at: new Date().toISOString()
        }).eq("company_id",companyId).eq("attempt_id",attemptId).eq("status","reserved")
          .select("status,provider_message_id").single();
        if(recorded.error || recorded.data?.status!=="accepted" ||
           recorded.data.provider_message_id!==accepted.providerMessageId) throw new Error("template_acceptance_unverified");

        await saveLeadMessage({
          leadId, direction: "outbound", body: currentTemplate.body || FOLLOWUP_TEMPLATE_BODY,
          providerMessageId: accepted.providerMessageId,
          safeToSend: true, whatsappStatus: "accepted",
          metadata: {
            templateSend: true, automaticTemplateFollowup: true,
            templateName: currentTemplate.name,
            templateLanguage: FOLLOWUP_TEMPLATE_LANGUAGE,
            templateCategory: FOLLOWUP_TEMPLATE_CATEGORY,
            autoTemplateAttemptId: attemptId, metaMessageId: accepted.providerMessageId,
            completionReceiptId: receipt.receiptId, completionStatus: "pending"
          }
        });
        await createAuditLog({
          actorType: "system", actorName: "CC Approved Template Scheduler",
          action: "whatsapp_auto_template_provider_accepted", entityType: "lead", entityId: leadId,
          summary: "Meta accepted one consented, approved follow-up template; delivery remains pending webhook.",
          metadata: { attemptId, templateName: currentTemplate.name }
        });
      } catch {
        // Never automatically retry after an ambiguous Graph request. An unknown
        // provider result may already have reached the customer.
        await admin.from("whatsapp_auto_template_attempts").update({
          status: "unknown", reason_code: "send_or_persistence_unverified",
          completed_at: new Date().toISOString(), updated_at: new Date().toISOString()
        }).eq("company_id",companyId).eq("attempt_id", attemptId).eq("status", "reserved");
        result.failed++;
      }
    } catch {
      // Missing consent/lead/provider evidence fails closed. Never force sends.
      result.failed++;
    }
  }
  return result;
}
