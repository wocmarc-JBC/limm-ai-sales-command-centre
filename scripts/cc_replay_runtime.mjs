import fs from "node:fs";
import path from "node:path";
import Module from "node:module";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const ts = require("typescript");
const originalResolveFilename = Module._resolveFilename;
Module._resolveFilename = function resolveAlias(
  request,
  parent,
  isMain,
  options,
) {
  if (request.startsWith("@/")) {
    const target = path.join(ROOT, request.slice(2));
    if (fs.existsSync(target)) return target;
    if (fs.existsSync(`${target}.ts`)) return `${target}.ts`;
    if (fs.existsSync(`${target}.tsx`)) return `${target}.tsx`;
  }
  return originalResolveFilename.call(this, request, parent, isMain, options);
};
require.extensions[".ts"] = function compileTs(module, filename) {
  const output = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
      jsx: ts.JsxEmit.ReactJSX,
    },
    fileName: filename,
  }).outputText;
  module._compile(output, filename);
};

const load = Module._load;
Module._load = function (request, ...args) {
  return request === "server-only" ? {} : load.call(this, request, ...args);
};
export const { planEnquiry } = require("@/lib/cc-ai-planner");
export const {
  classifyConversationIntent,
} = require("@/lib/whatsapp-intent-gate");
export const {
  contextFor,
  humanRequest,
  CC_AI_VERSION,
} = require("@/lib/cc-ai-contract");
export const {
  model,
  structured,
  ModelFailure,
} = require("@/lib/cc-ai-provider");
export const {
  classifyWhatsAppHandoffTier,
} = require("@/lib/whatsapp-handoff-tier");
export const {
  CONSENT_VERSION,
  isWithdrawal,
  isDeferred,
} = require("@/lib/whatsapp-followup-consent");
export const { validateWhatsAppAutoReply } = require("@/lib/whatsapp-safety");
export const {
  identifyLatestUnansweredQuestion,
} = require("@/lib/whatsapp-conversation-safety");
export const synthetic = (body, k = 0, direction = "inbound") => ({
  id: "case" + k,
  providerMessageId: "synthetic" + k,
  body,
  leadId: "local",
  direction,
  channel: "whatsapp",
  metadata: { messageType: "text" },
  createdAt: new Date(1768000000000 + k * 90000).toISOString(),
  whatsappStatus: direction === "inbound" ? "received" : "read",
});
export function request(rows, patch = {}) {
  const m = rows.at(-1),
    prev = rows.slice(-40).reverse();
  const lead = {
    id: "local",
    botPaused: false,
    phone: "",
    isSpam: false,
    isTest: false,
    source: "whatsapp",
    leadScore: 0,
    propertyType: "",
    status: "New Lead",
    intakeProfile: {},
    ...patch,
  };
  const intentGateDecision = classifyConversationIntent({
    currentMessageText: m.body,
    currentMessageType: m.metadata.messageType,
    recentMessages: prev,
    lead,
    botPaused: lead.botPaused,
  });
  const g = intentGateDecision;
  Object.assign(lead, {
    deskSection: g.deskSection,
    leadEligible: g.leadEligible,
    conversationIntent: g.conversationIntent,
    conversationRoute: g.conversationRoute,
  });
  const latestUnansweredQuestion = identifyLatestUnansweredQuestion({
    messages: prev,
    currentMessageText: m.body,
    currentProviderMessageId: m.providerMessageId,
    currentCreatedAt: m.createdAt,
  });
  return {
    lead,
    previousMessages: prev,
    inboundMessageText: m.body,
    inboundMessageType: m.metadata.messageType,
    providerMessageId: m.providerMessageId,
    intentGateDecision,
    autoReplyEnabled: true,
    openAiEnabled: true,
    canAskFollowup: !rows.some(
      (x) => x.metadata?.followupConsentPrompt || isWithdrawal(x.body),
    ),
    latestUnansweredQuestion,
  };
}
