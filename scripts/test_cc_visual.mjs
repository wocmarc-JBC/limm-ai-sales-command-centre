import "./cc_replay_runtime.mjs";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import sharp from "sharp";
import assert from "node:assert/strict";
import {
  request,
  synthetic,
  contextFor,
  planEnquiry,
} from "./cc_replay_runtime.mjs";
const require = createRequire(import.meta.url);
const {
  reviewFile,
  projectMessages,
  liveVisual,
  needsEvidence,
} = require("@/lib/cc-visual");
for (const name of Object.keys(process.env))
  if (/SUPABASE|RESEND|WHATSAPP|HANDOFF/.test(name)) delete process.env[name];
const real = process.argv.includes("--real");
const svg =
  '<svg width="512" height="384" xmlns="http://www.w3.org/2000/svg"><rect width="512" height="384" fill="white"/><path fill="none" stroke="black" stroke-width="10" d="M20 20h460v340H20Z M180 20v128m0 50v162M20 210h160m0-48h90m45 0h165M340 20v142M340 360v-86m0-48v-64"/><path d="M180 148h50 Q230 198 180 198 M270 162v45Q315 207 315 162 M340 226h48 Q388 274 340 274" fill="none" stroke="black" stroke-width="2"/><text x="36" y="96">BEDROOM</text><text x="230" y="103">KITCHEN</text><text x="235" y="265">LIVING</text><text x="50" y="295">BEDROOM</text><text x="348" y="103">BATH</text></svg>';
const img = await sharp(Buffer.from(svg)).jpeg().toBuffer();
function pdf() {
  const commands =
    "8 w 20 20 460 340 re S 180 20 m 180 160 l S 180 200 m 180 360 l S 20 180 m 180 180 l S 180 210 m 276 210 l S 315 210 m 480 210 l S 338 210 m 338 360 l S BT /F1 14 Tf 42 96 Td (BEDROOM) Tj 0 168 Td (BEDROOM) Tj 170 0 Td (KITCHEN) Tj 150 0 Td (BATH) Tj -124 -165 Td (LIVING ROOM) Tj ET";
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 512 384] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    "<< /Length " +
      commands.length +
      " >>\nstream\n" +
      commands +
      "\nendstream",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n",
    offsets = "0000000000 65535 f \n";
  objs.forEach((x, i) => {
    offsets += String(out.length).padStart(10, "0") + " 00000 n \n";
    out += i + 1 + " 0 obj\n" + x + "\nendobj\n";
  });
  return Buffer.from(
    out +
      "xref\n0 6\n" +
      offsets +
      "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" +
      out.length +
      "\n%%EOF\n",
  );
}
const scope = { company: "org", lead: "local", message: "synthetic1" };
const fixture = (bytes, mime = "image/jpeg") => ({
  source: "whatsapp",
  company_id: "org",
  lead_id: "local",
  whatsapp_message_id: "synthetic1",
  storage_bucket: "client-files",
  storage_path: "leads/local/site-photos/temp.jpg",
  file_category: "site_photos",
  content_sha256: createHash("sha256").update(bytes).digest("hex"),
  integrity_status: "verified",
  file_status: "received",
  voided_at: null,
  file_size_bytes: bytes.length,
  mime_type: mime,
  original_file_name: "PRIVATE.jpeg",
});
let calls = 0,
  reads = 0,
  response = "floor_plan";
const native = globalThis.fetch;
if (!real) process.env.OPENAI_API_KEY = "fake";
globalThis.fetch = async (u, o) => {
  assert.equal(u, "https://api.openai.com/v1/chat/completions");
  const packet = JSON.parse(o.body);
  assert.equal(packet.store, false);
  assert(packet.response_format.json_schema.strict);
  assert(!o.body.includes("PRIVATE"));
  const uri = packet.messages[1].content[0].image_url.url;
  assert(uri.startsWith("data:image/jpeg;base64,"));
  const meta = await sharp(Buffer.from(uri.split(",")[1], "base64")).metadata();
  assert(!meta.exif && meta.width <= 768 && meta.height <= 768);
  calls++;
  if (real) return native(u, o);
  return Response.json({
    choices: [
      {
        finish_reason: "stop",
        message: {
          content: JSON.stringify({
            kind: response,
            confidence: "high",
            feature: "room_layout",
          }),
        },
      },
    ],
  });
};
const read = async () => {
  reads++;
  return img;
};
const f = fixture(img);
for (const delta of [
  { source: "upload" },
  { company_id: "second" },
  { lead_id: "s2" },
  { whatsapp_message_id: "s3" },
  { integrity_status: "flagged" },
  { voided_at: "yesterday" },
  { storage_bucket: "other" },
  { file_status: "voided" },
  { storage_path: "leads/local/../a" },
  { storage_path: "leads/local/other/%252f" },
  { storage_path: "https://invalid.invalid" },
  { file_size_bytes: 40000000 },
  { mime_type: "image/svg+xml" },
  { file_category: "existing_quotation" },
  { original_file_name: "payslip.jpeg" },
]) {
  assert.equal(
    (await reviewFile({ ...f, ...delta }, scope, read)).state,
    "excluded",
    JSON.stringify(delta),
  );
}
assert.equal(reads, 0);
assert.equal(
  (await reviewFile({ ...f, content_sha256: "a".repeat(64) }, scope, read))
    .state,
  "unavailable",
);
assert.equal(
  (await reviewFile({ ...f, mime_type: "application/pdf" }, scope, read)).state,
  "unavailable",
);
assert.equal(calls, 0);
const p = pdf();
const first = await reviewFile(f, scope, read),
  second = await reviewFile(
    fixture(p, "application/pdf"),
    scope,
    async () => p,
  );
assert.equal(first.kind, "floor_plan", JSON.stringify(first));
assert.equal(second.kind, "floor_plan", JSON.stringify(second));
assert.equal(calls, 2);
if (!real) assert.equal(first.feature, "room_layout");
if (!real) {
  const note = synthetic("[WhatsApp image received]", 1);
  note.metadata = {
    messageType: "image",
    filename: "floor-plan.jpg",
    visualKind: "floor_plan",
  };
  const i = request([synthetic("Can you renovate my HDB kitchen?"), note]);
  assert(needsEvidence(i));
  assert.equal(projectMessages(i).length, 1);
  assert(!contextFor(i).facts.plan);
  i.visualEvidence = [{ ...first, providerId: "synthetic1" }];
  assert(contextFor(i).facts.plan);
  assert(
    !contextFor({ ...i, visualEvidence: [{ ...first, providerId: "another" }] })
      .facts.plan,
  );
  assert(
    !contextFor({
      ...i,
      visualEvidence: [
        { ...first, state: "unavailable", providerId: "synthetic1" },
      ],
    }).facts.plan,
  );
  assert(
    !needsEvidence(request([synthetic("We supply laminates and tiles"), note])),
  );
  assert(
    !needsEvidence(
      request([synthetic("I need to renovate my kitchen"), note], {
        isSpam: true,
      }),
    ),
  );
  response = "send_a_message";
  assert.equal((await reviewFile(f, scope, read)).kind, "unknown");
  const absent = await liveVisual(i);
  assert.equal(absent.length, 0);
  const failure = await planEnquiry(
    { ...i, visualEvidence: [] },
    {
      draft: () => {
        throw Error("must hold");
      },
    },
  );
  assert(
    failure.decision.blackBoxTrace.urgentTransfer &&
      !failure.decision.shouldReply,
  );
}
console.log(
  real
    ? "CC_VISUAL_SMOKE PASS JPEG PDF"
    : "PASS private media review, actual raster conversion, authorisation and safe failure",
);
