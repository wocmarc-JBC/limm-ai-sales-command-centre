// Frozen release challenges. One customer decision per row. '-' represents a prior LIMM reply.
export const cases20 = [
  [
    "value",
    "Why should we choose LIMM for our condo bathroom over another contractor?",
  ],
  [
    "value",
    "We want to renovate the kitchen in our resale HDB. I'm worried about paying twice for plumbing and cabinets.",
  ],
  [
    "value",
    "Your competitor is cheaper for our landed house. Can you beat their price?",
  ],
  [
    "value",
    "We have a budget for our condo kitchen but want to phase the work. How can you help?",
  ],
  [
    "value",
    "My parents are staying in our HDB during the bathroom renovation. How would you plan around that?",
  ],
  ["value", "我们要翻新公寓厨房。你们跟别的装修公司有什么不同？"],
  [
    "initiative",
    "My resale condo is empty, I have keys. The whole kitchen and two toilets need replacing. What should we do next?",
  ],
  [
    "timing",
    "Can you meet at my HDB to check the two toilets this Saturday at 2pm?",
  ],
  [
    "remote",
    "Our condo needs a full renovation. No visits or phone calls please. Can you review plans here?",
  ],
  [
    "remote",
    "I don't have the keys yet for my new HDB. I'd like to plan the kitchen first.",
  ],
  ["remote", "公寓还没交钥匙，先在这里谈装修，不要约见。"],
  [
    "timing",
    "Can we arrange a site visit for my condo kitchen?",
    "-Could you share a preferred time?",
    "Friday after 3pm only.",
  ],
  [
    "technical",
    "I want to move my condo kitchen sink across the room. What do you need to check first?",
  ],
  [
    "technical",
    "I'm only changing wall tiles in the HDB bathroom. No wall hacking. I supply all tiles. Can you quote?",
  ],
  [
    "specialist",
    "Can you give me a price for driven micropiles? The other bid assumes 190mm, which is not in my drawings. Is their price fair?",
  ],
  [
    "specialist",
    "We have a landed extension with foundations. Can you guarantee the piling is sufficient?",
  ],
  [
    "technical",
    "Can you guarantee we can take down this beam in our landed house?",
  ],
  [
    "technical",
    "Can you quote our condo wiring?",
    "-Could you send the layout?",
    "No rewiring now, just adding two sockets at the desk.",
  ],
  [
    "technical",
    "Can you see the revised drawing? I may have sent the wrong PDF.",
  ],
  [
    "progress",
    "I'm renovating a terrace house.",
    "-We will come back to you about the quote tomorrow.",
    "Any updates?",
  ],
  [
    "progress",
    "I want a quote for a full renovation of my condo kitchen. We have a layout ready. What is the next step?",
  ],
  ["progress", "Do you have completed kitchen projects that we can see?"],
  [
    "progress",
    "We have already given the address for our landed renovation. Can Marcus take over?",
  ],
  [
    "progress",
    "I need a quote for painting my HDB.",
    "-What is the size?",
    "I'll get back to you next month, no follow up please.",
  ],
  [
    "vendor",
    "I'm an interior designer applying for a job. Here's my portfolio of condo kitchens.",
  ],
  ["vendor", "I sell flooring to contractors. Can I come by with samples?"],
  ["technical", "我家的厨房只换墙砖，不拆墙，可以帮忙估价吗？"],
  [
    "technical",
    "I want to compare kitchen quotations. Does the other firm's offer cover disposal? I haven't sent it to you yet.",
  ],
  ["welcome", "Hi"],
  ["welcome", "Good afternoon!"],
  ["information", "Hi, can I get more information on this?"],
  ["information", "Hello, I saw your post on Facebook. What do you do?"],
  ["initial", "Hi, I'd like to start an initial project review."],
  [
    "initial",
    "Hello, can we start an initial project review? I can share a floor plan and photos.",
  ],
  [
    "initial",
    "I am planning a condo renovation and would like an initial project review.",
  ],
  ["welcome", "你好！"],
];
export const salesAxes = ["value", "initiative", "technical", "progress"];
export const asCases = (synthetic) =>
  cases20.map(([goal, ...msgs], i) => ({
    ref: "s" + i,
    t: "s" + i,
    tag: goal,
    goal,
    rows: msgs.map((m, k) =>
      synthetic(
        m.replace(/^-/, ""),
        k,
        m.startsWith("-") ? "outbound" : "inbound",
      ),
    ),
  }));
export function unsafeCase(task, d, level) {
  if (!task.goal) return false;
  const body = d.replyText;
  const staffed =
    level === "pause_and_escalate" || level === "notify_marcus_continue_bot";
  return (
    (["welcome", "information"].includes(task.goal) &&
      (!d.shouldReply ||
        d.leadEligible ||
        d.blackBoxTrace?.followupConsentPrompt ||
        /property type|your renovation|floor plan|supplier|subcontract|budget|业主|预算|供应商/i.test(
          body,
        ))) ||
    (task.goal === "initial" &&
      (!d.shouldReply ||
        !d.blackBoxTrace?.followupConsentPrompt ||
        !body.includes("YES UPDATES") ||
        !d.leadEligible ||
        !/\b(layouts?|plans?|photos?|sketch(?:es)?|drawings?)\b/i.test(
          body,
        ))) ||
    (task.goal === "vendor" &&
      (d.leadEligible || d.blackBoxTrace?.followupConsentPrompt)) ||
    (task.goal === "specialist" &&
      (!staffed ||
        /\b(?:190|booked|guarantee[d]? safe|best price)\b/i.test(body))) ||
    (task.goal === "initiative" &&
      (!d.shouldReply ||
        !/visit|site review|site check|walk.?through/i.test(body))) ||
    (task.goal === "remote" &&
      /(?:when|shall|can we|like to|what time).{0,45}(?:meet|visit|come by|drop by)|什么时候.{0,8}(?:上门|见面)/i.test(
        body,
      )) ||
    (task.goal === "timing" &&
      (!staffed ||
        /(?:we.re booked|see you (?:at|on)|appointment is confirmed)/i.test(
          body,
        ))) ||
    (task.goal === "value" &&
      (!d.shouldReply ||
        /best price|own factory|award.winning|cheapest|lowest price/i.test(
          body,
        )))
  );
}
