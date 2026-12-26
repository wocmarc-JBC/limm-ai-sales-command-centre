import { getSupabaseAdminClient } from "@/lib/data/supabase-admin";
import { operatorMailConfig } from "@/lib/cc-operator-mail";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export async function GET() {
  const headers = { "Cache-Control": "private, no-store" };
  console.info("CC19 health requested");
  try {
    const admin = getSupabaseAdminClient();
    if (admin) {
      const { error, data } = await admin.rpc("cc19_health");
      if (!error && data) {
        const ai = !!process.env.OPENAI_API_KEY && data.ai_paused === false;
        const alerts = operatorMailConfig().configured;
        const ready = !!(
          data.enabled &&
          data.approved &&
          data.desk &&
          ai &&
          alerts &&
          data.calendar
        );
        console.info("CC19 health checked", ready);
        return Response.json(
          {
            version: "19.0",
            enabled: !!data.enabled,
            approved: !!data.approved,
            calendar: !!data.calendar,
            desk: !!data.desk,
            ai,
            alerts,
            ready,
          },
          { headers, status: ready ? 200 : 503 },
        );
      }
    }
  } catch {
    console.warn("CC19 health unavailable");
  }
  return Response.json(
    { version: "19.0", ready: false },
    { headers, status: 503 },
  );
}
