import type { Lead } from "@/lib/types";
import type { NormalizedInboundContent } from "@/lib/whatsapp-intent-gate";

export type SenderDesk = "supplier" | "job_subcon" | "review" | "client";
export const SENDER_ROLE_VERSION = "sender-role-2027-01-01.1";

function words(input: string) {
  return input.normalize("NFKC").toLowerCase()
    .replace(/https?:\/\/\S+|www\.\S+/g, " ")
    .replace(/['’]/g,"").replace(/[^a-z0-9\u4e00-\u9fff$]+/g," ").trim();
}

// The direction of the request matters. A material, price, ad referral, or
// mention of another supplier is never on its own proof of a seller.
const ownSite = /\b(?:for|at|in|renovate|renovating|redo|remodel|rebuild|hack|install in|to renovate) (?:my|our|a clients|the clients) (?:own |new |resale |clients |current |[1-5] room ){0,4}(?:house|home|unit|flat|apartment|condo|hdb|bto|site|project|office|shop|kitchen|bathroom|toilet|property|terrace|landed|bungalow|bedroom|living room)\b/;
const requestsWork = /\b(?:(?:can|could|will|would|do|are) (?:you|u|your team|you guys) (?:help |also |please |able to )?(?:supply|install|quote|provide|renovate|hack|do|remove|build|reconstruct|replace|repair|advise|take on|handle|finish|check|give me|send (?:me |us )?(?:your|a quote|a quotation))|(?:i|we) (?:am |are |would |d )?(?:like to |need to |want to |plan to |planning to |looking to )?(?:renovate|rebuild|remodel|reconstruct)|(?:i|we|im|were) (?:need|want|require|am looking for|are looking for|looking for|would like) (?:to get )?(?:a |an |your )?(?:quote|quotation|estimate|contractor|supplier|subcontractor|subcon|hacking contractor|tiler|plumber|electrician|carpenter)|looking for (?:a |an )?(?:[\w]+ ){0,2}(?:contractor|installer|supplier|subcontractor|subcon)|please quote|initial projects? (?:[a-z0-9]{1,4})?revi{1,2}ew|how much (?:for|to|would|do you|will)|can (?:i|we) visit your showroom|my (?:flat|condo|hdb|house|home|unit|kitchen|bathroom|floor plan|budget)|our own (?:home|unit|flat|house)|i am (?:the |a )?(?:owner|homeowner)|im (?:the |a )?(?:owner|homeowner))\b|(?:我想|我要|我需要|我家|我有一套|我们要|我们想).{0,20}(?:装修|翻新|报价|安装|改造|拆除)|(?:你们|贵公司)(?:能否|可以|会|有).{0,18}(?:做|报个价|提供|安装|装修)|请帮我报价/;
const tradeOffer = /\b(?:our services? (?:include |includes |are |is )?|(?:we|i) (?:do|are doing|am doing|are offering|am offering|can provide|provide|offer|speciali[zs]e in|can do|undertake) (?:all |all kinds of |professional )?)(?:hacking|hack|demolition|dismantling|tiling|tiles? laying|carpentry|renovation|plumbing|painting|plastering|electrical|scaffolding|partition|ceiling|waterproofing|haulage|disposal|air con|flooring|glass works|general works)\b|\b(?:we|i|im|were) (?:are |am |can |have |a |an |experienced |hacking |renovation |available |local |licensed ){0,5}(?:sub ?con(?:tractor)?s?|supply (?:skilled )?(?:workers|manpower)|workers available|manpower available)\b|\b(?:any|looking for|have you got|give (?:us|me)) (?:\w+ ){0,3}(?:jobs?|work) (?:for (?:me|us|my team|our team|my workers)|to (?:give|subcontract))\b|(?:我们|我是|本公司).{0,12}(?:承接|承包|分包|包工|做拆除|做水电|提供工人|提供人手)|有工.{0,12}(?:给我|给我们)/;
const materialsOffer = /\b(?:we|i|im|were|weve|our (?:company|factory|firm|team)) (?:are |am |is |a |an |the |also |can |direct |local |one of the |speciali[zs]e in |speciali[zs]es in |from |factory |currently ){0,5}(?:supply|suppl(?:ying|ies)|manufacture|manufacturing|distribute|sell|stock|produce|wholesale|export)\b|\b(?:we are|i am|im|were|as|from|we work as|we represent) (?:[a-z0-9]+ ){0,7}(?:suppliers?|distributors?|manufacturers?|stockists?|wholesalers?)\b|\b(?:our (?:full |latest |new |company |vinyl |product |tile |exclusive |updated ){0,3}(?:catalog(?:ue)?s?|products?|showroom|sample kits?|brochure|samples?|price list|rate card|pricing|factory|product range)|your (?:material |materials |product )?(?:sourcing|procurement|purchasing) (?:pic|manager|department|team|person|contact)|product sharing session|we (?:provide|offer) .{0,70}(?:services|solutions|products)|supplier (?:of|for) (?:tiles|stone|flooring|laminate|materials)|send (?:you|your team) (?:our |a )?(?:catalog(?:ue)?|samples?|price list))\b|(?:我们|我是|本公司|我司).{0,18}(?:供应商|供应|生产|批发|代理|推销|厂家|经销商)|(?:贵司|贵公司).{0,10}(?:采购负责人|产品目录)/;
const seekingWork = /\b(?:looking for|seeking|need|any|have you got|find|want) (?:\w+ ){0,5}(?:works?|jobs?|projects?)\b|\b(?:we are|i am|im|were) (?:a |an )?(?:contractors?|builders?|tilers?|carpenters?|electricians?)\b|^(?:hi |boss )?(?:hacking|tiling|renovation|demolition|painting|carpentry|plumbing|electrical|construction)(?: (?:work|works|services?|job|jobs|projects?))?$|(?:老板.{0,6}工程|有工程吗)/;
const tradeTopic = /\b(?:hacking|tiling|demolition|painting|carpentry|renovation|plumbing|electrical|jobs?|works?)\b/;
const selfSupply = /\b(?:we|i) (?:can |will |are )?(?:supply|supplying|provide|providing|buy|buying|source|sourcing) (?:all )?(?:the |my |our )?(?:own |myself |ourselves )?(?:floor |wall )?(?:tiles?|materials?|lights?|sanitary ware|appliances|fittings|countertops?|stone)\b/;
const needSupplier = /\b(?:looking for|need|seeking|recommend|find|require|searching for) (?:\w+ ){0,4}(?:suppliers?|sub ?cons?|subcontractors?|manufacturers?|distributors?)\b/;
// Outreach may include a property type, a price, or a request to meet.
// Require language linking the offer to the sender, not just a trade name.
const offersLabour = /\b(?:do you|would you|does your (?:company|team)) (?:need|require|want) (?:a |any |some |our )?(?:hacking|demolition|painting|tiling|plumbing|carpentry|electrical|manpower|workers)(?: services?| team| crew| work)? (?:for your|on your|from us)|\b(?:we|i) (?:can |also )?(?:provide|offer) (?:you )?(?:with )?(?:hacking|demolition|tiling|plumbing|manpower|workers)\b/;
const lookingForCrew = /\b(?:are you looking for|boss need|do you need) (?:an? |any |our )?(?:(?:hacking|tiling|disposal|demolition|painting) )?(?:sub ?con(?:tractor)?|crew|team|workers|manpower)\b|\b(?:we|i) (?:have|got) (?:\w+ ){0,2}workers? for (?:hacking|demolition|painting|tiling|carpentry)\b|(?:我们|我是|我司).{0,8}做装修工程/;
const pitchingProducts = [
  /\b(?:offering (?:our )?(?:materials|products)|(?:i am|im|we are) (?:a |the )?(?:sales rep|sales representative|sales manager)|(?:we|i) have (?:a |an )?(?:promo|promotion|sale) on|are you interested in our|(?:can|may) (?:i|we) send you (?:our company profile|a quote|a quotation))\b|(?:我们|我是|我司).{0,10}提供材料/,
  /\b(?:supplier|distributor|manufacturer|wholesaler|factory) (?:here|supplying|selling|producing|speciali[sz]ing)\b/,
  /\b(?:we|were|we are|our company) (?:also |can |are )?(?:provide (?:you with |you )?(?:floor tiles|bathroom fixtures|tiles|light fittings|stone|vinyl|countertops|building materials)|dealing in|offering (?:a |an )?(?:free|special)|having (?:a |an )?(?:promo|promotion|sale)|speciali[sz]e (?:on|in) (?:timber|vinyl|stone|marble|tiles|granite))\b/,
  /\b(?:we are (?:a |an )?(?:\w+ ){0,3}(?:tile|flooring|stone|lighting|glass|furniture|materials) company|do you need (?:a |any )?(?:\w+ ){0,3}supplier for your|(?:can|may) (?:i|we) (?:send|share|introduce) (?:you |our |a |the ){0,3}(?:product |company )?(?:catalogue|catalog|brochure|range of|samples)|our e brochure|quick product brief)\b/,
  /\bother suppliers\b.{0,135}\b(?:for us we|our side|we charge|we calculate)\b/,
  /(?:我们|我是|我司).{0,10}做(?:建材|石材|瓷砖|材料|五金|灯具)|(?:给您|给你们|给贵司).{0,6}(?:寄样品|发目录)/
];
// A publisher invites companies to buy advertising. A homeowner can simply name the ad they saw.
const pitchingBusiness = [
  /\b(?:invite (?:you|your company)|would (?:you|your company) like|interested in|participate in|taking up|talking up|we offer)\b.{0,95}\b(?:advertis(?:e|ement|ing)|ad space|sponsorship)\b.{0,70}\b(?:magazine|publication|newsletter|directory|packages)\b/,
  /\b(?:we|i) (?:want to |can |would like to |will |speciali[sz]e in )?(?:promote|optimise|optimize|rank|boost) your (?:business|website|site|google ranking|brand)\b/,
  /\b(?:how pro rating works|our pro rated (?:price|rates))\b.{0,120}\b(?:quartz|countertop|worktop|slab)\b.{0,80}\b(?:default|per foot|per ft|per metre)\b/,
  /\b(?:our (?:company|team)|we) (?:can |also |are )?(?:provide|offer|speciali[sz]e in|deal in|dealing in) (?:the )?(?:equipment rental|rental of|machine rental)\b/,

  /\b(?:we|our company) (?:also )?(?:help (?:companies|businesses|contractors|clients|brands)|(?:offer|arrange|provide) (?:the |a )?(?:safety training|marketing|seo|search engine marketing|search engine optimisation|lead generation)|help you (?:rank|get more leads))\b/,
  /\b(?:i|we) (?:checked|analysed|reviewed|took a look at) (?:your (?:site|website)|what (?:chatgpt|gemini))\b.{0,340}\b(?:searches|traffic|rank|ranking|seo|did not come up)\b/,
  /\b(?:you are invited|inviting you)\b.{0,90}\b(?:sale|storewide|promotion|showroom|trade event)\b/,
  /\b(?:our rates|our packages|our marketing services|helping our clients)\b.{0,130}\b(?:seo|traffic|agency|agencies|campaigns|website|rankings)\b/
];
export const employment = /\b(?:i (?:want|would like|wish|need) to work (?:in )?(?:your company|your country|this country|singapore)|(?:i |im |i am )?(?:looking for|seeking|want|need|applying for) (?:to )?(?:(?:any kind of |any type of |any )(?:[a-z]+ ){0,2}|(?:a |an )?(?:full time |part time |construction |metal |carpenter |carpentry |tiler |tiling |welding |driver |helper |general worker )?)job(?! done| quoted| completed| installed| for my| for our)(?: opening| vacancy)?)\b/;
export function isBusinessListingSolicitation(value: string) {
  const text = words(value);
  const offer = /\b(?:we(?:re| are)? (?:offer(?:ing)?|provid(?:e|ing))|our (?:platform|directory|marketplace|listing)|we can (?:list|feature|promote|connect)|claim|set up|create|register|join|sign up|invite|listing fee|unlock (?:enquiries|leads))\b/.test(text);
  const service = /\b(?:free listing|business listing|directory listing|portfolio profile|business profile|business panel|listing fee|lead generation|homeowner (?:enquiries|leads|contacts)|unlock (?:enquiries|leads)|featured listing|list your (?:company|business|studio)|advertis(?:e|ing) your (?:company|business|studio))\b/.test(text);
  const audience = /\b(?:your (?:(?:interior design|design|renovation) )?(?:business|company|studio|listing|profile|portfolio|team)|limm works|studios|contractors|designers|routed to you|for you|listing fee|unlock (?:enquiries|leads))\b/.test(text);
  // Do not intercept a homeowner actually requesting work for their own home.
  const buyer = /\b(?:my|our) (?:own )?(?:home|house|flat|condo|hdb|kitchen|bathroom|renovation|property)\b|\b(?:i|we) (?:need|want|plan|would like|are looking) to (?:renovate|hack|build|redo)\b/.test(text);
  return offer && service && audience && !buyer;
}


const sellerRole = (s: string): SenderDesk | null => {
  if (isBusinessListingSolicitation(s)) return "supplier";
  if ((employment.test(s) && !requestsWork.test(s) && !ownSite.test(s)) || /\b(?:we|i) (?:provide|offer|do) (?:floor |wall |floor and wall )tiling\b/.test(s) || tradeOffer.test(s) || offersLabour.test(s) || lookingForCrew.test(s)) return "job_subcon";
  if (pitchingProducts.some(r => r.test(s)) || pitchingBusiness.some(r => r.test(s))) return "supplier";
  if (materialsOffer.test(s) && !needSupplier.test(s)) return "supplier";
  return null;
};

function buyerProvidesMaterials(current: string, buyer: boolean) {
  return selfSupply.test(current) && (/\b(?:supply|supplying|provide|providing|buy|buying|source|sourcing) (?:my |our )?own\b|\b(?:myself|ourselves|installation only|labour only)\b/.test(current) ||
    (buyer && /\b(?:can you (?:quote )?install|i can supply|we will supply|i will supply)\b/.test(current)) ||
    (buyer && /\b(?:my|our|the) (?:condo|hdb|house|bathroom|unit|kitchen)\b/.test(current) && /\b(?:i.m only changing|im only changing|we want to replace|need to replace|for my own|can you install|(?:i|we) (?:want|need|would like|am looking for|are looking for) (?:a |an )?(?:quote|quotation) for (?:my|our) (?:condo|hdb|house|bathroom|unit|kitchen))\b/.test(current) && !/\b(?:catalogue|clients|to contractors|distributor|wholesale|sellers?)\b/.test(current)));
}

export function senderEvidence(content: NormalizedInboundContent, lead?: Lead | null) {
  const inbound = content.recentMeaningfulMessages.filter(m => m.direction === "inbound" && (!lead?.id || !m.leadId || m.leadId===lead.id));
  const text = words(content.currentText);
  const last = inbound.at(-1);
  const lastMatches = last && words(last.body) === text;
  const caption = lastMatches && typeof last.metadata?.caption === "string" ? words(last.metadata.caption) : "";
  const current = caption && caption !== text ? text+" "+caption : text;
  const earlier = (lastMatches ? inbound.slice(0,-1) : inbound)
    .map(m => words(m.body+" "+(typeof m.metadata?.caption==="string" ? m.metadata.caption : "")));
  const explicitClient = /^(?:hi |hello )?(?:(?:i am|im|we are|were) (?:the |a )?(?:clients?|customers?|owners?|homeowners?)|(?:i |we )?(?:need help with (?:my|our|the|a) project|need your services?|want to hire (?:you|your team)))$|(?:我是业主|需要你们帮忙装修)/.test(current);
  const reversedRequest = /\b(?:(?:do you|would you|does your company) (?:need|want|require)|are you looking for|do you have any) (?:a |an |any |some |our )?(?:\w+ ){0,3}(?:contractor|sub ?con(?:tractor)?|jobs?|projects?|supplier|team|crew|workers?|hacking|demolition|materials?|services?)\b/.test(current);
  const askingLimmToBuy = /\b(?:do you|does your company|would you) (?:need|want|require)\b/.test(current);
  const commissionsWork = /\b(?:need|want|looking for|require) (?:a |an )?(?:custom |bespoke )?(?:[a-z0-9]+ ){0,5}(?:built|installed|made|replaced|fixed|repaired) (?:around|for|at|in|on)\b|^need help with (?:my |this |a |the )?project$/.test(current);
  const buyer = explicitClient || commissionsWork || ownSite.test(current) || (!reversedRequest && (requestsWork.test(current) || (!askingLimmToBuy && needSupplier.test(current))));
  const ownMaterials = buyerProvidesMaterials(current, buyer);
  let offer = ownMaterials ? null : sellerRole(current);
  if(!offer && /\b(?:i am|we are|im|were) (?:providing|offering) .{0,65}(?:waste disposal|skip tank|haulage|disposal) services?\b/.test(current))offer="job_subcon";
  if (!offer && /\b(?:we|i|im|were) (?:are |am )?(?:offering|providing) (?:my |our )?services\b/.test(current)) {
    offer = earlier.some(x => tradeTopic.test(x)) ? "job_subcon" : "supplier";
  }

  const previousOffer = earlier.slice().reverse().find(x => sellerRole(x) && !buyerProvidesMaterials(x, false) && !ownSite.test(x) && !requestsWork.test(x));
  const jobContext=earlier.some(x=>employment.test(x) && !requestsWork.test(x) && !ownSite.test(x));
  const previousBuyer = earlier.some(x => /^(?:my |our |a )?(?:walk ?up )?apartment$/.test(x) || ownSite.test(x) || requestsWork.test(x) || buyerProvidesMaterials(x, false));
  const listOfTrades = /^(?:hi |hello |boss )*(?:(?:hacking|demolition|disposal|haulage|plumbing|tiling|painting|electrical|carpentry|renovation) (?:and )?){1,4}(?:hacking|demolition|disposal|haulage|plumbing|tiling|painting|electrical|carpentry|renovation)(?: works?| services?)?$/.test(current);
  const tradeAmbiguity = (reversedRequest || listOfTrades || seekingWork.test(current)) && !buyer;
  return {current, buyer: buyer || ownMaterials, offer, previousOffer:previousOffer && sellerRole(previousOffer),
    previousBuyer, jobContext, tradeAmbiguity};
}
