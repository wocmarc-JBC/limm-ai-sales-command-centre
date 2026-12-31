// Build-time preflight only. No route invocation, customer reads, writes or sends.
// Meta exposes the actual approved template via GET. Supabase returns only
// the tenant key, schema status, and a scoped aggregate opt-in count.
import {createRequire} from "node:module";
const require=createRequire(import.meta.url);
const base="https://rsdzfzkgkvzfuuyaoymp.supabase.co";
const native=globalThis.fetch;
let phase="configuration";
const allowed=new Set(["leads","lead_messages","whatsapp_auto_template_attempts","whatsapp_followup_consents","whatsapp_blocklist"]);
globalThis.fetch=async(url,init={})=>{
  const u=new URL(url), method=(init.method||"GET").toUpperCase();
  const table=u.pathname.split("/").at(-1);
  const safeMeta=method==="GET" && u.origin==="https://graph.facebook.com" &&
    /^\/v\d+\.\d+\/\d+\/message_templates$/.test(u.pathname);
  const safeRead=u.origin===base && u.pathname==="/rest/v1/"+table &&
    ((method==="GET" && table==="companies" && u.searchParams.get("slug")==="eq.limm-works" &&
      u.searchParams.get("select")==="id") ||
     (method==="HEAD" && allowed.has(table) && u.searchParams.get("company_id")?.startsWith("eq.")));
  if(!safeRead && !safeMeta)throw Error("read_only");
  return native(url,{...init,redirect:"error",signal:AbortSignal.timeout(15000)});
};
try {
  await import("./cc_replay_runtime.mjs");
  const {limmFollowupCompany,FOLLOWUP_LEAD_COLUMNS}=require("@/lib/whatsapp-auto-template-followups");
  const {getMetaFollowupTemplate,FOLLOWUP_TEMPLATE_CATEGORY}=require("@/lib/whatsapp-approved-template-followups");
  const {getWhatsAppRuntime}=require("@/lib/whatsapp-config");
  const {isQaE2EMode}=require("@/lib/qa-e2e-mode");
  const admin=require("@/lib/data/supabase-admin").getSupabaseAdminClient();
  const enabled=process.env.WHATSAPP_TEMPLATE_FOLLOWUPS_AUTO_ENABLED==="true";
  if(!admin || process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/,"")!==base ||
     !process.env.CRON_SECRET || process.env.VERCEL_ENV!=="production" || isQaE2EMode() ||
     process.env.CC_AI_HOLD==="1" || !getWhatsAppRuntime().liveAutoReplyApproved ||
     enabled!==process.argv.includes("--enabled"))throw Error("configuration");
  phase="limm-tenant";
  const company=await limmFollowupCompany(admin);
  const contract={
    leads:FOLLOWUP_LEAD_COLUMNS,
    lead_messages:"id,company_id,lead_id,direction,channel,whatsapp_status,provider_timestamp,provider_message_id,body,metadata,created_at",
    whatsapp_blocklist:"id,company_id,active,lead_id,normalized_phone",
    whatsapp_auto_template_attempts:"attempt_id,company_id,lead_id,inbound_message_id,status,recipient_phone,requested_at,provider_message_id,completed_at,updated_at,reason_code"
  };
  for(const [table,columns] of Object.entries(contract)){
    phase=table;
    const result=await admin.from(table).select(columns,{head:true}).eq("company_id",company).limit(1);
    if(result.error) throw Error("schema");
  }
  phase="permission-register";
  const {count,error}=await admin.from("whatsapp_followup_consents")
    .select("company_id,lead_id,category,status,consented_at,source,evidence,recorded_by",{head:true,count:"exact"})
    .eq("company_id",company).eq("category",FOLLOWUP_TEMPLATE_CATEGORY).eq("status","OPTED_IN").not("consented_at","is",null);
  if(error || !Number.isInteger(count))throw Error("count");
  phase="live-template";
  const template=await getMetaFollowupTemplate();
  if(!template?.approved)throw Error("approval");
  console.log("FOLLOWUP_PREFLIGHT_PASS",JSON.stringify({enabled,registeredOptIns:count,approved:template.name,cron:true,readOnly:true}));
} catch {
  console.error("FOLLOWUP_PREFLIGHT_BLOCKED",phase);
  process.exitCode=1;
}
