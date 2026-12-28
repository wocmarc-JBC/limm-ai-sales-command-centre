import type { Lead, LeadMessage } from "@/lib/types";

export const CONSENT_VERSION = "limm-enquiry-20261228.1";
export const UPDATES_EN = "For LIMM Works WhatsApp updates on this enquiry and quote, reply YES UPDATES. Reply STOP anytime.";
export const UPDATES_ZH = "如需 LIMM Works 通过 WhatsApp 跟进本次装修咨询和报价，请回复「同意跟进」。随时回复 STOP 可取消。";
export const ASK_EN = "Can LIMM Works follow up here on WhatsApp about your renovation and quote? You can reply STOP anytime.";
export const ASK_ZH = "LIMM Works 可以通过 WhatsApp 跟进您的装修咨询和报价吗？您可以随时回复 STOP。";
export const consentAskingEnabled = () => process.env.WHATSAPP_FOLLOWUP_CONSENT_ENABLED !== "false";

function clean(body: string) {
  return body.normalize("NFKC").toLowerCase().replace(/[’‘]/g,"'").replace(/\s+/g," ").trim()
    .replace(/[.!。]+$/u,"").trim();
}

// A withdrawal has priority even if the client has since been handed to staff.
// Keep the bare STOP command distinct from project talk like "stop work".
export function isDeferred(body:string) {
  return /^(?:please )?(?:contact|message|whatsapp) me later$/.test(clean(body));
}

export function isWithdrawal(body: string) {
  const t = clean(body);
  return /^(?:please |pls )?(?:stop|opt[ -]?out|unsubscribe|cancel follow[ -]?ups?|no more messages|no (?:more )?updates|no (?:more )?follow[ -]?ups?|no longer interested|not interested|leave me alone|no more whatsapp messages)(?:[, ]+(?:please|pls|thanks|thank you|now))?[?]*$/.test(t)
    || /\b(?:do not|don't|dont|never|please stop|pls stop|kindly stop|stop) (?:contact(?:ing)?|messag(?:e|ing)|text(?:ing)?|call(?:ing)?|whatsapp(?:ing)?|follow(?:ing)?[ -]?up|sending (?:me )?(?:messages|updates))\b/.test(t)
    || /\b(?:remove (?:my (?:phone )?number|me from (?:the|your) list)|unsubscribe me|opt me out|no (?:more )?(?:messages|follow[ -]?ups|whatsapp messages)|(?:do not|don't|dont|stop|please stop) (?:send|sending) (?:me )?(?:(?:any|more|any more) )?(?:messages|updates|whatsapps|texts)|(?:please |pls )?stop (?:all )?(?:messages|follow[ -]?ups|notifications))\b/.test(t)
    || /(?:不要|不用|别|停止|请勿)(?:再)?(?:联系|联络|发信息|发消息|发讯息|发短信|跟进|发送|打扰)|^别再发(?:了)?$|^退订$/.test(t);
}

export function enquiryClient(l: Lead) {
  return l.leadEligible === true && l.deskSection === "client" &&
    l.conversationIntent === "genuine_new_renovation_lead" && l.conversationRoute === "sales_lead" &&
    !l.isSpam && !l.isTest && !l.deletedAt && !l.archivedAt && !l.duplicateOf && !l.projectId &&
    !l.wonDate && !l.lostDate && !["won","lost","not suitable"].includes(String(l.status).toLowerCase()) &&
    !["won","lost"].includes(String(l.salesStage).toLowerCase());
}

export function prompted(m: LeadMessage) {
  return m.direction === "outbound" && m.channel === "whatsapp" && !!m.metadata?.followupConsentPrompt;
}

export function availableInHistory(rows: LeadMessage[]) {
  return !rows.some(m => prompted(m) || (m.direction==="inbound" && isWithdrawal(m.body)));
}

// Only inbound messages saved by this release start the new intake flow.
// No cut-off based on a client's clock and no outbound campaign or backfill.
export function newIntake(history: LeadMessage[]) {
  const incoming = history.filter(m => m.channel==="whatsapp" && m.direction==="inbound");
  return incoming.length>0 && incoming.every(m => m.metadata?.consentCaptureVersion===CONSENT_VERSION);
}

export function intakeOffer(lead: Lead, history: LeadMessage[], turn: string[], reply: string) {
  if (!enquiryClient(lead) || lead.botPaused || lead.deskSectionManualOverride || lead.intentManualOverride ||
      history.some(m=>m.direction==="inbound" && m.channel==="whatsapp" && (!m.metadata?.businessPhoneNumberId || m.metadata.forwarded)) ||
      !availableInHistory(history) || !newIntake(history) ||
      turn.some(t=>isWithdrawal(t) || isDeferred(t) ||
        /\b(?:already (?:said|told|sent)|stop|wrong number|unhappy|complain|not interested|no need|do not|don't|later|email only|call only|no whatsapp|no calls|no updates|manager|boss|urgent)\b|\?\?|别再|不要|投诉|稍后|不需要/i.test(t)) ||
      /\b(?:annoyed|sorry|complaint|apologi[sz]e|guarantee|not able to|unable to)\b|抱歉|对不起/i.test(reply)) return "";
  const line = /[\u4e00-\u9fff]/.test(reply) ? UPDATES_ZH : UPDATES_EN;
  return reply.length+2+line.length<=515 ? line : "";
}

// Existing standalone questions use their original, narrower conditions.
// Leave any question the coordinator needs answered alone.
export function followupQuestion(lead: Lead, history: LeadMessage[], inbound: string, intent: string, reply: string) {
  if (!enquiryClient(lead) || lead.botPaused || !availableInHistory(history) ||
      !["quotation_request","serious_project_enquiry","general_enquiry","media_received","price_question"].includes(intent) ||
      !reply || reply.length>235 || /[?？]|\n\n|\b(?:annoyed|sorry|complaint|apologi[sz]e|guarantee|not able to|unable to|follow up)\b/i.test(reply) ||
      !/\b(?:review|quotation|quote)\b|审核|报价|查看/i.test(reply) ||
      /\b(?:already (?:said|told|sent)|stop|wrong number|unhappy|complain|not interested|no need|do not|don't|later|email only|call only|no whatsapp|no calls|manager|boss|urgent)\b|\?\?|别再|不要|投诉/i.test(inbound)) return "";
  return /[\u4e00-\u9fff]/.test(inbound+reply) ? ASK_ZH : ASK_EN;
}

type Turn = {
  status: "OPTED_OUT" | "OPTED_IN" | "UNSURE" | "AWAITING_DELIVERY";
  answer: LeadMessage;
  prompt?: LeadMessage;
};

const yes = /^(?:yes(?:[, ]+(?:please(?: do| follow up)?|pls|can|sure|thanks|thank you|you can|you may|go ahead))?|sure(?:[, ]+(?:please do|go ahead))?|can|please (?:do|follow up)|you (?:can|may) (?:follow up|whatsapp me)|可以(?:的|跟进|联系我)?|同意|好[, ]*可以)$/;
const no = /^(?:no(?:[, ]+(?:thanks|thank you|need|please|please don't|don't|need thanks))?|nope|please don't|don't|do not|not interested|不可以|不要|不同意|不用了?|不需要)$/;
const ambiguous = /^(?:ok(?:ay)?(?:[, ]+(?:thanks|thank you))?|alright|noted|maybe(?: later)?|not now|later|👍\uFE0F?|好[的吧]?|thanks|thank you)$/u;

export function isUpdatesKeyword(body: string) {
  const text=clean(body);
  return text==="yes updates" || text==="同意跟进";
}

export function preferenceTurn(answer: LeadMessage, history: LeadMessage[]): Turn | null {
  const meta=answer.metadata;
  if (answer.direction!=="inbound" || answer.channel!=="whatsapp" || !answer.providerMessageId ||
      answer.providerMessageId.startsWith("missing-provider-id-") || answer.whatsappStatus!=="received") return null;
  if (meta?.forwarded === true) return null;
  if (isWithdrawal(answer.body)) return {status:"OPTED_OUT",answer};
  if (meta?.messageType!=="text" || meta.followupChoice) return null;
  const text=clean(answer.body);
  const requested = isUpdatesKeyword(text);
  if (!requested && !yes.test(text) && !no.test(text) && !ambiguous.test(text)) return null;
  const rows=history.filter(m => m.channel==="whatsapp" && m.leadId===answer.leadId)
    .sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));
  const index=rows.findIndex(m=>m.id===answer.id);
  if (index<0) return null;
  let prompt=rows[index+1];
  if (requested) {
    // Allow a separate project answer before the keyword. Never cross a
    // handoff, withdrawal, different business number or another prompt.
    if (!meta.businessPhoneNumberId) return null;
    for (const row of rows.slice(index+1)) {
      if (row.metadata?.businessPhoneNumberId!==meta.businessPhoneNumberId) return null;
      if (prompted(row)) { prompt=row; break; }
      if (row.direction!=="inbound" || isWithdrawal(row.body) || isDeferred(row.body)) return null;
    }
  }
  if (index>=0 && prompt?.direction==="outbound" && prompt.metadata?.templateSend===true &&
      prompt.metadata.templateCategory==="MARKETING" && no.test(text) &&
      (!meta.quotedProviderMessageId || meta.quotedProviderMessageId===prompt.providerMessageId))
    return {status:"OPTED_OUT",answer,prompt};
  if (!prompt || !prompted(prompt) || !prompt.safeToSend || !prompt.providerMessageId ||
      prompt.providerMessageId.startsWith("missing-provider-id-") || prompt.metadata?.aiGeneratedReply!==true ||
      (requested
        ? prompt.metadata.followupConsentPrompt!==CONSENT_VERSION ||
          ![UPDATES_EN,UPDATES_ZH].some(q=>prompt.body.endsWith("\n\n"+q))
        : !["limm-enquiry-20261225.1","limm-enquiry-20261225.2",CONSENT_VERSION].includes(String(prompt.metadata.followupConsentPrompt)) ||
          ![ASK_EN,ASK_ZH].some(q=>prompt.body.endsWith(q)) || (prompt.body.match(/[?？]/g)??[]).length!==1) ||
      !["accepted","sent","delivered","read"].includes(prompt.whatsappStatus??"") ||
      (meta.quotedProviderMessageId && meta.quotedProviderMessageId!==prompt.providerMessageId) ||
      (meta.businessPhoneNumberId && prompt.metadata.businessPhoneNumberId && meta.businessPhoneNumberId!==prompt.metadata.businessPhoneNumberId)) return null;
  const asked=Date.parse(prompt.createdAt), received=Date.parse(answer.createdAt);
  const sent=Date.parse(answer.providerTimestamp??"");
  if (!(received>asked && received-asked<=86400000 && sent>asked && sent<=received+60000 && sent-asked<=86400000) ||
      rows.some(m=>m.id!==answer.id && m.id!==prompt.id && [asked,received].includes(Date.parse(m.createdAt)))) return null;
  if (no.test(text)) return {status:"OPTED_OUT",answer,prompt};
  if (ambiguous.test(text)) return {status:"UNSURE",answer,prompt};
  if (meta.quotedProviderMessageId!==prompt.providerMessageId && !["delivered","read"].includes(prompt.whatsappStatus??""))
    return {status:"AWAITING_DELIVERY",answer,prompt};
  return {status:"OPTED_IN",answer,prompt};
}

// Pure health probes. No customer data, credentials, storage or send adapters.
export function consentChecks() {
  const question: LeadMessage={
    id:"q",leadId:"check",providerMessageId:"check-q",direction:"outbound",channel:"whatsapp",
    body:"Thanks for the details.\n\n"+ASK_EN,createdAt:"2026-01-01T01:00:00Z",safeToSend:true,
    whatsappStatus:"read",metadata:{aiGeneratedReply:true,followupConsentPrompt:CONSENT_VERSION,businessPhoneNumberId:"test"}
  };
  const reply: LeadMessage={
    id:"a",leadId:"check",providerMessageId:"check-a",direction:"inbound",channel:"whatsapp",
    body:"Yes",createdAt:"2026-01-01T01:01:01Z",providerTimestamp:"2026-01-01T01:01:00Z",
    safeToSend:false,whatsappStatus:"received",metadata:{messageType:"text",businessPhoneNumberId:"test"}
  };
  const result=(body:string, changes:Partial<LeadMessage>={})=>
    preferenceTurn({...reply,body},[reply,{...question,...changes}])?.status;
  const mixed={body:"Do you have a plan?\n\n"+UPDATES_EN};
  const checks=[result("YES UPDATES",mixed)==="OPTED_IN",!result("Yes",mixed),!result("No",mixed),
    result("同意跟进",{body:"有平面图吗？\n\n"+UPDATES_ZH})==="OPTED_IN",
    result("STOP",mixed)==="OPTED_OUT",!result("YES UPDATES",{...mixed,whatsappStatus:"failed"}),
    result("Yes")==="OPTED_IN",result("可以")==="OPTED_IN",result("No thanks")==="OPTED_OUT",
    result("STOP")==="OPTED_OUT",result("OK")==="UNSURE",!result("Yes?",{}),
    !result("Yes",{body:"Are you free tomorrow?"}),!result("Yes",{whatsappStatus:"failed"}),
    result("Yes",{whatsappStatus:"accepted"})==="AWAITING_DELIVERY",!availableInHistory([question])];
  return {passed:checks.filter(Boolean).length,total:checks.length};
}
