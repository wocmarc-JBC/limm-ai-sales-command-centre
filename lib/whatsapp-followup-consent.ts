import type { Lead, LeadMessage } from "@/lib/types";

export const CONSENT_VERSION = "limm-enquiry-20261225.2";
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
  return /^(?:please |pls )?(?:stop|opt[ -]?out|unsubscribe|cancel follow[ -]?ups?|no more messages|no (?:more )?follow[ -]?ups?|no longer interested|not interested|leave me alone|no more whatsapp messages)(?:[, ]+(?:please|pls|thanks|thank you|now))?[?]*$/.test(t)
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

// Called by the sole planner before duplicate, safety and service-window checks.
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

export function preferenceTurn(answer: LeadMessage, history: LeadMessage[]): Turn | null {
  const meta=answer.metadata;
  if (answer.direction!=="inbound" || answer.channel!=="whatsapp" || !answer.providerMessageId ||
      answer.providerMessageId.startsWith("missing-provider-id-") || answer.whatsappStatus!=="received") return null;
  if (meta?.forwarded === true) return null;
  if (isWithdrawal(answer.body)) return {status:"OPTED_OUT",answer};
  if (meta?.messageType!=="text" || meta.followupChoice) return null;
  const text=clean(answer.body);
  if (!yes.test(text) && !no.test(text) && !ambiguous.test(text)) return null;
  const rows=history.filter(m => m.channel==="whatsapp" && m.leadId===answer.leadId)
    .sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));
  const index=rows.findIndex(m=>m.id===answer.id);
  const prompt=rows[index+1];
  if (index>=0 && prompt?.direction==="outbound" && prompt.metadata?.templateSend===true &&
      prompt.metadata.templateCategory==="MARKETING" && no.test(text) &&
      (!meta.quotedProviderMessageId || meta.quotedProviderMessageId===prompt.providerMessageId))
    return {status:"OPTED_OUT",answer,prompt};
  if (index<0 || !prompt || !prompted(prompt) || !prompt.safeToSend || !prompt.providerMessageId ||
      !["limm-enquiry-20261225.1",CONSENT_VERSION].includes(String(prompt.metadata?.followupConsentPrompt)) || prompt.metadata.aiGeneratedReply!==true ||
      ![ASK_EN,ASK_ZH].some(q=>prompt.body.endsWith(q)) || (prompt.body.match(/[?？]/g)??[]).length!==1 ||
      !["accepted","sent","delivered","read"].includes(prompt.whatsappStatus??"") ||
      (meta.quotedProviderMessageId && meta.quotedProviderMessageId!==prompt.providerMessageId) ||
      (meta.businessPhoneNumberId && prompt.metadata.businessPhoneNumberId && meta.businessPhoneNumberId!==prompt.metadata.businessPhoneNumberId)) return null;
  const asked=Date.parse(prompt.createdAt), received=Date.parse(answer.createdAt);
  const sent=Date.parse(answer.providerTimestamp??"");
  if (!(received>asked && sent>asked && sent<=received+60000 && sent-asked<=86400000) ||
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
    whatsappStatus:"read",metadata:{aiGeneratedReply:true,followupConsentPrompt:CONSENT_VERSION}
  };
  const reply: LeadMessage={
    id:"a",leadId:"check",providerMessageId:"check-a",direction:"inbound",channel:"whatsapp",
    body:"Yes",createdAt:"2026-01-01T01:01:01Z",providerTimestamp:"2026-01-01T01:01:00Z",
    safeToSend:false,whatsappStatus:"received",metadata:{messageType:"text"}
  };
  const result=(body:string, changes:Partial<LeadMessage>={})=>
    preferenceTurn({...reply,body},[reply,{...question,...changes}])?.status;
  const checks=[result("Yes")==="OPTED_IN",result("可以")==="OPTED_IN",result("No thanks")==="OPTED_OUT",
    result("STOP")==="OPTED_OUT",result("OK")==="UNSURE",!result("Yes?",{}),
    !result("Yes",{body:"Are you free tomorrow?"}),!result("Yes",{whatsappStatus:"failed"}),
    result("Yes",{whatsappStatus:"accepted"})==="AWAITING_DELIVERY",!availableInHistory([question])];
  return {passed:checks.filter(Boolean).length,total:checks.length};
}
