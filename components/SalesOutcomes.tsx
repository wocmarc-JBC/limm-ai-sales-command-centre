import { type Cohort, winRate } from "@/lib/cc-sales-evidence";

export function SalesOutcomes({ rows }: { rows: Cohort[] | null }) {
  return (
    <details
      data-outcomes="20"
      className="mt-3 rounded-2xl border border-command-line bg-command-card text-command-text"
    >
      <summary className="cursor-pointer rounded-2xl px-4 py-3 text-sm font-semibold text-command-gold">
        After an AI reply{" "}
        <span className="ml-2 inline-block text-xs font-normal text-command-muted">
          {!rows
            ? "Data unavailable"
            : rows[0].buyers
              ? rows[0].buyers +
                " buyers · " +
                rows[0].quotes +
                " quotes · " +
                rows[0].wins +
                " won"
              : "Awaiting first delivery on v20"}
        </span>
      </summary>
      {rows ? (
        <div className="px-4 pb-4">
          <p className="mb-4 text-xs leading-relaxed text-command-muted">
            Each buyer enters once, on the first verified delivery by one of
            these planners. Replies cover seven days. The other milestones cover
            30 days, including any staff work. The win rate uses only buyers
            with 30 days of observation.
          </p>
          <div className="grid gap-3 xl:grid-cols-2">
            {rows.map((r) => (
              <section
                className="rounded-xl border border-command-line p-3"
                key={r.engine}
              >
                <h3 className="mb-3 font-semibold">
                  {r.engine === "enquiry-v20.0"
                    ? "Sales planner · v20"
                    : "Previous planner · v17.5"}
                </h3>
                {r.buyers ? (
                  <>
                    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                      {(
                        [
                          ["Buyers reached", r.buyers],
                          ["Replied", r.replied],
                          ["Bookings", r.bookings],
                          ["Visits completed", r.visits],
                          ["Quotes sent", r.quotes],
                          ["Won", r.wins],
                        ] as const
                      ).map(([k, n]) => (
                        <div key={k}>
                          <dt className="text-xs text-command-muted">{k}</dt>
                          <dd className="mt-1 text-lg tabular-nums">{n}</dd>
                        </div>
                      ))}
                    </dl>
                    <p className="mt-3 border-t border-command-line pt-3 text-xs text-command-muted">
                      30-day win rate{" "}
                      <span className="ml-2 font-semibold text-command-yellow">
                        {winRate(r)}
                      </span>
                    </p>
                  </>
                ) : (
                  <p className="text-sm text-command-muted">
                    No qualifying buyer deliveries yet.
                  </p>
                )}
              </section>
            ))}
          </div>
          <p className="mt-3 text-xs leading-relaxed text-command-muted">
            A booking needs a provider record or customer acceptance. Visits
            require a completed appointment. Wins require a CRM win and a linked
            project with confirmed value. Unrecorded activity can be missing.
            These counts cannot establish what caused a sale.
          </p>
          <a
            href="/sales-desk?view=next"
            className="mt-3 inline-block text-sm font-semibold text-command-gold underline underline-offset-4"
          >
            Review outstanding sales steps
          </a>
        </div>
      ) : (
        <p className="px-4 pb-4 text-sm text-command-amber">
          Unable to verify delivery and sales outcomes. Refresh the desk to try
          again.
        </p>
      )}
    </details>
  );
}
