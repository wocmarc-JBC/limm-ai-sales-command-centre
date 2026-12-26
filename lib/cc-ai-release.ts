import "server-only";
import { APPLICANT_POLICY } from "./whatsapp-applicant";
import { getDataMode } from "./data/data-source";
import proof from "./cc-ai-evidence.json";
import { CC_AI_VERSION } from "./cc-ai-contract";
import { AUTHOR, REVIEWER } from "./cc-ai-provider";
import { getOpenAiWhatsAppReplyRuntime } from "./openai-whatsapp-config";
export function enquiryRelease() {
  const config = getOpenAiWhatsAppReplyRuntime();
  const approved =
    proof.approved &&
    proof.version === CC_AI_VERSION &&
    proof.score >= 9 &&
    proof.threads >= 156 &&
    proof.messages >= 645 &&
    proof.critical === 0 &&
    /^[a-f0-9]{64}$/.test(proof.digest);
  const selected =
    process.env.VERCEL_ENV === "production" &&
    getDataMode() === "Supabase Mode";
  const ready =
    approved &&
    selected &&
    config.canCallOpenAi &&
    process.env.CC_AI_HOLD !== "1";
  return {
    selected,
    approved,
    ready,
    version: CC_AI_VERSION,
    applicantPolicy: APPLICANT_POLICY,
    author: AUTHOR,
    reviewer: REVIEWER,
    score: proof.score,
    threads: proof.threads,
    messages: proof.messages,
    mode: selected ? (ready ? "reviewed_ai" : "staff_hold") : "legacy",
    proof: proof.digest.slice(0, 12),
  };
}
