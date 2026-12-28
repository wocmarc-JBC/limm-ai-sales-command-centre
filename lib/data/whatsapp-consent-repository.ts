import "server-only";
import type { Lead, LeadMessage } from "@/lib/types";
import {
  CONSENT_VERSION, availableInHistory, consentAskingEnabled, enquiryClient, isWithdrawal, newIntake, preferenceTurn, prompted
} from "@/lib/whatsapp-followup-consent";
import { getDataMode } from "./data-source";
import { getSupabaseAdminClient } from "./supabase-admin";
import { getMockStore } from "./mock-store";
import { createAuditLog } from "./audit-repository";
import { listRecentLeadMessagesForWebhook } from "./lead-messages-repository";

const category = "MARKETING";
const source = "whatsapp_enquiry_reply";
type Status = "OPTED_IN" | "OPTED_OUT";
type Saved = {
  lead_id: string; company_id: string; category: string; status: Status; source: string;
  evidence: string; consented_at: string; updated_at: string; recorded_by: null | string;
};
type Admin = NonNullable<ReturnType<typeof getSupabaseAdminClient>>;

function mockKey(id: string) { return "enquiry-consent:"+id; }
export function mockPreference(id: string) {
  return getMockStore().settings[mockKey(id)] as Saved | undefined;
}

// Resolve tenant from the server-side lead, never from parsed message data.
// Recheck routing without requiring an active bot: handoff can follow the question.
async function context(id: string) {
  if (getDataMode()==="Mock Mode") {
    const lead=getMockStore().leads.find(l=>l.id===id);
    if (!lead) throw new Error("consent_missing_mock_lead");
    return {admin:null, company:"limm-mock", current:mockPreference(id), buyer:enquiryClient(lead)};
  }
  const admin=getSupabaseAdminClient();
  if (!admin) throw new Error("consent_registry_unavailable");
  const {data,error}=await admin.from("leads")
    .select("id,company_id,desk_section,conversation_route,conversation_intent,lead_eligible,is_spam,is_test,deleted_at,archived_at,duplicate_of,project_id,won_date,lost_date,status,sales_stage,companies!inner(slug),whatsapp_followup_consents(lead_id,company_id,category,status,source,consented_at,updated_at)")
    .eq("id",id).eq("companies.slug","limm-works").maybeSingle();
  if (error || !data?.company_id || !Array.isArray(data.whatsapp_followup_consents)) throw new Error("consent_scope_unavailable");
  const current=data.whatsapp_followup_consents.find(r=>r.category===category);
  if (current && (current.company_id!==data.company_id || current.lead_id!==id)) throw new Error("consent_scope_mismatch");
  const buyer = data.desk_section==="client" && data.conversation_route==="sales_lead" &&
    data.conversation_intent==="genuine_new_renovation_lead" && data.lead_eligible===true &&
    !data.is_spam && !data.is_test && !data.deleted_at && !data.archived_at && !data.duplicate_of &&
    !data.project_id && !data.won_date && !data.lost_date &&
    !["won","lost","not suitable"].includes(String(data.status).toLowerCase()) &&
    !["won","lost"].includes(String(data.sales_stage).toLowerCase());
  return {admin,company:String(data.company_id),current,buyer};
}

export function canAskFollowup(lead: Lead, recent: LeadMessage[]) {
  return checkAvailability(lead,recent,"send");
}

// Review can consider a proposed reclassification. It cannot authorize a send.
// The handler must persist that classification and run canAskFollowup again.
export function canReviewIntake(lead: Lead, recent: LeadMessage[]) {
  return checkAvailability(lead,recent,"review");
}

async function checkAvailability(lead: Lead, recent: LeadMessage[], stage: "review" | "send") {
  if (!consentAskingEnabled() || lead.botPaused || lead.intentManualOverride || lead.deskSectionManualOverride ||
      !availableInHistory(recent)) return false;
  if (stage==="send" ? !enquiryClient(lead) : lead.conversationIntent!=="unclear_intent" || !newIntake(recent)) return false;
  try {
    const {admin,company,current,buyer}=await context(lead.id);
    if (current || (stage==="send" && !buyer)) return false;
    const intake = newIntake(recent);
    if (!admin) {
      const rows=getMockStore().leadMessages.filter(m=>m.leadId===lead.id);
      return availableInHistory(rows) && (!intake || newIntake(rows));
    }
    // Include older unanswered prompts and pre-release STOPs beyond planner memory.
    const {data,error}=await admin.from("lead_messages").select("direction,body,ask:metadata->>followupConsentPrompt,capture:metadata->>consentCaptureVersion")
      .eq("company_id",company).eq("lead_id",lead.id).eq("channel","whatsapp").limit(251);
    if (error || !data) throw new Error("consent_history_unavailable");
    return (!intake || data.some(m=>m.direction==="inbound")) && data.length<251 && !data.some(m=>m.direction==="outbound" ? !!m.ask :
      isWithdrawal(String(m.body??"")) || (intake && m.direction==="inbound" && m.capture!==CONSENT_VERSION));
  } catch {
    // Registry outages must not prevent answering the actual project question.
    console.error("whatsapp_consent_ask_suppressed",{reason:"state_unverified"});
    return false;
  }
}

async function persist(admin: Admin | null, row: Saved) {
  if (!admin) {
    const previous=mockPreference(row.lead_id);
    if (!previous || row.status==="OPTED_OUT") getMockStore().settings[mockKey(row.lead_id)]=row;
    return mockPreference(row.lead_id);
  }
  // An affirmative answer can ONLY fill an empty slot. A concurrent opt-out
  // or a documented staff decision wins, even if the webhook is retried.
  const {error}=await admin.from("whatsapp_followup_consents").upsert(row,{
    onConflict:"company_id,lead_id,category", ignoreDuplicates:row.status==="OPTED_IN"
  });
  if (error) throw new Error("consent_save_failed");
  const {data,error:readError}=await admin.from("whatsapp_followup_consents")
    .select("status,source,evidence,consented_at").eq("lead_id",row.lead_id)
    .eq("company_id",row.company_id).eq("category",category).single();
  if (readError || !data) throw new Error("consent_readback_failed");
  return data;
}

export async function recordPreference(answer: LeadMessage, history: LeadMessage[]) {
  const turn=preferenceTurn(answer,history);
  if (!turn) return false;
  if (turn.status==="UNSURE" || turn.status==="AWAITING_DELIVERY") {
    console.info("whatsapp_consent_unchanged",{reason:turn.status});
    return true;
  }
  const id=answer.leadId;
  const {admin,company,current,buyer}=await context(id);
  if (turn.status==="OPTED_IN" && (!buyer || current || !turn.prompt ||
      history.some(m=>m.direction==="inbound" && isWithdrawal(m.body)))) return true;
  if (current?.status==="OPTED_OUT") return true;
  const at=answer.providerTimestamp && Number.isFinite(Date.parse(answer.providerTimestamp))
    ? answer.providerTimestamp : answer.createdAt;
  // An old webhook must not undo a later documented choice.
  if (current?.consented_at && Date.parse(current.consented_at)>Date.parse(at)) return true;
  const evidence=JSON.stringify({
    scope:"LIMM Works WhatsApp renovation enquiry and quotation only",
    question:turn.prompt?.body.split("\n").at(-1),
    promptId:turn.prompt?.id,askedAt:turn.prompt?.createdAt,answerId:answer.id,
    reply:answer.body.slice(0,180),at
  });
  const row:Saved={lead_id:id,company_id:company,category,status:turn.status,source,
    evidence,consented_at:at,updated_at:new Date().toISOString(),recorded_by:null};
  const stored=await persist(admin,row);
  if (row.status==="OPTED_IN" && stored?.status==="OPTED_OUT") return true;
  if (!stored || stored.status!==row.status || stored.evidence!==evidence || stored.source!==source ||
      Date.parse(stored.consented_at)!==Date.parse(at)) throw new Error("consent_save_unverified");
  await createAuditLog({actorType:"system",actorName:"WhatsApp enquiry preferences",
    action:row.status==="OPTED_IN" ? "whatsapp_marketing_optin_recorded" : "whatsapp_marketing_optout_recorded",
    entityType:"lead",entityId:id,summary:"Customer WhatsApp enquiry follow-up preference verified.",
    metadata:{status:row.status,consentSource:source,consentAt:at,promptId:turn.prompt?.id,answerId:answer.id,readBack:true}});
  console.info("whatsapp_consent_saved",{status:row.status,readBack:true});
  return true;
}

// No outbound action is allowed here. The delivery webhook can arrive after
// the answer, or a worker can retry after saving but before recording it.
export async function reconcilePreference(message: LeadMessage) {
  if (message.direction==="outbound" && !prompted(message)) return;
  const recent=await listRecentLeadMessagesForWebhook(message.leadId,32);
  if (message.direction==="inbound") {
    await recordPreference(message,recent);
    return;
  }
  const replies=recent.filter(m=>m.channel==="whatsapp" && m.direction==="inbound" && Date.parse(m.createdAt)>Date.parse(message.createdAt))
    .sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt));
  for (const next of replies) {
    if (preferenceTurn(next,recent)?.prompt?.id===message.id) {
      await recordPreference(next,recent);
      break;
    }
  }
}
