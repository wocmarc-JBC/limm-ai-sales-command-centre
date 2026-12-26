"use server";
import { requirePermission } from "@/lib/auth/session";
import { recordReview, refreshOffer } from "@/lib/data/conversion-repository";
import { reasons, type Reason } from "@/lib/cc19/sales";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

export async function conversionAction(data: FormData) {
  const access = await requirePermission("manage_followups");
  if (!access.ok) redirect("/conversion?notice=denied");
  const get = (name: string) => String(data.get(name) ?? "");
  const id = get("id"),
    stamp = get("stamp"),
    rev = get("revision"),
    why = get("reason") as Reason;
  if (
    !/^[0-9a-f-]{36}$/.test(id) ||
    !/^[0-9a-f]{32}$/.test(stamp) ||
    !/^\d{1,8}$/.test(rev)
  )
    redirect("/conversion?notice=check");
  let ok = false;
  const analyse = get("command") === "analyse";
  try {
    if (analyse) ok = await refreshOffer(id, stamp);
    else if (
      get("command") === "record" &&
      Object.hasOwn(reasons, why) &&
      get("verified") === "yes"
    )
      ok = await recordReview(id, stamp, Number(rev), why);
  } catch {
    console.warn("CC19 operation unavailable");
  }
  revalidatePath("/conversion");
  const notice = ok ? "done" : analyse ? "pending" : "check";
  redirect(`/conversion?lead=${id}&notice=${notice}`);
}
