import type { Advice } from "./analysis";
import type { AppointmentSettings } from "@/lib/types";
export const lanes = {
  staff: "Staff follow-up",
  visit: "Appointment",
  quote: "Estimator",
  delivery: "Check delivery",
  watch: "Waiting",
  hold: "Sender review",
  closed: "On hold or closed",
};
export const reasons = {
  other_builder: "Chose another contractor",
  budget: "Budget or price",
  timing: "Timing did not work",
  declined: "Declined without a reason",
  postponed: "Project postponed",
  outside_scope: "Outside our scope",
  incorrect_contact: "Incorrect contact",
  no_reply: "No reply · cause unknown",
  reopened: "Client returned",
  cleared: "Clear classification",
};
export type Reason = keyof typeof reasons;
export type Material = Advice & {
  manifest?: { source: string; type: string }[];
  stats: {
    files: number;
    inspected: number;
    pages: number;
    partial: number;
    skipped: number;
    pdfs: number;
  };
  grade: number;
};
export type Case = {
  id: string;
  name: string;
  owner: string;
  lane: keyof typeof lanes;
  version: string;
  rev: number;
  source: string;
  job: string | null;
  created_at: string;
  activity: string;
  incoming?: string;
  outgoing?: string;
  commitment?: string;
  paused: boolean;
  files: number;
  quote?: string;
  quoted?: string;
  visited?: string;
  booked?: string;
  accepted?: string;
  won: boolean;
  issuer: boolean;
  lost: boolean;
  stopped: boolean;
  plan?: Material;
  detail?: string;
  mail?: "failed" | "received" | "pending" | "unverified";
  arrived?: string;
  triggered?: string;
  route?: string;
  due?: string;
  outcome?: Reason;
  evidence?: string;
  consent?: string;
  restricted: boolean;
  broken: boolean;
  chasing: boolean;
  closed?: string;
  finished: boolean;
  quotation_status?: string;
};
export type Interval = [string, string];
export type Rules = {
  days: AppointmentSettings["days"];
  types: AppointmentSettings["appointmentTypes"];
  max: number;
  notice: number;
  buffer: number;
  holiday: string;
  sameDay: string;
  zone: string;
  approval: boolean;
  bossRules: string[];
};
export type Board = {
  now: string;
  items: Case[];
  rules?: Rules;
  holds: Interval[];
  calendar?: {
    checked: string;
    until_at: string;
    holidays: string[];
    busy: Interval[];
  };
};
export const time = (s?: string) => (s ? Date.parse(s) : 0);
const day = 86400000,
  minute = 60000,
  sg = 8 * 3600000;
export const local = (t: number) => new Date(t + sg).toISOString().slice(0, 10);
export function action(c: Case) {
  return (
    !c.restricted &&
    !c.finished &&
    !c.stopped &&
    !c.closed &&
    ["quote", "delivery", "visit", "staff"].includes(c.lane)
  );
}
export function priority(c: Case, now: number) {
  if (!action(c)) return 0;
  return (
    (c.chasing
      ? 100
      : c.job === "callback" || c.job === "confirm_timing" || c.commitment
        ? 80
        : c.broken
          ? 40
          : 60) +
    (time(c.activity) >= now - 30 * day ? 100 : 0) +
    (c.due && time(c.due) < now ? 10 : 0)
  );
}
export function recovery(c: Case, at: number) {
  if (
    c.stopped ||
    c.closed ||
    c.finished ||
    c.lane === "closed" ||
    c.restricted ||
    c.lane === "hold"
  )
    return false;
  if (c.lane === "watch")
    return (
      !!c.incoming &&
      !!c.outgoing &&
      time(c.activity) <= at - 7 * day &&
      !c.booked &&
      !c.visited &&
      !!(c.files || c.quoted || c.plan?.lines.length)
    );
  return action(c);
}
export function boundary(c: Case, at: number) {
  if (c.restricted || c.lane === "hold")
    return "Verify the sender in Sales Desk. No sales contact.";
  if (c.stopped) return "Contact suppressed. Do not approach.";
  if (c.lane === "closed" || c.closed || c.finished)
    return "No recovery action. Check the recorded outcome.";
  const guard = c.paused ? "Bot paused. Staff review only. " : "";
  if (c.source !== "WhatsApp")
    return guard + "Verify the original channel and permission.";
  const age = at - time(c.incoming);
  if (!c.incoming || age < 0 || age >= day)
    return (
      guard +
      (c.consent === "granted"
        ? "Window closed. Recheck consent and approved template eligibility."
        : "Window closed. No verified template permission here.")
    );
  return (
    guard +
    "Recent inbound. Recheck the conversation in Inbox before any reply."
  );
}
export const externalReasons = [
  "other_builder",
  "budget",
  "timing",
  "postponed",
  "declined",
];
export const proofFor = (reason: Reason) =>
  reason === "no_reply"
    ? "unverified"
    : externalReasons.includes(reason)
      ? "client"
      : "staff";
export function indicators(items: Case[], now: number) {
  const clients = items.filter((c) => !c.restricted && c.lane !== "hold");
  const count = (fn: (x: Case) => unknown) => clients.filter(fn).length;
  const times = clients
    .flatMap((x) =>
      x.quoted && time(x.quoted) >= time(x.created_at)
        ? [(time(x.quoted) - time(x.created_at)) / day]
        : [],
    )
    .sort((a, b) => a - b);
  const causes = Object.keys(reasons)
    .filter((x) => !["reopened", "cleared"].includes(x))
    .map((k) => ({
      label: reasons[k as Reason],
      count: count(
        (c) => c.outcome === k && c.evidence === proofFor(k as Reason),
      ),
    }))
    .filter((x) => x.count > 0);
  return {
    eligible: clients.length,
    booked: count((c) => c.booked),
    visited: count((c) => c.visited),
    quotes: count((c) => c.quoted),
    accepted: count((c) => c.accepted && c.quoted),
    won: count((c) => c.won),
    lost: count((c) => c.lost),
    causes,
    quoteDays: times.length
      ? (
          (times[Math.floor((times.length - 1) / 2)] +
            times[Math.floor(times.length / 2)]) /
          2
        ).toFixed(1)
      : null,
    rejected: count((c) => c.quoted && c.quotation_status === "Rejected"),
    quiet: count(
      (c) => c.lane === "watch" && time(c.activity) <= now - 7 * day,
    ),
    chased: count((c) => action(c) && c.chasing),
    unresolved: count((c) => action(c) && c.broken),
  };
}
const valid = (s: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const hm = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(-2));
export type Option = { start: string; end: string; manual: boolean };
export function suggestions(
  board: Board,
  kind: keyof Rules["types"] = "site_visit",
  after = "00:00",
) {
  const rules = board.rules,
    cal = board.calendar,
    now = time(board.now),
    opts: Option[] = [];
  if (
    !rules ||
    !cal ||
    rules.zone !== "Asia/Singapore" ||
    !valid(after) ||
    !now ||
    !time(cal.checked) ||
    time(cal.checked) > now + 30000 ||
    now - time(cal.checked) >= 120 * minute ||
    !(time(cal.until_at) > now)
  )
    return opts;
  const cfg = rules.types?.[kind],
    duration = cfg?.durationMinutes;
  if (
    !cfg?.enabled ||
    !(duration > 0 && duration <= 720) ||
    ![rules.notice, rules.max, rules.buffer, duration].every(
      (x) => Number.isInteger(x) && x >= 0,
    ) ||
    ![rules.holiday, rules.sameDay].every((x) =>
      ["allowed", "blocked", "approval_required"].includes(x),
    )
  )
    return opts;
  if (
    ![cal.busy, cal.holidays, board.holds, rules.bossRules].every(Array.isArray)
  )
    return opts;
  const busy = [...cal.busy, ...board.holds];
  if (
    !busy.every(
      (x) => Array.isArray(x) && x.length === 2 && time(x[1]) > time(x[0]),
    )
  )
    return opts;
  const start = Date.parse(local(now) + "T00:00:00+08:00");
  const days = [
    "sunday",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
  ];
  for (let i = 0; i < 15 && opts.length < 4; i++) {
    const dayStart = start + day * i,
      key = local(dayStart);
    const wd = new Date(dayStart + sg).getUTCDay();
    const conf = rules.days?.[days[wd]];
    const holiday = cal.holidays.includes(key);
    if (
      !conf?.enabled ||
      !Array.isArray(conf.slots) ||
      (i === 0 && rules.sameDay === "blocked") ||
      (holiday && rules.holiday === "blocked")
    )
      continue;
    if (
      rules.max > 0 &&
      board.holds.filter(([a]) => local(time(a)) === key).length >= rules.max
    )
      continue;
    const manual =
      rules.max === 0 ||
      rules.approval ||
      conf.approvalRequired ||
      cfg.approvalRequired ||
      (holiday && rules.holiday === "approval_required") ||
      (!i && rules.sameDay === "approval_required") ||
      rules.bossRules.length > 0;
    let added = false;
    for (const slot of conf.slots) {
      if (!valid(slot.start) || !valid(slot.end)) continue;
      for (
        let m = Math.max(hm(slot.start), hm(after));
        m + duration <= hm(slot.end);
        m += 15
      ) {
        const a = dayStart + m * minute,
          b = a + duration * minute,
          buffer = rules.buffer * minute;
        if (
          a < now + rules.notice * 3600000 ||
          a - buffer < time(cal.checked) ||
          b + buffer > time(cal.until_at) ||
          busy.some(
            ([from, to]) => a < time(to) + buffer && b > time(from) - buffer,
          )
        )
          continue;
        opts.push({
          start: new Date(a).toISOString(),
          end: new Date(b).toISOString(),
          manual,
        });
        added = true;
        break;
      }
      if (added) break;
    }
  }
  return opts;
}
export function preferredAfter(note?: string) {
  const x = note?.match(
    /\b(?:after|from|past|earliest|no earlier than)?\s*(1[0-2]|[1-9])(?:[.:]([0-5]\d))?\s*([ap])\.?m\b/i,
  );
  if (!x) return "00:00";
  return (
    String(
      (Number(x[1]) % 12) + (x[3].toLowerCase() === "p" ? 12 : 0),
    ).padStart(2, "0") +
    ":" +
    (x[2] || "00")
  );
}

// The link and the receiving page enforce the same conditions. The server
// re-reads the current board. A manually edited URL never imports another case.
export function scopeForQuotation(
  c: Case | null | undefined,
  leadId: string,
  version: string | undefined,
) {
  if (
    !c ||
    !version ||
    c.version !== version ||
    c.id !== leadId ||
    !action(c) ||
    !c.plan ||
    c.plan.comparison ||
    ![9, 10].includes(c.plan.grade)
  )
    return "";
  return c.plan.lines
    .filter(
      (line) =>
        line.basis === "request" &&
        (/^T[1-9]\d*$/.test(line.source) || line.source === "Web"),
    )
    .map((line) => line.item.trim())
    .filter(Boolean)
    .join("\n");
}
