"use server";
import { requirePermission } from "@/lib/auth/session";
import { updateSalesTask } from "@/lib/data/sales-desk-repository";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
export async function handleTask(data: FormData) {
  const field = (s: string) => String(data.get(s) ?? "").trim();
  const command = field("command");
  const access = await requirePermission(
    command === "assign" ? "assign_leads" : "manage_followups",
  );
  if (!access.ok) redirect("/sales-desk?notice=denied");
  const value = field("value");
  const input = {
    command,
    id: field("id"),
    revision: Number(field("revision")),
    fingerprint: field("fingerprint"),
    value:
      command === "deadline" && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value)
        ? value + ":00+08:00"
        : value,
  };
  const saved = await updateSalesTask(input).catch(() => false);
  revalidatePath("/sales-desk");
  revalidatePath("/");
  const view = encodeURIComponent(field("view").slice(0, 15));
  redirect(`/sales-desk?view=${view}&notice=${saved ? "saved" : "refresh"}`);
}
