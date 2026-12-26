import "server-only";
import { trustedFile } from "@/lib/cc-visual";
import { downloadPrivate } from "@/lib/data/supabase-admin";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import sharp from "sharp";
type Page = { width: number; height: number; data: Uint8Array };
export type FileRow = Parameters<typeof trustedFile>[0];
export type Frame = { key: string; url: string };
export async function render(data: Buffer, mime: string, limit: number) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 6)
    throw Error("page cap");
  const output: Buffer[] = [];
  async function compact(src: ReturnType<typeof sharp>) {
    const file = await src
      .resize({
        width: 1152,
        height: 1152,
        fit: "inside",
        withoutEnlargement: true,
      })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 84 })
      .toBuffer();
    if (file.length > 1100000) throw Error("preview cap");
    output.push(file);
  }
  if (mime === "application/pdf") {
    if (data.toString("ascii", 0, 5) !== "%PDF-") throw Error("magic");
    const wasm = readFileSync(
      join(process.cwd(), "node_modules/@hyzyla/pdfium/dist/pdfium.wasm"),
    );
    const source = join(process.cwd(), "lib/cc19/reader.cjs");
    if (!readFileSync(join(process.cwd(), "lib/cc19/reader.cjs")).length)
      throw Error("renderer");
    const r = await new Promise<{ pages: Page[]; count: number }>(
      (resolve, reject) => {
        const worker = new Worker(source, {
          workerData: { data, wasm, limit },
          resourceLimits: { maxOldGenerationSizeMb: 192 },
        });
        const timeout = setTimeout(() => {
          void worker.terminate();
          reject(Error("timeout"));
        }, 7000);
        worker.once("message", (msg) => {
          clearTimeout(timeout);
          void worker.terminate();
          if (msg?.pages?.length) resolve(msg);
          else reject(Error("invalid document"));
        });
        worker.once("error", () => {
          clearTimeout(timeout);
          reject(Error("pdf"));
        });
        worker.once("exit", () => {
          clearTimeout(timeout);
          reject(Error("no pages"));
        });
      },
    );
    for (const p of r.pages)
      await compact(
        sharp(Buffer.from(p.data), {
          raw: { width: p.width, height: p.height, channels: 4 },
        }),
      );
    return { output, count: r.count };
  }
  const s = sharp(data, {
    limitInputPixels: 32000000,
    failOn: "warning",
    pages: 1,
  });
  const info = await s.metadata();
  if (
    !["jpeg", "png", "webp"].includes(info.format || "") ||
    "image/" + info.format !== mime ||
    (info.pages || 1) > 1
  )
    throw Error("format");
  await compact(s.rotate());
  return { output, count: 1 };
}
export async function previews(
  files: FileRow[],
  company: string,
  id: string,
  reader = downloadPrivate,
) {
  const frames: Frame[] = [],
    stats = {
      files: files.length,
      inspected: 0,
      skipped: 0,
      pages: 0,
      partial: 0,
      pdfs: 0,
    };
  let used = 0;
  const ordered = [...files].sort(
    (a, b) =>
      Number(b.mime_type === "application/pdf") -
      Number(a.mime_type === "application/pdf"),
  );
  for (const [index, f] of ordered.entries()) {
    if (
      !trustedFile(f, { lead: id, company, message: f.whatsapp_message_id }) ||
      frames.length >= 24 ||
      used + f.file_size_bytes > 48000000
    ) {
      stats.skipped++;
      continue;
    }
    try {
      used += f.file_size_bytes;
      const bytes = await reader(f.storage_path, f.file_size_bytes);
      if (
        bytes.length !== f.file_size_bytes ||
        createHash("sha256").update(bytes).digest("hex") !== f.content_sha256
      )
        throw Error("integrity");
      const pdf = f.mime_type === "application/pdf";
      const { output, count } = await render(
        bytes,
        f.mime_type,
        Math.min(6, 24 - frames.length),
      );
      for (const [i, b] of output.entries())
        frames.push({
          key: "F" + (index + 1) + "p" + (i + 1),
          url: "data:image/jpeg;base64," + b.toString("base64"),
        });
      if (count > output.length) stats.partial++;
      stats.inspected++;
      stats.pages += output.length;
      if (pdf) stats.pdfs++;
    } catch {
      stats.skipped++;
    }
  }
  return { frames, stats };
}
