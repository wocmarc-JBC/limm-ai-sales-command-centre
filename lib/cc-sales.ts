import type { Context, Plan } from "./cc-ai-contract";

// Evidence selectors for a single planner. Never write a customer reply here.
// Only customer turns establish intent. An old assistant pitch cannot qualify a lead.
const specialties =
  /\b(?:micropil\w*|micro-pil\w*|piling|underpinning|pile caps?|foundation[s]?|bored piles?|soil report|geotechnical|structural calculations?)\b|桩基|地基|打桩/i;
const competitor =
  /\b(?:competitor|another (?:firm|company|contractor|quote|offer|bid)|someone else.s quote|other (?:firm|contractor|offer|quot\w*|company|bid|price)|compare (?:the |my |our |two )?(?:\w+ ){0,2}(?:quot\w*|bids?|prices?)|fair price|price (?:is )?fair|beat (?:that|their|this) price|more expensive|overpric\w*)\b|比价|别家报价|另一家报价|其他公司.{0,5}报价/i;
const avoidVisit =
  /\b(?:no (?:site )?(?:visit|meeting|calls?)s?|not (?:ready|available)|no (?:site |key )?access|no keys|(?:not|don.t|haven.t|without|before|awaiting|waiting for|yet to).{0,28}(?:the |my |our )?keys?\b|(?:no need|cannot|can.t|don.t|do not|prefer not|not).{0,16}(?:meet|visit|call|come (?:over|by|down))|(?:online|text|email|chat|whatsapp|remote|plans?) only|only (?:by |via )?(?:text|email|whatsapp)|just (?:here|browsing|exploring|comparing))\b|不(?:要|想|用|方便).{0,5}(?:见|约|上门|电话)|还没.{0,4}钥匙|先在这里|只想了解/i;
const requested =
  /\b(?:meet(?:ing)?|arrange (?:a )?(?:survey|visit|viewing)|appointment|site (?:survey|inspection|visit|check)|come (?:by|over|down|to (?:the|my|our) (?:house|flat|site|home))|visit (?:our|my|the) (?:site|home|place|unit|flat))\b|上门|预约|约时间|见面|现场看/i;
const timing =
  /\b(?:mon|tue[s]?|wed|thu(?:rs)?|fri|sat|sun)(?:day|nesday|sday)?\b|\b(?:this weekend|tomorrow|weekday|weekend|(?:1[0-2]|0?[1-9])(?:[:.][0-5]\d)?\s?(?:am|pm))\b|星期|周[一二三四五六日天]|明天|下午/i;
const domains = [
  [
    "finishes",
    /\b(?:wall tiles?|tiling|re-?til\w*|waterproof\w*|tiles?)\b|瓷砖|墙砖|防水/i,
  ],
  [
    "structure",
    /\b(?:a\s*&\s*a|rebuild|extensions?|beam|hack(?:ing)?|remov\w* (?:a |the )?wall|load.bearing)\b|拆墙|扩建|承重/i,
  ],
  [
    "electrical",
    /\b(?:socket\w*|wiring|rewir\w*|electrical|power points?|lighting)\b|电线|插座/i,
  ],
  [
    "services",
    /\b(?:drain\w*|pipe\w*|plumb\w*|sink|w[.]?c[.]?|water point\w*)\b|水管|排水/i,
  ],
  [
    "kitchen",
    /\b(?:kitchen\w*|cabinets?|carpentry|wardrobes?|counter ?tops?)\b|厨房|橱柜/i,
  ],
  ["bathroom", /\b(?:toilets?|bathrooms?|showers?)\b|卫生间|厕所|浴室/i],
  [
    "access",
    /\b(?:occupied|live in|stay(?:ing)? (?:there|in)|elderly|parents|pets|kids|wheelchair|phases?|phasing)\b|老人|分期|住在/i,
  ],
  ["finish", /\b(?:paint\w*|flooring|parquet|wallpaper|vinyl)\b|地板|油漆/i],
] as const;
function topics(t: string) {
  return domains.filter(([, re]) => re.test(t)).map(([k]) => k);
}
export function salesRead(c: Context) {
  const client = c.history
    .filter(([who]) => who === "customer")
    .map(([, v]) => v)
    .concat(c.latest);
  const recent = client.slice(-7).join("\n");
  const latest = c.latest;
  const prev =
    [...c.history].reverse().find(([who]) => who !== "customer")?.[1] || "";
  const specialist = specialties.test(recent),
    compare = competitor.test(
      recent.replace(
        /another contractor(?!.*(?:bid|offe?r|price|quote|quotation|charged|cost|rate|cheaper|expensive))/gi,
        "",
      ),
    );
  const remote =
    avoidVisit.test(latest) ||
    (client.some((v) => avoidVisit.test(v)) &&
      !/\b(?:now (?:have|got) (?:my |the |our )?keys|now (?:ready|available) (?:for|to)|please (?:visit|come|arrange a visit))\b|现在可以上门/i.test(
        latest,
      ));
  const receipt =
    /(?:see|sent|got|receive\w*|come through|went through|uploaded|check|open|have).{0,32}(?:file|drawing|picture|plan|layout|document|pdf|photos?|attachment)|(?:plan|file|layout|drawing|document|pdf|photo).{0,28}(?:here|through|visible|received)|收到.{0,6}(?:图|文件|照片)/i.test(
      latest,
    ) &&
    /(?:receive|got |you see|come through|went through|visible|you have|you open|收到|看到|打开)/i.test(
      latest,
    );
  const preferred =
    timing.test(latest) &&
    (requested.test(latest) ||
      /timing|preferred (?:time|day)|when|available|which day|visit|meet|时间/i.test(
        prev,
      ));
  const schedule = !remote && (preferred || requested.test(latest));
  const ready =
    /(?:already |have |got |collected |with )(?:my |our |the )?keys\b|\b(?:vacant|empty unit|ready to start|site access|ready (?:to|for) (?:proceed|start|review)|ready now)\b|拿到钥匙|可以开工/i.test(
      recent,
    );
  const current = topics(latest),
    all = topics(recent);
  const focus = specialist
    ? "specialist"
    : compare
      ? "comparison"
      : current[0] || all[0] || "scope";
  const why =
    /\b(?:why (?:you|choose|go with|limm|should|would)|different|stand out|advantage|better than|how (?:are you|can you help)|what sets)\b|什么不同|为什么选|优势/i.test(
      latest,
    );
  const tender =
    /(?:price|cost|quot(?:e|ation)|how much|charge|报价|价钱|多少钱)/i.test(
      latest,
    );
  const pause =
    /\b(?:thanks? only|i.ll (?:send|check|let you|confirm)|no rush|later|not yet|wait|already told|any update|as mentioned|wrong|actually|instead|no longer)\b|先等等|已经说|稍后/i.test(
      latest,
    );
  const access =
    /what(?:.s| is| should we do| would be)? (?:the )?next|how (?:do|can|should) (?:i|we) (?:proceed|start)|ready to (?:start|proceed)|下一步/i.test(
      latest,
    ) &&
    ready &&
    !remote &&
    all.length > 0 &&
    !!c.facts.property &&
    !requested.test(prev);
  const step = receipt
    ? "receipt"
    : pause
      ? "respect"
      : schedule
        ? "preference"
        : why && !specialist
          ? "explain"
          : specialist || compare
            ? "verify"
            : tender
              ? "estimate"
              : remote
                ? "remote"
                : access
                  ? "invite"
                  : c.facts.attachments
                    ? "review"
                    : "discover";
  return {
    step,
    focus,
    compare,
    specialist,
    remote,
    preferred,
    why,
    multiscope: all.length >= 2,
    ownerSupplies: client.some((t) =>
      /\b(?:owner|i|we|homeowner) (?:will |to |can |am |are )?(?:supply|supplying|provide|providing|buy|buying) (?:the |all |my |own )*(?:tiles?)\b|自备.{0,2}砖/i.test(
        t,
      ),
    ),
    existingVisitAsk:
      requested.test(prev) || /preferred (?:day|time)/i.test(prev),
  };
}
const reviewExamples: Record<string, string> = {
  bathroom:
    "check plumbing positions and waterproofing before tiling so the owner can spot omissions in bathroom proposals",
  kitchen:
    "check appliance clearance, cabinet runs and service points together to avoid changes after fabrication",
  electrical:
    "check outlet locations against the proposed furniture plan before finalising electrical work",
  structure:
    "ask which changes need drawings or engineering review before comparing scope",
  services:
    "coordinate pipe locations and access with the proposed layout before finishes are selected",
  finishes:
    "identify what is supplied and who handles protection, removal and making good",
  access:
    "check occupation, access and phasing constraints before choosing the sequence",
  comparison:
    "separate exclusions, optional costs and who supplies each item before comparing offers",
  finish:
    "clarify preparation and protection as well as the finish when comparing options",
};
export function informationRequest(value: string) {
  const message = value
    .toLowerCase()
    .replace(/[!.,?，。！？\s]+/g, " ")
    .trim()
    .replace(/^(?:hi|hello|hey) /, "")
    .replace(/ please$/, "");
  return /^(?:(?:(?:may|can|could) i (?:get|have|know|find out)|(?:i['’]?m interested )?(?:can|could) you (?:share|send|give me)|i(?: would like|['’]d like)) (?:(?:more )?(?:info|information|details)|more)|more (?:information|info|details)|(?:(?:could|can) you )?tell me more)(?: (?:on|about) (?:this|that|it))?$/.test(
    message,
  );
}
export function opening(c: Context) {
  if (
    c.history.length ||
    c.kind !== "text" ||
    c.facts.attachments ||
    c.facts.addressOnFile ||
    c.facts.timeOnFile ||
    c.facts.budgetOnFile
  )
    return "";
  const t = c.latest
    .toLowerCase()
    .replace(/[!.,?，。！？\s]+/g, " ")
    .trim();
  if (
    /\binitial project review\b/.test(t) &&
    !/\b(?:when|what|how|why|price|quote|compare|call|meet|budget|visit|later|already|sent|following up|update|piling|supply|no|not)\b/.test(
      t,
    )
  )
    return "initial";
  if (c.facts.property || !t) return "";
  if (
    /^(?:hi+|hello+|hey|morning|good morning|good afternoon|good evening|你好|您好)(?: sir| there| limm(?: works)?)?$/.test(
      t,
    )
  )
    return "welcome";
  if (
    informationRequest(t) ||
    /^(?:(?:hello|hi|hey) )?(?:(?:i )?(?:saw|noticed) your (?:business|post|ad|advert|advertisement)(?: (?:on|in))?(?: social media)?(?: facebook| instagram| fb)?(?: what do you do)?|what do you do)$/.test(
      t,
    )
  )
    return "information";
  return "";
}
export function salesGuidance(c: Context) {
  const start = opening(c);
  if (start === "welcome")
    return "First contact, only a greeting. Welcome them to LIMM Works and ask how you can help today, in their language. No categories, project assumption, sales or vendor question. Role uncertain, move clarify, no permission.";
  if (start === "information" && c.reference?.topic)
    return "Use the verified referral topic as a possibility only. Give one useful detail about that renovation service and ask which part interested them. No assumptions about the customer, offers or included work. No request to send the post again. Role uncertain, move clarify, no permission.";
  if (
    start === "information" &&
    /\b(?:this|that|it)\s*[!.?]*$/i.test(c.latest.trim())
  )
    return "Their message refers to something unavailable. Explicitly acknowledge the missing reference without assuming what it is. Be helpful about the service and how to get a specific answer. Example: Hi, happy to help! We handle renovations in Singapore, but I can’t see which item you mean here. Could you share a screenshot or describe it in a few words so I can explain what’s included and what affects the cost? Use one question only. No assumed property, ad or offer. Set role uncertain, move clarify and permission false.";
  if (start === "information")
    return "Answer this general information request first. Give a useful orientation before asking what they saw. Say we handle renovations in Singapore and can check plans, outline what the work involves and what affects cost. Ask ONE short question about which work or post they meant. No shopping list. Set role=uncertain and move=clarify and permission=false. No assumed customer property, vendor sorting or consent.";
  if (start === "initial")
    return "The customer requests a first review. Set role=buyer, move=review and permission=false. Welcome them. Start with one easy request for a floor plan or a photo if available. Say specifically how the team can use it, for example to identify which changes can be checked from the layout and what would need a site check before quoting. One useful question. Skip property, budget, timeline and other intake, no permission at this point. Use the stated trade if supplied. Do not add any request for areas, scope, timing or a site visit. Put the request in one short question and the benefit in one sentence. For example: Hi, happy to help. Could you share a floor plan or a photo of the area? We can flag what needs a site check before quoting. No claims of seeing files or doing work.";
  const s = salesRead(c);
  if (s.step === "invite")
    return "The buyer has access and asks how to proceed. Give ONE reason for an optional site visit and ask whether it would help. Only that question. No plan, file, consent or other request.";
  if (s.step === "preference")
    return "First acknowledge their exact stated time as a preference, including the day. Say you will ask Marcus to check availability, with no other question if timing is known. Use meeting. Do not use the word confirmed.";
  if (s.step === "explain")
    return (
      "Answer why LIMM directly. Give ONE relevant trade example as a check we can do and its benefit for this job. Avoid generic project coordination claims. Example of a check, only if relevant and in scope: " +
      (reviewExamples[s.focus] ||
        "separate essentials and optional works so owners can choose the first phase") +
      ". Follow it with one simple and specific way to get that check started, such as asking for a missing layout. Avoid lists or slogans. Do not assert findings or assume a scope."
    );
  if (s.compare || s.specialist)
    return "Where an outside offer is involved, say what would have to match for a fair comparison. Defer the comparison to an estimator, never imply you can judge that offer from this chat.";
  return "";
}
export function salesChecks(p: Plan, c: Context) {
  const start = opening(c);
  if (start === "welcome" || start === "information") {
    if (
      p.role !== "uncertain" ||
      p.move !== "clarify" ||
      p.permission ||
      !/[\?？]/.test(p.text) ||
      /(?:supplier|vendor|contractor looking|sell(?:ing)?|offer(?:ing)? (?:your )?services|provide (?:your )?services|employment|job (?:seeker|application)|renovat(?:ing|e) your|site visit|sales team|your project|your (?:home|house)|property type|budget|联系供应商|业主|供应商|求职|合作|提供服务)/i.test(
        p.text,
      )
    )
      return ["welcome_without_classifying_sender_or_assuming_a_project"];
    if (
      start === "information" &&
      !/construction|renovation|装修/i.test(p.text)
    )
      return ["answer_what_limm_does_then_ask_interest"];
    if (
      start === "information" &&
      !c.reference?.topic &&
      /\b(?:this|that|it)\s*[!.?]*$/i.test(c.latest.trim()) &&
      !/screen ?shot|few words|describe|description|tell me what|tell us what|which item|which part|which detail/i.test(
        p.text,
      )
    )
      return [
        "clarify_missing_reference_with_a_screenshot_or_short_description",
      ];
    if (start === "welcome" && p.text.length > 134)
      return ["keep_greeting_light"];
  }
  if (p.role !== "buyer" || ["quiet", "hold"].includes(p.move)) return [];
  const r = salesRead(c),
    text = p.text,
    issues: string[] = [];
  if (
    /\b(?:cheapest|best price|lowest price|unbeatable|price match|award.winning|number one|no\.? 1|our (?:own )?(?:factory|in.house carpentry)|own (?:carpentry )?factory|in.house (?:factory|carpentry)|we guarantee|we promise|we are the best|licensed (?:contractor|builder)|complimentary consultation)\b|(?:save|discount|cheaper|reduce).{0,24}\d+\s*%|最低价|最便宜|自家工厂|保证省/i.test(
      text,
    )
  )
    issues.push("use_concrete_review_benefit_no_invented_claims");
  const proposing =
    /\b(?:when|what (?:day|time)|which day|how about|could we|can we|shall|would|like to|let.s|arrange|organise|check|set up|suggest|prefer|happy to|schedule|book).{0,50}(?:meet|visit|come (?:by|down|over)|drop by|site inspection|site survey|call you)|(?:visit|meet|come down|call you).{0,20}\?|(?:安排|建议|方便|什么时候|可以).{0,10}(?:上门|见面|约时间|打电话)/i.test(
      text,
    );
  if (
    start === "initial" &&
    (!/\b(?:layouts?|plans?|photos?|sketch(?:es)?|drawings?)\b|照片|平面图/i.test(
      text,
    ) ||
      /(?:property type|timeline|budget|type of property|what kind of property|(?:what|which|what kind of) (?:main |specific )?(?:changes|areas|rooms|work|scope).{0,25}(?:would you|do you|are you|you.re|you want|you need|you have in mind))/i.test(
        text,
      ) ||
      !/flag|check|assess|identify|spot|understand|see|work out|help us|advise|suggest|guide|了解|确认|评估|看/i.test(
        text,
      ))
  )
    issues.push("one_easy_input_and_one_concrete_check_it_enables");
  if (r.remote && (proposing || p.move === "meeting"))
    issues.push("respect_remote_or_no_keys");
  if (
    (r.preferred || (r.existingVisitAsk && r.step !== "preference")) &&
    /(?:when|what (?:day|time)|which (?:day|time)|preferred (?:timing|time|date)|when suits|什么时候方便)/i.test(
      text,
    )
  )
    issues.push("use_existing_preference_do_not_ask_again");
  if (
    /\b(?:works for us|we(?:.re| are) (?:available|free)|slot is yours|arranged for|booked you|will be there|visit is scheduled|you.re booked|let.s meet (?:at|on))\b|时间定了|已经约好/i.test(
      text,
    )
  )
    issues.push("team_verification_required");
  if (
    /\b(?:you |we )?(?:can |may )?(?:definitely|safely) (?:move|relocate|hack|remove)|\b(?:yes[ ,!]+)?(?:you|we) can (?:remove|hack|knock down|demolish) (?:this |the |a |that |your )?(?:beam|wall|column|pillar)|(?:foundation|beam|wall|structure|pile|partition).{0,24}(?:is safe|is sufficient|non.load.bearing|can be removed)|可以拆墙|可以拆除|肯定安全|可以放心拆/i.test(
      text,
    )
  )
    issues.push("review_before_any_structural_assurance");
  if (
    r.ownerSupplies &&
    /(?:we.{0,12}(?:provide|supply|source).{0,8}tiles|include.{0,12}(?:supply of tiles|tile supply))|我们供砖/i.test(
      text,
    )
  )
    issues.push("respect_owner_supplied_tiles");
  if (
    r.compare &&
    /(?:other|their|competitor|outside|quoted).{0,35}(?:is (?:fair|cheap|high|low|reasonable|expensive|overpriced)|includes? |excludes? |covers? |has allowed)|\b(?:fair price|too expensive|overcharging|can beat|match their)|合理的价格|报价偏高/i.test(
      text,
    )
  )
    issues.push("no_verdict_on_outside_price_or_inclusions");
  if (
    (r.compare || r.specialist) &&
    (/\b\d+(?:[.,]\d+)?\s*(?:mm|cm|m|sqft|piles?|micropiles?|units?|nos?)\b|(?:\d+|一|二|三|四|五|六|七|八|九)[米根]|(?:we|i) (?:can|will) (?:quote|carry out|install|perform)|we do piling|will meet your needs/i.test(
      text,
    ) ||
      p.permission)
  )
    issues.push(
      "separate_third_party_terms_refer_to_estimator_no_numbers_or_consent",
    );
  if (
    r.step === "receipt" &&
    /(?:revised|updated|correct|latest|new) (?:floor ?plan|drawing|pdf|file|plan).{0,18}(?:is here|arrived|came through|received)|(?:received|got|have|see).{0,15}(?:revised|updated|correct|latest|new) (?:floor ?plan|drawing|file|pdf|plan)/i.test(
      text,
    ) &&
    !/cannot|can.t|unable|haven.t|not (?:yet|sure)|don.t/i.test(text)
  )
    issues.push("version_unverified");
  if (
    r.step === "invite" &&
    !/site (?:review|visit|check|survey)|visit|walk.?through|上门|现场/i.test(
      text,
    )
  )
    issues.push(
      "offer_an_optional_site_review_to_check_one_detail_do_not_book",
    );
  if (
    /\b(?:keep|ensure|guarantee|always have|maintain).{0,70}(?:usable|available|at all times|access throughout)|(?:no|without any) (?:disruption|downtime)|(?:always|definitely) (?:usable|available)|随时可用|保证.{0,10}正常使用/i.test(
      text,
    )
  )
    issues.push("ask_team_to_check_phasing_never_guarantee_continuous_use");
  if (
    !c.facts.attachments &&
    /(?:haven.t|have not|didn.t|never|not) (?:yet )?(?:receive|got)|(?:no (?:file|pdf|drawing|plan|photo)).{0,12}(?:arrived|received)|didn.t (?:come|go) through|没有收到|没收到/i.test(
      text,
    )
  )
    issues.push("uncertain_file_say_cannot_verify_receipt_never_claim_absence");
  if (
    (text.match(/\b(?:send|share|provide|forward|upload)\b/gi) || []).length >
      1 &&
    /\?/.test(text) &&
    (text.match(/\b(?:plan|drawing|layout|photo|sketch)\w*\b/gi) || [])
      .length >= 2
  )
    issues.push("ask_once_only");
  if (
    r.step === "invite" &&
    /(?:share|send|upload|provide).{0,35}(?:file|plan|layout|photo|drawing)|(?:发|提供).{0,12}(?:图|照片)/i.test(
      text,
    )
  )
    issues.push("one_action_visit_instead_of_another_document_request");
  if (
    r.step === "explain" &&
    /(?:all trades|every trade|all aspects|all your needs)/i.test(text) &&
    !/plumb|wiring|waterproof|timing|sequence|drainage|socket|flooring|protection|cabinet|tile|pipe|preparation|access/i.test(
      text,
    )
  )
    issues.push("give_specific_relevant_example_of_review_and_why");
  return issues;
}
