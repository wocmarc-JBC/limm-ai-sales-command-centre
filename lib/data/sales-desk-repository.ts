import "server-only";
import { cohorts, type Cohort } from "../cc-sales-evidence";
export async function getReplyOutcomes(): Promise<Cohort[] | null> {
  if (getDataMode() === "Mock Mode")
    return cohorts([
      {
        engine: "enquiry-v20.0",
        buyers: 4,
        replied: 3,
        bookings: 2,
        visits: 1,
        quotes: 1,
        wins: 0,
        mature: 0,
        mature_wins: 0,
      },
    ]);
  try {
    const client = await getSupabaseServerClient();
    if (!client) return null;
    const { data, error } = await client
      .rpc("cc20_sales_outcomes")
      .abortSignal(AbortSignal.timeout(4000));
    return error ? null : cohorts(data);
  } catch {
    return null;
  }
}
import { getDataMode } from "./data-source";
import { getSupabaseServerClient } from "./supabase-server";
import { createAuditLog } from "./audit-repository";

export const reasons: Record<string, string> = {
  client_chasing: "Client asked for an update",
  delivery_failure: "Check the failed delivery",
  check_issuer: "Verify who issued the quotation",
  quality_review: "Review the reply",
  verify_quote: "Confirm the quotation went out",
  quote_promise: "Check the promised quotation",
  client_email: "Check the client’s email",
  check_files: "Review the new attachment",
  client_waiting: "Review the latest client message",
  confirm_timing: "Confirm the proposed time",
  callback: "Check the promised follow-up",
  escalation: "Review the handoff",
  verify_win: "Verify the contract date",
  verify_contract: "Check the signed agreement",
  quote_followup: "Review the sent quotation",
  visit_check: "Verify the appointment outcome",
  prepare_quote: "Review quotation readiness",
  followup: "Check the scheduled follow-up",
  new_enquiry: "Review the new enquiry",
  review_answer: "Check whether we answered the question",
  verify_route: "Verify the sender before proceeding",
};
export type Task = {
  detail?: string;
  id: string;
  name: string;
  owner: string;
  source: string;
  reason: string;
  revision: number;
  fingerprint: string;
  due: string;
  tier: string;
  activity: string;
  result?: string | null;
  paused?: boolean;
  restricted?: boolean;
  broken?: boolean;
  chasing?: boolean;
  issuer?: boolean;
  waiting?: boolean;
  needs_marcus?: boolean;
  commitment?: string;
  promised_by?: string;
  pledged_at?: string;
  promised_quote?: string;
  incoming?: string;
  outgoing?: string;
  received?: string;
  mail_in?: string;
  mail_out?: string;
  visited?: string;
  booked?: string;
  quoted?: string;
  partner_quote?: string;
  files?: number;
  score?: number;
  qa?: string;
  low_score?: boolean;
  quality_at?: string;
};
export type Desk = {
  now: string;
  lastScan?: string;
  lastSync?: string;
  stats: {
    enquiries: number;
    bookings: number;
    visits: number;
    quotes: number;
    partners: number;
    accepted: number;
    wins: number;
    contracted: number | null;
    cash: number | null;
    flags: number;
    assessments: number;
  };
  items: Task[];
  monitoring?: Pick<
    Task,
    | "name"
    | "id"
    | "source"
    | "activity"
    | "detail"
    | "restricted"
    | "owner"
    | "paused"
  >[];
};
export type Command = {
  id: string;
  revision: number;
  fingerprint: string;
  command: string;
  value: string;
};
const mock = globalThis as typeof globalThis & { mock18?: Desk };
function demo(): Desk {
  const now = Date.now(),
    at = (h: number) => new Date(now + h * 3600000).toISOString();
  const items = [
    ["client_chasing", "overdue", "HDB kitchen review"],
    ["quote_promise", "soon", "Condo renovation"],
    ["check_issuer", "planned", "Landed project"],
    ["verify_route", "review", "Unverified sender"],
    ["delivery_failure", "history", "Earlier enquiry"],
  ].map(([reason, tier, name], i) => ({
    id: "00000000-0000-4000-a000-00000000000" + i,
    owner: "Marcus",
    name,
    source: "WhatsApp",
    revision: 0,
    fingerprint: "d".repeat(32),
    reason,
    detail:
      i === 0
        ? "Check the outstanding kitchen quotation. The client has asked for a progress update."
        : undefined,
    tier,
    due: at([-2, 1, 26, 4, -900][i]),
    activity: at(-4),
    incoming: at(-5),
    paused: i === 0,
    restricted: i === 3,
    chasing: i === 0,
    commitment: i === 1 ? "quote" : undefined,
    promised_by: i === 1 ? at(1) : undefined,
    partner_quote: i === 2 ? at(-3) : undefined,
    issuer: i === 2,
    broken: i === 4,
  }));
  return (mock.mock18 ??= {
    now: at(0),
    lastSync: at(0),
    lastScan: at(0),
    items,
    monitoring: [
      {
        id: "00000000-0000-4000-a000-000000000009",
        name: "Waiting for floor plan",
        source: "WhatsApp",
        activity: at(-5),
        owner: "Marcus",
        detail:
          "The client was asked for a floor plan. Wait for the file before reviewing the kitchen.",
      },
    ],
    stats: {
      enquiries: 4,
      bookings: 2,
      visits: 1,
      quotes: 0,
      accepted: 0,
      wins: 0,
      contracted: 0,
      cash: 0,
      partners: 1,
      flags: 0,
      assessments: 3,
    },
  });
}
export async function getSalesDesk(): Promise<Desk | null> {
  if (getDataMode() === "Mock Mode") return structuredClone(demo());
  try {
    const client = await getSupabaseServerClient();
    if (!client) return null;
    const { data, error } = await client.rpc("cc18_board");
    if (error || !data?.stats || !Array.isArray(data.items)) return null;
    return data as Desk;
  } catch {
    return null;
  }
}
export async function updateSalesTask(change: Command) {
  const { id, revision, fingerprint, command, value } = change;
  if (
    !/^[a-f0-9-]{36}$/i.test(id) ||
    !Number.isSafeInteger(revision) ||
    revision < 0 ||
    !/^[a-f0-9]{32}$/.test(fingerprint) ||
    !["assign", "deadline", "close", "reopen"].includes(command)
  )
    return false;
  if (command === "assign" && !/^[\p{L}][\p{L} .'-]{0,63}$/u.test(value))
    return false;
  if (
    command === "close" &&
    !["handled", "no_action", "duplicate", "not_client"].includes(value)
  )
    return false;
  if (
    command === "deadline" &&
    (!Number.isFinite(Date.parse(value)) ||
      Date.parse(value) <= Date.now() ||
      Date.parse(value) > Date.now() + 365 * 86400000)
  )
    return false;
  if (getDataMode() === "Supabase Mode") {
    const client = await getSupabaseServerClient();
    if (!client) return false;
    // In production the RPC writes the audit row atomically with the edit.
    const { data, error } = await client.rpc("cc18_change", {
      p_id: id,
      p_fingerprint: fingerprint,
      p_revision: revision,
      p_command: command,
      p_value: value,
    });
    if (error || data?.id !== id || data?.revision !== revision + 1)
      return false;
  } else {
    const item = demo().items.find((x) => x.id === id);
    if (
      !item ||
      item.revision !== revision ||
      item.fingerprint !== fingerprint ||
      Boolean(item.result) !== (command === "reopen")
    )
      return false;
    if (command === "assign") item.owner = value;
    if (command === "deadline") item.due = value;
    if (command === "close") item.result = value;
    if (command === "reopen") item.result = null;
    item.tier = item.result
      ? "closed"
      : item.restricted
        ? "review"
        : Date.parse(item.due) < Date.now()
          ? "overdue"
          : Date.parse(item.due) < Date.now() + 7200000
            ? "soon"
            : "planned";
    item.revision++;
    await createAuditLog({
      action: "cc18_" + command,
      entityType: "lead",
      entityId: id,
      summary: "Demo sales task updated",
    });
  }
  const read = (await getSalesDesk())?.items.find((x) => x.id === id);
  return (
    !!read &&
    read.fingerprint === fingerprint &&
    read.revision === revision + 1 &&
    (command === "assign"
      ? read.owner === value
      : command === "deadline"
        ? Date.parse(read.due) === Date.parse(value)
        : command === "close"
          ? read.result === value
          : !read.result)
  );
}
