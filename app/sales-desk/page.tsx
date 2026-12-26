import { SalesOutcomes } from "@/components/SalesOutcomes";
import { nextReview, closeReview } from "@/lib/cc-sales-evidence";
import { PageHeader } from "@/components/PageHeader";
import { can } from "@/lib/auth/roles";
import { getCurrentProfile } from "@/lib/auth/session";
import {
  getSalesDesk,
  getReplyOutcomes,
  reasons,
  type Task,
} from "@/lib/data/sales-desk-repository";
import { handleTask } from "./actions";
export const dynamic = "force-dynamic";

const button =
  "inline-flex min-h-10 items-center justify-center rounded-xl border border-command-line bg-command-card px-3 py-2 text-sm font-semibold text-command-text hover:border-command-gold/70";
const highlight =
  "inline-flex min-h-10 items-center justify-center rounded-xl border border-command-gold/50 bg-command-gold/10 px-3 py-2 text-sm font-semibold text-command-yellow hover:border-command-gold";
const control =
  "min-h-10 min-w-0 max-w-full rounded-lg border border-command-line bg-command-bg px-2 text-sm text-command-text";
const time = new Intl.DateTimeFormat("en-SG", {
  timeZone: "Asia/Singapore",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});
const at = (d?: string) => (d ? time.format(new Date(d)) : "Pending");
const dollars = (v: number | null) =>
  v == null
    ? "—"
    : "S$" + Number(v).toLocaleString("en-SG", { maximumFractionDigits: 2 });
const titles: Record<string, string> = {
  overdue: "Overdue",
  soon: "Due within 2h",
  planned: "Planned",
  review: "Sender review",
  history: "Older than 30 days",
  closed: "Closed",
};
const promises: Record<string, string> = {
  timing: "Confirm timing",
  callback: "Get back to client",
  quote: "Send quotation",
};
const label = (s?: string | null) => s?.replace(/_/g, " ");
const notices: Record<string, string> = {
  denied: "Your role cannot make this change.",
  saved: "Saved and verified in the sales desk.",
  refresh:
    "Could not verify the change. Check the latest task and your input before trying again.",
};
function Actions({
  item: t,
  view,
  assign,
}: {
  item: Task;
  view: string;
  assign: boolean;
}) {
  const fields = (command: string) => (
    <>
      {Object.entries({
        command,
        id: t.id,
        fingerprint: t.fingerprint,
        revision: t.revision,
        view,
      }).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
    </>
  );
  if (t.result)
    return (
      <form action={handleTask}>
        {fields("reopen")}
        <button className={button}>Reopen task</button>
      </form>
    );
  return (
    <div className="mt-4 grid gap-3 border-t border-command-line/70 pt-3 text-xs text-command-muted xl:grid-cols-3">
      {assign && (
        <form action={handleTask} className="grid min-w-0 content-start gap-2">
          {fields("assign")}
          <label htmlFor={"owner-" + t.id}>Task owner</label>
          <div className="flex flex-wrap gap-2">
            <input
              className={control + " flex-1"}
              id={"owner-" + t.id}
              name="value"
              defaultValue={t.owner}
              maxLength={64}
              required
            />
            <button className={button}>Assign</button>
          </div>
        </form>
      )}
      <form action={handleTask} className="grid min-w-0 content-start gap-2">
        {fields("deadline")}
        <label htmlFor={"date-" + t.id}>Next check in Singapore time</label>
        <div className="flex flex-wrap gap-2">
          <input
            className={control + " flex-1 [color-scheme:dark]"}
            name="value"
            id={"date-" + t.id}
            type="datetime-local"
            required
          />
          <button className={button}>Reschedule</button>
        </div>
      </form>
      <form action={handleTask} className="grid min-w-0 content-start gap-2">
        {fields("close")}
        <label htmlFor={"close-" + t.id}>Resolve this task only</label>
        <div className="flex flex-wrap gap-2">
          <select
            className={control + " flex-1"}
            name="value"
            id={"close-" + t.id}
            defaultValue=""
            required
          >
            <option value="" disabled>
              Choose outcome
            </option>
            <option value="handled">Handled</option>
            <option value="no_action">No action needed</option>
            <option value="duplicate">Duplicate</option>
            <option value="not_client">Non-client</option>
          </select>
          <button className={button}>Close task</button>
        </div>
      </form>
    </div>
  );
}
function Evidence({ item: t }: { item: Task }) {
  const events = [
    ["WhatsApp received", t.incoming],
    ["Reply submitted", t.outgoing],
    [
      "Delivery confirmed for last reply",
      t.received === t.outgoing ? t.received : null,
    ],
    ["Email received", t.mail_in],
    ["Email sent", t.mail_out],
    ["Appointment on calendar", t.booked],
    ["Visit verified by", t.visited],
    ["Quotation sent", t.quoted],
    ["Other issuer or unverified quote", t.partner_quote],
    [
      "Commitment recorded",
      t.commitment === "quote"
        ? t.promised_quote
        : t.commitment
          ? t.pledged_at
          : null,
    ],
  ]
    .filter((e) => e[1])
    .sort((a, b) => Date.parse(b[1]!) - Date.parse(a[1]!));
  return (
    <div className="mt-3 text-sm text-command-muted">
      <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {events.map(([k, v]) => (
          <li
            key={k}
            className="flex min-w-0 flex-col rounded-lg bg-black/20 px-3 py-2"
          >
            <span className="text-xs">{k}</span>
            <span className="mt-1 text-command-text">{at(v!)}</span>
          </li>
        ))}
      </ul>
      {t.booked && !t.visited && (
        <p className="mt-2">
          A calendar entry establishes a booking. Check whether the visit took
          place.
        </p>
      )}
      {t.files ? (
        <p className="mt-2">
          {t.files} verified file{t.files === 1 ? "" : "s"} in CC. Review the
          contents in the lead record.
        </p>
      ) : null}
      {t.score != null && (
        <p className="mt-2">
          Latest recorded reply assessment · {t.score}/100 · {at(t.quality_at)}
        </p>
      )}
      {t.qa && (
        <p className="mt-2 text-command-amber">
          Conversation review · {label(t.qa)}
        </p>
      )}
    </div>
  );
}
function Card({
  item: t,
  view,
  edit,
  assign,
}: {
  item: Task;
  view: string;
  edit: boolean;
  assign: boolean;
}) {
  const urgent = t.tier === "overdue" || t.tier === "soon";
  return (
    <article
      data-task={t.reason}
      className="min-w-0 overflow-hidden rounded-2xl border border-command-line bg-command-panel2/70 p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-56">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
            <span
              className={urgent ? "text-command-amber" : "text-command-cyan"}
            >
              {titles[t.tier]}
            </span>
            <span className="text-command-muted">{t.source}</span>
            {t.paused && (
              <span className="rounded-md border border-command-line px-2 py-0.5 text-command-muted">
                Bot paused
              </span>
            )}
            {t.result && <span>{label(t.result)}</span>}
          </div>
          <h2 className="mt-2 break-words text-lg font-semibold text-command-text [overflow-wrap:anywhere]">
            {t.name || "Enquiry " + t.id.slice(0, 6)}
          </h2>
          <p className="mt-1 text-sm font-medium text-command-yellow">
            {reasons[t.reason] || "Review enquiry"}
          </p>
        </div>
        <div className="min-w-0 text-sm sm:text-right">
          <div className="break-words font-semibold text-command-text">
            {t.owner}
          </div>
          <p className="mt-1 text-command-muted">
            {t.result ? "Last deadline" : "Check by"} {at(t.due)}
          </p>
        </div>
      </div>
      {nextReview(t) && (
        <p className="mt-3 text-sm leading-relaxed text-command-text">
          <strong className="text-command-gold">Staff check</strong>{" "}
          {nextReview(t)}
        </p>
      )}
      {t.detail && (
        <div className="mt-3 rounded-xl bg-black/20 p-3">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-command-muted">
            AI staff note · verify before acting
          </p>
          <p className="mt-1 text-sm leading-relaxed text-command-text">
            {t.detail}
          </p>
        </div>
      )}
      {t.commitment && !t.restricted && (
        <p className="mt-3 rounded-xl border border-command-gold/20 bg-command-gold/5 px-3 py-2 text-sm text-command-text">
          {promises[t.commitment]} · Original follow-up target{" "}
          {at(t.promised_by)}
        </p>
      )}
      {t.issuer && (
        <p className="mt-2 text-sm text-command-muted">
          A costing went out by email. Verify the issuer before recording a LIMM
          quotation or contract.
        </p>
      )}
      {t.restricted && (
        <p className="mt-2 text-sm text-command-muted">
          Held outside sales totals. Verify the sender in the inbox.
        </p>
      )}
      {t.broken && (
        <p className="mt-2 text-sm text-command-muted">
          Check for a later delivery receipt before considering any retry.
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {t.source === "WhatsApp" && (
          <a className={highlight} href={"/inbox?lead=" + t.id}>
            Open conversation
          </a>
        )}
        <a className={button} href={"/leads/" + t.id}>
          Lead record
        </a>
      </div>
      <details className="mt-3 border-t border-command-line/70 pt-3">
        <summary className="cursor-pointer text-sm font-semibold text-command-cyan">
          {edit ? "Evidence and task controls" : "Evidence"}
        </summary>
        <Evidence item={t} />
        {edit && <Actions item={t} view={view} assign={assign} />}
      </details>
    </article>
  );
}
export default async function SalesDesk({
  searchParams,
}: {
  searchParams: Promise<{
    view?: string;
    notice?: string;
    lead?: string;
    q?: string;
  }>;
}) {
  const auth = await getCurrentProfile();
  if (
    !auth.authenticated ||
    !auth.profile ||
    !can(auth.profile.role, "view_all")
  )
    return (
      <p className="p-5" role="alert">
        Sign in to access the sales desk.
      </p>
    );
  const [sp, data, outcomes] = await Promise.all([
    searchParams,
    getSalesDesk(),
    getReplyOutcomes(),
  ]);
  if (!data)
    return (
      <section>
        <PageHeader title="Sales Desk" />
        <p role="alert" className="text-command-amber">
          Sales tasks could not be verified. Your queue may still contain open
          work.
        </p>
        <a className={button + " mt-4"} href="/sales-desk">
          Retry
        </a>
      </section>
    );
  const { stats: s, items } = data;
  const open = items.filter((t) => !t.result);
  const views = [
    [
      "now",
      "Priority",
      open.filter((t) => ["overdue", "soon"].includes(t.tier)),
    ],
    ["next", "Sales steps", open.filter(closeReview)],
    ["planned", "Planned", open.filter((t) => t.tier === "planned")],
    [
      "commitments",
      "Promises",
      open.filter((t) => t.commitment && !t.restricted),
    ],
    [
      "quality",
      "Reply review",
      open.filter(
        (t) =>
          !t.restricted &&
          (t.low_score ||
            t.qa ||
            t.broken ||
            t.chasing ||
            ["quality_review", "review_answer"].includes(t.reason)),
      ),
    ],
    ["review", "Sender review", open.filter((t) => t.restricted)],
    ["history", "Older", open.filter((t) => t.tier === "history")],
    ["closed", "Closed", items.filter((t) => t.result)],
    ["all", "All open", open],
  ] as const;
  const [view, title, subset] = views.find((v) => v[0] === sp.view) ?? views[0];
  const query = String(sp.q || "")
    .trim()
    .toLowerCase()
    .slice(0, 80);
  const shown = sp.lead
    ? items.filter((t) => t.id === sp.lead)
    : query
      ? items.filter((t) =>
          [t.name, t.owner, reasons[t.reason], t.source]
            .join(" ")
            .toLowerCase()
            .includes(query),
        )
      : subset;
  const watching = sp.view === "watch" && !sp.lead && !query;
  const monitor = (data.monitoring ?? []).filter((t) =>
    sp.lead
      ? t.id === sp.lead
      : query
        ? [t.name, t.owner, t.detail, t.source]
            .join(" ")
            .toLowerCase()
            .includes(query)
        : watching,
  );
  const tasks = watching ? [] : shown;
  const edit = can(auth.profile.role, "manage_followups"),
    assign = can(auth.profile.role, "assign_leads");
  const metrics = [
    ["Enquiries", s.enquiries],
    ["Bookings", s.bookings],
    ["Visits verified", s.visits],
    ["Quotes sent", s.quotes],
    ["Accepted", s.accepted],
    ["Won", s.wins],
    ...(s.contracted != null
      ? [
          ["Contract value", dollars(s.contracted)],
          ["Collected", dollars(s.cash)],
        ]
      : []),
  ];
  const evidence = (
    <section
      aria-label="Sales evidence"
      className="rounded-2xl border border-command-line bg-command-card p-4"
    >
      <div className="flex flex-wrap justify-between gap-2 text-xs text-command-muted">
        <h2 className="font-semibold uppercase tracking-widest text-command-gold">
          Active client records
        </h2>
        <span>
          CRM {at(data.lastScan)} · Email and calendar check {at(data.lastSync)}{" "}
          SGT
        </span>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 2xl:grid-cols-8">
        {metrics.map(([k, v]) => (
          <div key={k} className="min-w-0">
            <dt className="text-xs text-command-muted">{k}</dt>
            <dd className="mt-1 break-words text-xl font-semibold tabular-nums text-command-text">
              {v}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs leading-relaxed text-command-muted">
        {s.partners} unverified or partner quotation
        {s.partners === 1 ? "" : "s"} excluded. {s.assessments} recorded reply
        checks. Only verified milestones appear here. A zero can mean missing
        evidence.
      </p>
    </section>
  );
  return (
    <>
      <PageHeader
        title="Sales Desk"
        eyebrow={
          "Follow-through · " +
          (auth.mode === "Mock Mode" ? "Demo" : "LIMM Works")
        }
      >
        <a href="/sales-desk" className={button}>
          Refresh
        </a>
        <a href="/inbox" className={highlight}>
          Inbox
        </a>
      </PageHeader>
      {sp.notice && Object.hasOwn(notices, sp.notice) && (
        <p
          role="status"
          className={
            "mb-3 rounded-xl border border-command-line p-3 text-sm " +
            (sp.notice === "saved"
              ? "text-command-green"
              : "text-command-amber")
          }
        >
          {notices[sp.notice]}
        </p>
      )}
      <div className="hidden md:block">{evidence}</div>
      <details className="md:hidden">
        <summary className="cursor-pointer rounded-xl border border-command-line px-3 py-2 text-sm text-command-gold">
          {s.enquiries} enquiries · {s.quotes} quotes · {s.wins} won
        </summary>
        {evidence}
      </details>
      <SalesOutcomes rows={outcomes} />
      <nav
        aria-label="Sales tasks"
        className="my-4 flex overflow-x-auto gap-2 pb-2 [&>*]:shrink-0 md:flex-wrap"
      >
        {views.map(([v, n, group]) => (
          <a
            key={v}
            className={
              view === v && !sp.lead && !query && !watching ? highlight : button
            }
            aria-current={
              view === v && !sp.lead && !query && !watching ? "page" : undefined
            }
            href={"/sales-desk?view=" + v}
          >
            {n}
            <span className="ml-2 text-xs opacity-80">{group.length}</span>
          </a>
        ))}
        <a
          href="/sales-desk?view=watch"
          aria-current={watching ? "page" : undefined}
          className={watching ? highlight : button}
        >
          Monitoring{" "}
          <span className="ml-2 text-xs opacity-80">
            {data.monitoring?.length || 0}
          </span>
        </a>
      </nav>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">
            {sp.lead
              ? "Selected enquiry"
              : query
                ? "Search results"
                : watching
                  ? "Monitoring"
                  : title}{" "}
            · {tasks.length + monitor.length}
          </h2>
          <p className="mt-1 text-xs text-command-muted">
            Internal deadlines in Singapore time. Task changes never contact
            clients or resume the bot.
          </p>
        </div>
        <form action="/sales-desk" className="flex min-w-0 max-w-full gap-2">
          <input
            className={control}
            aria-label="Search all tasks"
            name="q"
            maxLength={80}
            placeholder="Client, owner or action"
            defaultValue={query}
          />
          <button className={button}>Search</button>
        </form>
      </div>
      {view === "history" && (
        <p className="mb-3 text-sm text-command-muted">
          These conversations are more than 30 days old. Check what happened
          offline before acting.
        </p>
      )}
      <div className="grid min-w-0 gap-3">
        {monitor.map((t) => (
          <article
            key={t.id}
            className="rounded-2xl border border-command-line bg-command-card p-4"
          >
            <p className="text-xs text-command-muted">
              {t.restricted ? "Outside sales" : "Monitoring"} · {t.owner} ·{" "}
              {at(t.activity)} {t.paused ? " · Bot paused" : ""}
            </p>
            <h2 className="my-2 break-words text-lg font-semibold">
              {t.name || "Enquiry " + t.id.slice(0, 6)}
            </h2>
            <p className="mb-3 text-sm leading-relaxed text-command-text">
              {t.detail
                ? "AI staff note · " + t.detail
                : "No outstanding staff obligation detected. Check the conversation for context."}
            </p>
            <a
              className={button}
              href={
                t.source === "WhatsApp"
                  ? "/inbox?lead=" + t.id
                  : "/leads/" + t.id
              }
            >
              Open record
            </a>
          </article>
        ))}
        {tasks.map((t) => (
          <Card key={t.id} item={t} view={view} edit={edit} assign={assign} />
        ))}
      </div>
      {!tasks.length && !monitor.length && (
        <div className="rounded-xl border border-command-line p-6 text-center text-command-muted">
          No matching tasks.{" "}
          <a href="/sales-desk?view=all" className="text-command-cyan">
            See all open tasks
          </a>
        </div>
      )}
    </>
  );
}
