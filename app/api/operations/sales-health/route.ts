import { getSupabaseAdminClient } from "@/lib/data/supabase-admin";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  try {
    const client = getSupabaseAdminClient();
    if (client) {
      const { data, error } = await client.rpc("cc18_health");
      if (!error && data?.version === "18.0") {
        const ready =
          data.enabled === true &&
          data.gatePassed === true &&
          data.scanning === true;
        return Response.json(
          {
            version: "18.0",
            ready,
            scanning: data.scanning === true,
            gatePassed: data.gatePassed === true,
          },
          { headers, status: ready ? 200 : 503 },
        );
      }
    }
  } catch {}
  return Response.json(
    { version: "18.0", ready: false },
    { headers, status: 503 },
  );
}
