import { PageHeader } from "@/components/PageHeader";
import { conversionAction } from "@/app/conversion/actions";
import {
  action,
  boundary,
  indicators,
  lanes,
  preferredAfter,
  priority,
  reasons,
  recovery,
  suggestions,
  scopeForQuotation,
  time,
  type Board,
  type Case,
} from "@/lib/cc19/sales";
import { reasons as obligations } from "@/lib/data/sales-desk-repository";
const pill =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-command-line bg-command-card px-3 py-2 text-sm font-medium hover:border-command-gold";
const gold = pill + " border-command-gold/50 text-command-yellow";
const panel =
  "min-w-0 rounded-2xl border border-command-line bg-command-panel2/80 p-4 sm:p-5";
const muted = "text-sm leading-relaxed text-command-muted";
const fm = new Intl.DateTimeFormat("en-SG", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
  timeZone: "Asia/Singapore",
});
const hm = new Intl.DateTimeFormat("en-SG", {
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
  timeZone: "Asia/Singapore",
});
const date = (x?: string) => (x ? fm.format(new Date(x)) : "");
function keyFields(c: Case) {
  return (
    <>
      <input type="hidden" name="id" value={c.id} />
      <input type="hidden" name="stamp" value={c.version} />
      <input type="hidden" name="revision" value={c.rev} />
    </>
  );
}
function mail(c: Case) {
  if (c.mail === "received")
    return (
      (c.route === "backup" ? "Backup" : "Primary") +
      " received · " +
      date(c.arrived)
    );
  if (c.mail === "unverified") return "Provider accepted · receipt pending";
  if (c.mail === "failed") return "Primary failed · check backup";
  return c.mail ? "Delivery pending" : "";
}
function Calendar({ b, c, after }: { b: Board; c?: Case; after?: string }) {
  const setting =
    after && /^([01]\d|2[0-3]):[0-5]\d$/.test(after)
      ? after
      : preferredAfter(c?.plan?.preference);
  const slots = suggestions(b, "site_visit", setting);
  return (
    <section className={panel}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Site visit options · SGT</h2>
        {b.calendar && (
          <span className={muted}>
            Both calendars checked {date(b.calendar.checked)}
          </span>
        )}
      </div>
      {c?.plan?.preference && (
        <p className="mt-2 text-sm text-command-yellow">
          Client preference · {c.plan.preference}
        </p>
      )}
      <form
        className="my-3 flex flex-wrap items-end gap-2"
        action="/conversion"
      >
        {c ? (
          <input type="hidden" name="lead" value={c.id} />
        ) : (
          <input type="hidden" name="view" value="visits" />
        )}
        <label className="grid gap-1 text-sm">
          Earliest start
          <input
            className="min-h-10 rounded-xl border border-command-line bg-command-bg px-3"
            name="after"
            type="time"
            required
            defaultValue={setting}
          />
        </label>
        <button className={pill}>Check options</button>
      </form>
      {!b.calendar || !b.rules ? (
        <p className="text-sm text-command-amber">
          No verified availability. Wait for a fresh calendar check.
        </p>
      ) : (
        <>
          {b.rules.max === 0 && (
            <p className="mb-2 text-sm text-command-amber">
              Daily booking limit is zero. These are calendar gaps only.{" "}
              <a className="underline" href="/appointment-settings">
                Review settings
              </a>{" "}
              before proposing a time.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {slots.map((s) => (
              <div
                className="rounded-xl border border-command-line bg-command-bg/40 px-3 py-2 text-sm"
                key={s.start}
              >
                <span className="font-semibold">
                  {date(s.start)} – {hm.format(new Date(s.end))}
                </span>
                <br />
                <span className={muted}>
                  {s.manual ? "Manual review" : "Recheck before offering"}
                </span>
              </div>
            ))}
            {!slots.length && (
              <p className={muted}>No suitable gap under these hours.</p>
            )}
          </div>
          <p className={muted + " mt-2"}>
            Check the requested day, travel time and both calendars again before
            confirming. No time is reserved.
          </p>
        </>
      )}
    </section>
  );
}
function outcome(c: Case) {
  return (
    <form
      className="grid gap-3 rounded-xl border border-command-line p-3"
      action={conversionAction}
    >
      {keyFields(c)}
      <input type="hidden" name="command" value="record" />
      <label className="grid gap-2 font-medium">
        Record the reason
        <select
          name="reason"
          className="min-h-11 w-full min-w-0 rounded-xl border border-command-line bg-command-bg px-2 text-sm"
          defaultValue=""
          required
        >
          <option value="" disabled>
            Select evidence
          </option>
          {Object.entries(reasons).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label className="flex gap-2 text-sm">
        <input
          name="verified"
          type="checkbox"
          required
          value="yes"
          className="h-5 w-5 shrink-0"
        />
        I checked the evidence. A client’s reason requires their confirmation.
        Silence means cause unknown.
      </label>
      <p className={muted}>
        This changes recovery tracking only. Use Sales Desk to resolve an
        obligation. No message or deal-stage change.
      </p>
      <button className={gold}>Save outcome</button>
    </form>
  );
}
function Detail({
  b,
  c,
  edit,
  after,
}: {
  b: Board;
  c: Case;
  edit: boolean;
  after?: string;
}) {
  const active =
    !c.restricted &&
    c.lane !== "closed" &&
    !c.finished &&
    !c.stopped &&
    !c.closed;
  const p = active ? c.plan : null;
  return (
    <article className="grid gap-4">
      <section className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-semibold">{c.name}</h2>
          <span className={muted}>
            {c.owner} · {c.source} · {date(c.activity)}
          </span>
        </div>
        <p className="mt-2 text-sm font-medium text-command-yellow">
          {lanes[c.lane]}
          {c.due ? " · Due " + date(c.due) : ""}
          {c.job ? " · " + (obligations[c.job] || "Review") : ""}
        </p>
        <p className="my-3 text-base leading-relaxed">
          {active
            ? p?.next || c.detail || "Review the latest conversation."
            : c.outcome
              ? reasons[c.outcome]
              : boundary(c, time(b.now))}
        </p>
        {c.detail && active && p && c.detail !== p.next && (
          <p className={muted + " mb-3"}>{c.detail}</p>
        )}
        {c.mail && <p className={muted + " mb-2"}>Staff alert · {mail(c)}</p>}
        {p && (
          <div className="my-3 grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-command-bg/50 p-3">
              <h3 className="mb-1 text-xs uppercase tracking-wider text-command-muted">
                Conversation guide
              </h3>
              {p.guide}
            </div>
            <div className="rounded-xl bg-command-bg/50 p-3">
              <h3 className="mb-1 text-xs uppercase tracking-wider text-command-muted">
                Verify first
              </h3>
              {p.risk}
            </div>
          </div>
        )}
        <p className="mb-3 text-sm text-command-amber">
          {boundary(c, time(b.now))}
        </p>
        <div className="flex flex-wrap gap-2">
          <a className={gold} href={"/sales-desk?lead=" + c.id}>
            Sales task
          </a>
          <a className={pill} href={"/inbox?lead=" + c.id}>
            Conversation
          </a>
          {edit && active && !p && (
            <form action={conversionAction}>
              {keyFields(c)}
              <button name="command" value="analyse" className={gold}>
                Review evidence with AI
              </button>
            </form>
          )}
        </div>
      </section>
      {active && (
        <section className={panel}>
          <h2 className="font-semibold">
            {p?.comparison
              ? "Price comparison · estimator review"
              : "Preliminary scope · estimator review"}
          </h2>
          {p ? (
            <>
              <p className={muted + " mt-1"}>
                Unpriced working copy. T means message, F means file and p means
                page. PDFs appear first, then images, each in receipt order.
              </p>
              {p.comparison && (
                <div
                  className="mt-3 rounded-xl border border-command-line p-3 text-sm"
                  data-compare-review
                >
                  <strong className="text-command-yellow">
                    Estimator sign-off required
                  </strong>
                  <p className="mt-1">
                    Check the original files against the buyer’s request.
                    Outside terms remain reference material. This review cannot
                    populate a quotation.
                  </p>
                  <p className={muted + " mt-2"}>
                    {[
                      p.comparison.request &&
                        "Pricing request " + p.comparison.request,
                      "Comparison " + p.comparison.query,
                      p.comparison.callback &&
                        "Callback " + p.comparison.callback,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
              )}
              {p.stats.files > 0 && (
                <p className="my-2 text-sm">
                  {p.stats.inspected}/{p.stats.files} files inspected ·{" "}
                  {p.stats.pages} previews
                  {p.stats.partial > 0
                    ? " · " + p.stats.partial + " PDFs sampled"
                    : ""}
                  {p.stats.skipped
                    ? " · " + p.stats.skipped + " need manual checks"
                    : ""}
                </p>
              )}
              {p.manifest?.length ? (
                <div className="my-3 flex flex-wrap gap-2">
                  {p.manifest.map((doc) => (
                    <span
                      key={doc.source}
                      className="rounded-lg border border-command-line px-2 py-1 text-xs text-command-muted"
                    >
                      {doc.source} · {doc.type}
                    </span>
                  ))}
                </div>
              ) : null}
              {p.lines.length ? (
                <ol className="my-3 divide-y divide-command-line">
                  {p.lines.map((line, i) => (
                    <li
                      key={i}
                      className="grid gap-1 py-3 sm:grid-cols-[1fr_1fr] sm:gap-4"
                    >
                      <div>
                        <strong>{line.item}</strong>
                        <p className={muted}>
                          {line.source} ·{" "}
                          {line.basis === "request"
                            ? p.comparison
                              ? "Owner's pricing enquiry"
                              : "Client request"
                            : line.basis === "drawing"
                              ? "Drawing or photo · verify"
                              : "Reference only"}
                        </p>
                      </div>
                      <p className="text-sm">{line.check}</p>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="my-3 text-sm">No specific scope to price yet.</p>
              )}
              {edit && !!scopeForQuotation(c, c.id, c.version) && (
                <a
                  className={gold}
                  href={
                    "/leads/" +
                    c.id +
                    "?conversion=" +
                    c.version +
                    "#quotation-package"
                  }
                >
                  Review in quotation form
                </a>
              )}
            </>
          ) : (
            <p className={muted}>
              No current AI review. Recheck the latest messages and files.
            </p>
          )}
        </section>
      )}
      {active && <Calendar b={b} c={c} after={after} />}
      {edit && !c.restricted && outcome(c)}
    </article>
  );
}
export function ConversionDesk({
  board: b,
  filter: f,
  edit,
  mock,
}: {
  board: Board;
  filter: Record<string, string | undefined>;
  edit: boolean;
  mock: boolean;
}) {
  const now = time(b.now),
    m = indicators(b.items, now);
  const rows = b.items
    .slice()
    .sort(
      (a, c) =>
        priority(c, now) - priority(a, now) ||
        time(c.activity) - time(a.activity),
    );
  const selected = rows.find((c) => c.id === f.lead);
  const groups: Record<string, [string, Case[]]> = {
    recovery: ["Recovery", rows.filter((c) => recovery(c, now))],
    scopes: [
      "Scope sheets",
      rows.filter(
        (c) => !c.restricted && c.lane !== "closed" && !!c.plan?.lines.length,
      ),
    ],
    visits: ["Visits", rows.filter((c) => c.lane === "visit" || c.booked)],
    alerts: ["Staff alerts", rows.filter((c) => c.mail)],
    pending: [
      "Needs AI review",
      rows.filter((c) => !c.restricted && c.lane !== "closed" && !c.plan),
    ],
    all: ["All records", rows],
  };
  const view = f.view && Object.hasOwn(groups, f.view) ? f.view : "recovery";
  const list = groups[view][1];
  const stats = [
    ["Enquiries", m.eligible],
    ["Bookings", m.booked],
    ["Visits verified", m.visited],
    ["Quotes issued", m.quotes],
    ["Accepted", m.accepted],
    ["Won", m.won],
  ];
  return (
    <div className="grid min-w-0 gap-3 [overflow-wrap:anywhere] [&>header]:mb-0">
      <PageHeader
        title="Conversion desk"
        eyebrow={mock ? "Phase 19 · Demo" : "Sales recovery · Phase 19"}
      >
        <a href="/sales-desk" className={pill}>
          Sales Desk
        </a>
      </PageHeader>
      {f.notice && (
        <p
          role="status"
          className="rounded-xl border border-command-line p-3 text-command-yellow"
        >
          {f.notice === "done"
            ? "Saved and verified."
            : f.notice === "pending"
              ? "No verified update yet. Review the source or retry in ten minutes."
              : f.notice === "denied"
                ? "Permission required."
                : "Evidence changed or validation failed. Refresh before retrying."}
        </p>
      )}
      {f.lead ? (
        <>
          <a
            className="text-sm text-command-gold"
            href={"/conversion?view=" + view}
          >
            ← Back to {groups[view][0]}
          </a>
          {selected ? (
            <Detail b={b} c={selected} edit={edit} after={f.after} />
          ) : (
            <p role="alert">Record unavailable. Refresh the desk.</p>
          )}
        </>
      ) : (
        <>
          <section className={panel}>
            <h2 className="text-sm font-semibold text-command-yellow">
              Recorded milestones
            </h2>
            <dl className="my-3 grid grid-cols-3 gap-x-1 gap-y-2 sm:gap-3 xl:grid-cols-6">
              {stats.map(([k, v]) => (
                <div
                  key={k}
                  className="border-l border-command-line pl-2 sm:pl-3"
                >
                  <dt className="text-xs text-command-muted sm:text-sm">{k}</dt>
                  <dd className="text-xl font-semibold tabular-nums sm:text-2xl">
                    {v}
                  </dd>
                </div>
              ))}
            </dl>
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-command-muted">
              <span>
                Booking rate{" "}
                {m.eligible
                  ? ((100 * m.booked) / m.eligible).toFixed(1) + "%"
                  : "—"}
              </span>
              <span>
                Win rate{" "}
                {m.eligible
                  ? ((100 * m.won) / m.eligible).toFixed(1) + "%"
                  : "—"}
              </span>
              <span>
                Quote acceptance{" "}
                {m.quotes
                  ? ((100 * m.accepted) / m.quotes).toFixed(1) + "%"
                  : "—"}
              </span>
            </div>
            <details className="mt-3">
              <summary className="cursor-pointer text-sm font-semibold">
                Reasons and delays
              </summary>
              <div className="mt-2 grid gap-2 text-sm">
                <p className={muted}>
                  Eligible client records only. Missing evidence stays
                  uncounted. Median time to recorded quote{" "}
                  {m.quoteDays === null ? "unavailable" : m.quoteDays + " days"}
                  .
                </p>

                <p>
                  {m.chased} chasing · {m.unresolved} failed deliveries to
                  verify · {m.quiet} waiting over 7 days · {m.rejected} rejected
                  quotations · {m.lost} CRM losses
                </p>
                {m.causes.length ? (
                  m.causes.map((x) => (
                    <p key={x.label}>
                      {x.label} · {x.count}
                    </p>
                  ))
                ) : (
                  <p>No reasons recorded yet. Open a record to classify it.</p>
                )}
                <p className={muted}>
                  Only confirmed reasons count. An unanswered message alone
                  gives no reason for loss.
                </p>
              </div>
            </details>
          </section>
          <nav aria-label="Conversion views" className="flex flex-wrap gap-2">
            {Object.entries(groups).map(([k, [label, items]]) => (
              <a
                key={k}
                href={"/conversion?view=" + k}
                className={k === view ? gold : pill}
                aria-current={k === view ? "page" : undefined}
              >
                {label} <span className="tabular-nums">{items.length}</span>
              </a>
            ))}
          </nav>
          {view === "visits" && <Calendar b={b} after={f.after} />}
          {view === "alerts" && (
            <p className={muted}>
              Latest handoff per contact. A mailbox receipt confirms arrival
              only. Historic failures remain visible until matched.
            </p>
          )}
          {view === "recovery" && (
            <p className={muted}>
              Open obligations and dormant projects with specific scope. Verify
              earlier contact before acting. No automatic outreach.
            </p>
          )}
          <section className={panel + " divide-y divide-command-line !py-0"}>
            {!list.length && <p className="py-5">No matching cases.</p>}
            {list.map((c) => (
              <a
                data-case={c.lane}
                key={c.id}
                href={"/conversion?lead=" + c.id + "&view=" + view}
                className="grid gap-2 py-4 hover:text-command-gold md:grid-cols-[minmax(0,0.7fr)_minmax(0,2fr)_auto] md:gap-5"
              >
                <div>
                  <p className="font-semibold">{c.name}</p>
                  <p className={muted}>
                    {c.owner} · {date(c.activity)}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-command-yellow">
                    {lanes[c.lane]}
                    {c.job && action(c)
                      ? " · " + (obligations[c.job] || "Review")
                      : ""}
                  </p>
                  <p className="mt-1 text-sm leading-relaxed">
                    {view === "alerts"
                      ? mail(c)
                      : c.outcome && c.lane === "closed"
                        ? reasons[c.outcome]
                        : c.restricted || c.lane === "closed"
                          ? boundary(c, now)
                          : c.plan?.next ||
                            c.detail ||
                            "Check the latest record."}
                  </p>
                </div>
                <span className="text-sm text-command-muted">
                  {c.due && action(c)
                    ? (time(c.due) < now ? "Overdue · " : "Due · ") +
                      date(c.due)
                    : "Review"}{" "}
                  ›
                </span>
              </a>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
