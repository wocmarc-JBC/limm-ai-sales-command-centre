import { getCurrentProfile } from "@/lib/auth/session";
import { can } from "@/lib/auth/roles";
import { getConversions } from "@/lib/data/conversion-repository";
import { getDataMode } from "@/lib/data/data-source";
import { ConversionDesk } from "@/components/ConversionDesk";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 240;

export default async function ConversionPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const a = await getCurrentProfile();
  if (!a.authenticated || !a.profile || !can(a.profile.role, "view_all"))
    return (
      <p className="p-5" role="alert">
        Sign in to access the conversion desk.
      </p>
    );
  const board = await getConversions();
  if (!board)
    return (
      <section className="p-5">
        <h1 className="text-xl">Conversion desk unavailable</h1>
        <p className="my-3 text-command-amber" role="alert">
          Pending actions could not be verified.
        </p>
        <a className="text-command-gold" href="/sales-desk">
          Open Sales Desk
        </a>
      </section>
    );
  return (
    <ConversionDesk
      board={board}
      filter={await searchParams}
      edit={can(a.profile.role, "manage_followups")}
      mock={getDataMode() === "Mock Mode"}
    />
  );
}
