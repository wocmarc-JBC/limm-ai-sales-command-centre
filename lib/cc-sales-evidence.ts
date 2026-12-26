import type { Task } from "./data/sales-desk-repository";

const counts = [
  "buyers",
  "replied",
  "bookings",
  "visits",
  "quotes",
  "wins",
  "mature",
  "mature_wins",
] as const;
export type Cohort = Record<(typeof counts)[number], number> & {
  engine: string;
};
const versions = ["enquiry-v20.0", "enquiry-v17.5"];
export function cohorts(data: unknown): Cohort[] | null {
  if (!Array.isArray(data) || data.length > versions.length) return null;
  const rows = new Map<string, Cohort>();
  for (const row of data) {
    if (
      !row ||
      !versions.includes(row.engine) ||
      rows.has(row.engine) ||
      !row.buyers ||
      !counts.every(
        (k) =>
          Number.isSafeInteger(row[k]) && row[k] >= 0 && row[k] <= row.buyers,
      ) ||
      row.mature_wins > Math.min(row.wins, row.mature)
    )
      return null;
    rows.set(row.engine, row);
  }
  return versions.map(
    (engine) =>
      rows.get(engine) || {
        engine,
        buyers: 0,
        replied: 0,
        bookings: 0,
        visits: 0,
        quotes: 0,
        wins: 0,
        mature: 0,
        mature_wins: 0,
      },
  );
}
export function winRate(c: Cohort) {
  return c.mature === 0
    ? "Awaiting 30 days"
    : ((c.mature_wins * 100) / c.mature).toFixed(1) +
        "% · " +
        c.mature_wins +
        " of " +
        c.mature;
}
export function nextReview(t: Task): string {
  if (t.result || t.restricted) return "";
  if (t.broken)
    return "Check delivery and the permitted contact channel before making another attempt.";
  if (t.issuer || t.reason === "check_issuer")
    return "Separate the owner’s request from the other firm’s inclusions. Verify the issuer and the original documents with the estimator.";
  if (t.chasing || t.commitment === "callback")
    return "Check for a staff reply outside CC. Resolve the outstanding question before asking for more information.";
  if (t.commitment === "timing" || t.reason === "confirm_timing")
    return "Check site access and both calendars. Confirm the agreed time with the team before recording a booking.";
  if (t.reason === "visit_check")
    return "Check attendance and record what the customer agreed to next. A calendar entry alone cannot verify a visit.";
  if (
    t.commitment === "quote" ||
    ["quote_promise", "verify_quote", "prepare_quote"].includes(t.reason)
  )
    return "Check the promised deadline and any quote sent outside CC. Compare supplied items, exclusions and revisions with the estimator.";
  if (t.reason === "quote_followup")
    return "Check the latest version and whether the customer raised a concern about scope, timing or cost. Resolve one concern first.";
  if (t.reason === "check_files" || (t.files && !t.quoted))
    return "Check the latest drawing revision against the customer’s requested changes. Flag any assumptions for the estimator.";
  return "";
}
export const closeReview = (t: Task) =>
  !t.restricted &&
  !t.result &&
  !t.broken &&
  !t.issuer &&
  (Boolean(t.commitment) ||
    [
      "confirm_timing",
      "visit_check",
      "quote_promise",
      "prepare_quote",
      "quote_followup",
      "verify_quote",
      "client_chasing",
      "check_files",
    ].includes(t.reason));
