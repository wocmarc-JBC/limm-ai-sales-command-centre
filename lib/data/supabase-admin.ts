import "server-only";

import { createClient } from "@supabase/supabase-js";
import { hasSupabaseEnv } from "./data-source";

export function hasSupabaseAdminEnv() {
  return (
    hasSupabaseEnv() &&
    Boolean(
      process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY,
    )
  );
}

export function getSupabaseAdminClient() {
  if (!hasSupabaseAdminEnv()) return null;

  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY)!,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    },
  );
}

// Use the fixed service endpoint. No user links, redirects or signed URLs. Stop streaming on size mismatch.
export async function downloadPrivate(
  path: string,
  limit: number,
  transport: typeof fetch = fetch,
) {
  const root = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
  const key =
    process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (
    root !== "https://rsdzfzkgkvzfuuyaoymp.supabase.co" ||
    !key ||
    !/^leads\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(
      path,
    ) ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 12 * 1024 * 1024
  )
    throw Error("invalid storage");
  const response = await transport(
    root + "/storage/v1/object/authenticated/client-files/" + path,
    {
      method: "GET",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(5200),
      headers: { apikey: key, Authorization: "Bearer " + key },
    },
  );
  if (!response.ok || !response.body) throw Error("missing");
  const reader = response.body.getReader(),
    pieces: Uint8Array[] = [];
  let n = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      n += chunk.value.length;
      if (n > limit) throw Error("size");
      pieces.push(chunk.value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return Buffer.concat(pieces, n);
}
