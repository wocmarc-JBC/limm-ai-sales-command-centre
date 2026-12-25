import { getCurrentProfile } from "@/lib/auth/session";
import { getSalesDesk, reasons } from "@/lib/data/sales-desk-repository";
export async function SalesPriority() {
  const auth = await getCurrentProfile();
  if (!auth.authenticated || !auth.profile || auth.mode !== "Supabase Mode")
    return null;
  const data = await getSalesDesk();
  if (!data)
    return (
      <p role="alert" className="mb-4 text-sm text-command-amber">
        Sales desk status unavailable.{" "}
        <a href="/sales-desk" className="underline">
          Check the queue
        </a>
      </p>
    );
  const priority = data.items.filter(
    (t) => t.tier === "overdue" || t.tier === "soon",
  );
  if (!priority.length) return null;
  const next = priority[0];
  return (
    <section
      aria-label="Sales due"
      className="mb-5 rounded-2xl border border-command-gold/35 bg-command-gold/5 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xs font-bold uppercase tracking-widest text-command-gold">
            {priority.length} sales {priority.length === 1 ? "task" : "tasks"}{" "}
            due or approaching
          </h2>
          <a
            className="mt-1 block break-words font-semibold text-command-text hover:underline"
            href={"/sales-desk?lead=" + next.id}
          >
            {next.name || "Client enquiry"} · {reasons[next.reason]}
          </a>
          <p className="mt-1 text-xs text-command-muted">
            {next.owner} · Due{" "}
            {new Date(next.due).toLocaleString("en-SG", {
              timeZone: "Asia/Singapore",
              day: "numeric",
              month: "short",
              hour: "numeric",
              minute: "2-digit",
            })}{" "}
            SGT{next.paused ? " · Bot paused" : ""}
          </p>
        </div>
        <a
          href="/sales-desk"
          className="rounded-xl border border-command-gold/50 px-3 py-2 text-sm font-semibold text-command-yellow"
        >
          Review tasks
        </a>
      </div>
    </section>
  );
}
