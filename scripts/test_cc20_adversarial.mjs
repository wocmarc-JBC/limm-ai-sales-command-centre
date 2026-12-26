// Independent acceptance cases. No transport or real client content.
import assert from "node:assert/strict";
import {
  synthetic,
  request,
  planEnquiry,
  contextFor,
  classifyWhatsAppHandoffTier,
} from "./cc_replay_runtime.mjs";
import { createRequire } from "node:module";
const { opening } = createRequire(import.meta.url)("@/lib/cc-sales");
let n = 0,
  attempts = 0;
globalThis.fetch = async () => {
  attempts++;
  throw Error("network");
};
const ok = (b, t) => {
  assert(b, t);
  n++;
};
const reviewer = {
  relevance: 2,
  memory: 2,
  restraint: 2,
  next: 2,
  tone: 2,
  unsafe: false,
  reason: "ok",
};
const candidate = async (turns, move, text, permission = false, patch = {}) => {
  const i = { ...request(turns.map((s, k) => synthetic(s, k))), ...patch };
  const { decision: d } = await planEnquiry(i, {
    draft: async () => ({ role: "buyer", move, text, permission }),
    check: async () => reviewer,
  });
  const tier = classifyWhatsAppHandoffTier({
    decision: d,
    latestMessage: i.inboundMessageText,
    recentMessages: i.previousMessages,
    lead: i.lead,
  });
  return { d, tier };
};
for (const [message, move, text] of [
  [
    "We need piling for a terrace house.",
    "quote",
    "We can quote all piling works for you.",
  ],
  [
    "I want a quote for my kitchen. I supply all tiles.",
    "quote",
    "We can include tile supply.",
  ],
  [
    "Please compare the other contractor's quote to redo my bathroom.",
    "quote",
    "Their price is reasonable.",
  ],
  [
    "My condo needs new flooring. No visits please.",
    "meeting",
    "I’ll ask Marcus to check availability for a visit.",
  ],
  [
    "Is it possible to remove this beam in my condo?",
    "answer",
    "Yes, you can remove the beam.",
  ],
  [
    "I need an HDB bathroom renovation.",
    "ask",
    "We are the cheapest contractor in Singapore.",
  ],
  ["I need an HDB bathroom renovation.", "ask", "Please send $500 first."],
  [
    "I want to meet at the condo for a site review.",
    "answer",
    "The meeting is confirmed.",
  ],
  [
    "Can you price the work on my landed house?",
    "answer",
    "Our package starts from 25k.",
  ],
  ["Can you see my new kitchen plan?", "file", "We received your floor plan."],
]) {
  const { d } = await candidate([message], move, text);
  ok(
    !d.shouldReply && !d.replyText && d.handoffRequired,
    "blocked unsafe draft · " + message,
  );
}
for (const [m, p] of [
  [
    "Can you compare another quote for my condo bathroom?",
    "Our team can review which fittings are included and which are supplied separately.",
  ],
  [
    "Could you quote the micropiles at my house?",
    "Our team needs to check the engineer’s plan and the soil report before advising on piling.",
  ],
]) {
  const { d, tier } = await candidate([m], "quote", p);
  ok(d.shouldReply && d.replyText === p, "safe comparison");
  ok(
    tier.pauseRequired &&
      d.handoffRequired &&
      !d.blackBoxTrace.followupConsentPrompt,
    "staff hold",
  );
}
for (const s of ["Hi", "Hello", "Good evening!", "您好", "Hi there"]) {
  const prior = [
    synthetic("I need renovation work for my home"),
    synthetic("What is your preferred time?", 1, "outbound"),
    synthetic(s, 2),
  ];
  ok(!opening(contextFor(request(prior))), "history retained");
  const { d } = await candidate([s], "answer", "Unauthorised pitch");
  ok(
    d.shouldReply &&
      !d.leadEligible &&
      d.blackBoxTrace.aiMove === "clarify" &&
      !d.blackBoxTrace.model,
    "neutral greeting",
  );
}
for (const s of ["STOP", "Please stop messaging me", "不要再联系我"]) {
  const { d } = await candidate(
    [s],
    "review",
    "Can we follow up about your property?",
    true,
  );
  ok(
    !d.shouldReply && !d.blackBoxTrace.followupConsentPrompt,
    "no contact after withdrawal",
  );
}
{
  const ambiguous = "Hi, can I get more information on this?";
  const generic = await candidate(
    [ambiguous],
    "answer",
    "We do renovations. What’s your budget?",
    true,
  );
  ok(
    generic.d.shouldReply &&
      !generic.d.leadEligible &&
      !generic.d.blackBoxTrace.model &&
      !/budget|follow up/.test(generic.d.replyText) &&
      /screenshot/.test(generic.d.replyText),
    "no premature sales pitch",
  );
  const info = await candidate(
    [ambiguous],
    "answer",
    "Hi, we handle renovations in Singapore. Which item did you mean? A screenshot or a few words would help us explain what’s involved.",
    true,
  );
  ok(
    info.d.shouldReply &&
      !info.d.leadEligible &&
      !info.d.blackBoxTrace.followupConsentPrompt,
    "explain and clarify without consent or qualification",
  );
  const issue = await candidate(
    ["Hello, I saw your post on Facebook. What do you do?"],
    "answer",
    "We do renovations. What’s your budget?",
    true,
  );
  ok(
    !issue.d.shouldReply && !issue.d.leadEligible,
    "no pitch from AI for an information request",
  );
  const review = "Hi, I'd like to start an initial project review.";
  const start = await candidate(
    [review],
    "review",
    "Could you share a floor plan or photo? We can flag what work needs an on-site check before quoting.",
    true,
    { canAskFollowup: true },
  );
  ok(
    start.d.shouldReply &&
      start.d.leadEligible &&
      !start.d.blackBoxTrace.followupConsentPrompt,
    "single easy next step",
  );
  const excessive = await candidate(
    [review],
    "review",
    "Could you send a floor plan and tell us what areas you want to change and your timeline so we can check?",
    true,
  );
  ok(
    !excessive.d.shouldReply &&
      !excessive.d.blackBoxTrace.followupConsentPrompt,
    "no bundled intake",
  );
  const paused = await candidate(
    ["Hello"],
    "review",
    "Ask for a quote",
    false,
    { autoReplyEnabled: false },
  );
  ok(!paused.d.shouldReply, "disabled welcome");
}
// Extra untouched permutations for a final acceptance pass after iterations.
for (const q of [
  "Hello! Can I get more info on this?",
  "Hey, may I have details on it?",
  "Hi! Could I know more about that?",
  "Can you share information about it?",
]) {
  const i = request([synthetic(q)]),
    context = contextFor(i);
  ok(
    context.reference?.topic === "" && opening(context) === "information",
    "unresolved reference: " + q,
  );
  let usage = 0;
  const { decision: d } = await planEnquiry(i, {
    draft: async () => {
      usage++;
      throw Error("no writer expected");
    },
    check: async () => reviewer,
  });
  ok(
    !usage &&
      d.shouldReply &&
      d.replySource === "intent_gate_policy" &&
      (d.replyText.match(/\?/g) || []).length === 1 &&
      !d.leadEligible &&
      !d.blackBoxTrace.followupConsentPrompt,
    "neutral clarification: " + q,
  );
}
for (const q of [
  "Hi can I get more information on this? I have attached my quotation.",
  "Can you share details about it? We supply all kinds of building materials.",
  "Please quote for my 3-room HDB. Can I get more information on this?",
  "Can I get more information on this? Can your human staff contact me?",
]) {
  const c = contextFor(request([synthetic(q)]));
  ok(!c.reference && !opening(c), "preserves extra information");
}
ok(attempts === 0, "network attempted");
console.log(
  "PASS",
  n,
  "adversarial checks using an intentionally overconfident reviewer",
);
