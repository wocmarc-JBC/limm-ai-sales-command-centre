import type { LeadMessage } from "@/lib/types";

export function isPassiveIntakeOffer(text: string) {
  return /\binitial project review\b/i.test(text) &&
    /\b(?:i|we) (?:can|could|will|would|am happy to) (?:share|send|provide)\b/i.test(text) &&
    !/\?/.test(text);
}

export function isExplicitTimelineQuestion(text: string) {
  return /\b(?:how long|when can|how soon|how many (?:days|weeks|months)|can (?:you|we|it|this) (?:finish|complete|start)|(?:finish|complete) (?:within|by|in)|timeline\s*\?|cannot finish|can't finish|\d+\s*(?:weeks?|months?).{0,25}(?:finish|complete|enough))\b/i.test(text) ||
    (/\?/.test(text) && /\b(?:timeline|finish|complete|duration|start)\b/i.test(text));
}

const planWords = /\b(?:floor\s*plan|floorplan|layout drawing|piling plan|drawing)\b/i;
const photoWords = /\b(?:site photos?|site pictures?|site images?)\b/i;
const futureOrNegative = /\b(?:can|could|will|would|may|shall|not|haven't|hasn't|yet|later|tomorrow|need to|want to|planning to)\b/i;

export function fileClaim(text: string, kind: "plan" | "photo") {
  const words = kind === "plan" ? planWords : /\b(?:photos?|pictures?|images?)\b/i;
  return words.test(text) && !futureOrNegative.test(text) &&
    /\b(?:already (?:sent|shared|uploaded|attached)|(?:sent|shared|uploaded|attached) (?:the |my |our |a )?|(?:sent|shared|uploaded|attached) already)\b/i.test(text);
}

export function attachmentEvidence(message: LeadMessage) {
  const metadata = message.metadata ?? {};
  const type = String(metadata.messageType ?? "").toLowerCase();
  const mime = String(metadata.mimeType ?? "").toLowerCase();
  const description = [message.body, metadata.caption, metadata.filename, metadata.fileCategory].filter(Boolean).join(" ");
  const attachment = ["image", "document"].includes(type) || mime.startsWith("image/") || /application\/pdf/.test(mime);
  const plan = attachment && (planWords.test(description) || metadata.fileCategory === "floor_plan");
  const photo = attachment && !plan && (photoWords.test(description) || metadata.fileCategory === "site_photos");
  return { plan, photo, attachment };
}

export function hasPilingContext(text: string) {
  return /\b(?:micro\s*piles?|micropiling|piling|driven piles?|boreholes?|geotechnical|soil investigation|pile design)\b/i.test(text);
}

export function isPilingReview(text: string, previousInbound: string) {
  return hasPilingContext(text) || (hasPilingContext(previousInbound) &&
    /\b(?:quote|quotation|price|cost|estimate|reconstruct(?:ion|ing)?|rebuild|storeys?|levels?|foundation|depth|diameter|specifications?|scope)\b/i.test(text));
}

// Echo only dimensions explicitly supplied by the sender; never infer a pile
// count, design, engineering requirement, approval or construction price.
export function pilingSpecs(text: string) {
  const type = /\bdriven\s+micro\s*piles?\b/i.test(text) ? "driven micropiles"
    : /\bmicro\s*piles?\b/i.test(text) ? "micropiles" : "piling";
  const diameter = text.match(/\b(\d{2,4})\s*mm\b/i)?.[1];
  const depth = text.match(/\b(\d{1,2}(?:\.\d+)?)\s*m\s*(?:depth|deep)\b|\bdepth(?:\s+of)?(?:\s+(?:about|estimated|approximately|around|is|at))*\s+(\d{1,2}(?:\.\d+)?)\s*m\b/i);
  const count = text.match(/\b(\d{1,3})\s*(?:pcs?|pieces?)?(?:\s+\d{2,4}\s*mm)?\s+(?:driven\s+)?(?:micro\s*)?piles?\b/i)?.[1];
  const details = [count ? count + " piles" : "", diameter ? diameter + " mm diameter" : "", depth ? (depth[1] || depth[2]) + " m stated depth" : ""].filter(Boolean);
  return type + (details.length ? " (" + details.join(", ") + ")" : "");
}
