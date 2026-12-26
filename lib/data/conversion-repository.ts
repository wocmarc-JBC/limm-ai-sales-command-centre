import "server-only";
import { getDataMode } from "./data-source";
import { getSupabaseServerClient } from "./supabase-server";
import { getSupabaseAdminClient } from "./supabase-admin";
import { defaultAppointmentSettings } from "../appointment-engine";
import {
  proofFor,
  reasons,
  type Board,
  type Case,
  type Reason,
} from "../cc19/sales";
import { review, type Packet } from "../cc19/analysis";
import { createAuditLog } from "./audit-repository";

const memory = globalThis as typeof globalThis & { mock19?: Board };
function demo(): Board {
  const base = Date.now(),
    at = (n: number) => new Date(base + 3600000 * n).toISOString(),
    s = defaultAppointmentSettings;
  const items = (
    ["quote", "visit", "delivery", "watch", "hold", "staff"] as const
  ).map((lane, i) => {
    const caseId = "10000000-0000-4000-8000-00000000000" + i;
    const paused = i === 0 || i === 1;
    return {
      id: caseId,
      version: "a".repeat(32),
      rev: 0,
      lane,
      owner: "Marcus",
      name: [
        "Walkway walls",
        "Kitchen visit",
        "Condo review",
        "Townhouse drawings",
        "Verify company",
        "Owner callback",
      ][i],
      activity: at(-i * 52 - 5),
      incoming: at(-i * 52 - 6),
      outgoing: at(-i * 52 - 5),
      created_at: at(-i * 52 - 8),
      source: "WhatsApp",
      job: i === 3 ? null : "review_answer",
      paused,
      stopped: false,
      won: false,
      issuer: false,
      lost: false,
      finished: false,
      restricted: i === 4,
      broken: i === 2,
      chasing: i === 0,
      files: i === 0 ? 1 : 0,
      mail: i === 2 ? "failed" : i < 2 ? "received" : undefined,
      route: i === 1 ? "backup" : "primary",
      due: at(-4 - i),
      plan:
        i === 4
          ? undefined
          : {
              next: [
                "Check the two walkway walls with the estimator.",
                "Check a later site visit with the team.",
                "Verify the last message reached the owner.",
                "Wait for the drawing.",
                "",
                "Check the callback with Marcus.",
              ][i],
              guide:
                "Review the scope already provided with staff before the conversation.",
              risk: "Check the latest record before proceeding.",
              preference: i === 1 ? "After 3.30 pm" : "",
              comparison:
                i === 5
                  ? {
                      query: "T5",
                      request: "T2",
                      callback: "T7",
                      interval: "in two days",
                      date: "",
                      comparisonTurns: ["T5"],
                      outsideTermsAreReferenceOnly: true,
                    }
                  : undefined,
              lines:
                i === 0
                  ? [
                      {
                        item: "Walkway partition",
                        basis: "request",
                        source: "T2",
                        check: "Verify the wall finish on site",
                      },
                    ]
                  : i === 5
                    ? [
                        {
                          item: "Kitchen counter replacement",
                          source: "T2",
                          basis: "request",
                          check: "Verify length on site.",
                        },
                        {
                          item: "Outside offer specifies a stone top",
                          source: "T5",
                          basis: "context",
                          check: "Compare inclusions with the original offer.",
                        },
                      ]
                    : [],
              stats: {
                files: i === 0 ? 1 : 0,
                skipped: 0,
                inspected: i === 0 ? 1 : 0,
                pages: i === 0 ? 2 : 0,
                partial: 0,
                pdfs: i === 0 ? 1 : 0,
              },
              grade: 9,
            },
    } as Case;
  });
  return (memory.mock19 ??= {
    now: at(0),
    items,
    holds: [],
    calendar: { checked: at(0), until_at: at(280), busy: [], holidays: [] },
    rules: {
      days: s.days,
      types: s.appointmentTypes,
      max: 3,
      notice: 24,
      buffer: 30,
      holiday: "blocked",
      sameDay: "blocked",
      zone: s.timezone,
      approval: true,
      bossRules: [],
    },
  });
}
export async function getConversions(): Promise<Board | null> {
  if (getDataMode() === "Mock Mode") return structuredClone(demo());
  try {
    const c = await getSupabaseServerClient();
    if (!c) return null;
    const { data, error } = await c.rpc("cc19_board");
    if (error || !data?.now || !Array.isArray(data.items)) return null;
    return data as Board;
  } catch {
    return null;
  }
}
export async function recordReview(
  id: string,
  stamp: string,
  expected: number,
  why: Reason,
) {
  if (
    !Object.hasOwn(reasons, why) ||
    !Number.isSafeInteger(expected) ||
    expected < 0 ||
    !/^[a-f0-9]{32}$/.test(stamp) ||
    !/^[a-f0-9-]{36}$/.test(id)
  )
    return false;
  const proof = proofFor(why);
  if (getDataMode() === "Mock Mode") {
    const row = demo().items.find(
      (x) =>
        x.id === id &&
        x.version === stamp &&
        x.rev === expected &&
        !x.restricted,
    );
    if (!row) return false;
    const i = Number(row.id.slice(-1));
    row.evidence = proof;
    row.outcome = why;
    row.rev++;
    row.lane = ["cleared", "reopened"].includes(why)
      ? (["quote", "visit", "delivery", "watch", "hold", "staff"] as const)[i]
      : "closed";
    await createAuditLog({
      actorType: "boss",
      actorName: "Demo",
      action: "cc19_outcome",
      entityType: "lead",
      entityId: id,
      summary: "Demo conversion review",
      metadata: { why, proof },
    });
  } else {
    const c = await getSupabaseServerClient();
    if (!c) return false;
    const r = await c.rpc("cc19_record", {
      target: id,
      stamp,
      expected,
      why,
      proof,
    });
    if (r.error || r.data !== expected + 1) return false;
  }
  return !!(await getConversions())?.items.some(
    (x) =>
      x.id === id &&
      x.rev === expected + 1 &&
      x.outcome === why &&
      x.evidence === proof &&
      x.version === stamp,
  );
}
export async function refreshOffer(id: string, stamp: string) {
  const before = await getConversions(),
    row = before?.items.find((c) => c.id === id && c.version === stamp);
  if (
    !row ||
    row.plan ||
    row.restricted ||
    row.lane === "closed" ||
    row.stopped ||
    getDataMode() !== "Supabase Mode"
  )
    return false;
  return runOffer(id, stamp, false);
}
export async function runOffer(id: string, stamp: string, scheduled: boolean) {
  const client = getSupabaseAdminClient();
  if (!client) return false;
  const reservation = await client.rpc("cc19_reserve", { target: id, stamp });
  if (reservation.error || reservation.data !== true) return false;
  console.info("CC19 reserved internal review");
  const raw = await client.rpc("cc19_input", { target: id });
  if (raw.error || !Array.isArray(raw.data) || raw.data.length !== 1)
    return false;
  const p = raw.data[0] as Packet;
  if (p.id !== id || p.version !== stamp || p.saved) return false;

  const advice = await review(p, 2).catch(async (error: unknown) => {
    if (error instanceof Error && error.message === "quota_unavailable") {
      const pause = await client.rpc("cc19_pause_ai");
      console.warn(
        pause.error || pause.data !== true
          ? "CC19 failed to persist analysis pause"
          : "CC19 internal analysis paused",
      );
    }
    throw error;
  });
  if (advice.grade < 9) return false;
  console.info("CC19 review accepted");
  const save = await client.rpc("cc19_store", {
    batch: [{ id, version: stamp, material: advice }],
  });
  if (save.error || save.data !== 1) return false;
  if (scheduled) {
    const saved = await client.rpc("cc19_input", { target: id });
    const row = saved.data?.[0];
    return (
      !saved.error &&
      row?.version === stamp &&
      row?.saved?.grade === advice.grade &&
      row?.saved?.next === advice.next
    );
  }
  const fresh = (await getConversions())?.items.find(
    (c) => c.id === id && c.version === stamp,
  );
  return (
    fresh?.plan?.grade === advice.grade && fresh?.plan?.next === advice.next
  );
}
