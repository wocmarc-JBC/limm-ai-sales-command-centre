import { getSupabaseAdminClient } from "@/lib/data/supabase-admin";
import { runOffer } from "@/lib/data/conversion-repository";
import { authorizeReliabilityScheduler } from "@/lib/reliability-scheduler-auth";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 240;
export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    if ((await authorizeReliabilityScheduler(request)) !== "vercel_cron")
      return Response.json({ ok: false }, { status: 401, headers });
    console.info("CC19 scheduled scan started");
    const client = getSupabaseAdminClient();
    if (!client) throw Error("unavailable");
    const health = await client.rpc("cc19_health");
    if (
      health.error ||
      !health.data ||
      (health.data.enabled && health.data.ai_paused !== false)
    )
      throw Error("paused");
    const result = await client.rpc("cc19_todo");
    if (result.error || !Array.isArray(result.data)) throw Error("queue");
    const queue = result.data as { id: string; version: string }[];
    const deadline = Date.now() + 105000;
    let done = 0,
      next = 0;
    const worker = async () => {
      while (next < queue.length && Date.now() < deadline) {
        const p = queue[next++];
        if (await runOffer(p.id, p.version, true)) done++;
      }
    };
    await worker();
    console.info("CC19 scheduled scan verified", done, queue.length);
    const ok = done === queue.length;
    return Response.json(
      { ok, reviewed: done, pending: queue.length - done },
      { headers, status: ok ? 200 : 503 },
    );
  } catch {
    console.warn("CC19 scheduled review unavailable");
    return Response.json(
      { ok: false, error: "review_unavailable" },
      { headers, status: 503 },
    );
  }
}
