import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
for (const route of ["whatsapp/webhook", "operations/whatsapp-jobs"]) {
  const base = path.resolve(".next/server/app/api", route);
  const manifest = JSON.parse(
    readFileSync(path.join(base, "route.js.nft.json"), "utf8"),
  );
  const files = new Set(manifest.files.map((f) => path.resolve(base, f)));
  for (const expected of [
    "lib/cc-pdf-worker.cjs",
    "node_modules/@hyzyla/pdfium/dist/pdfium.wasm",
    "node_modules/@hyzyla/pdfium/dist/index.cjs",
    "node_modules/@hyzyla/pdfium/package.json",
    "node_modules/sharp/package.json",
  ]) {
    const actual = path.resolve(expected);
    assert(
      files.has(actual) && existsSync(actual),
      route + " missing " + expected,
    );
  }
}
console.log(
  "CC_BUNDLES PASS inbound and retry workers contain the PDF renderer and image processor",
);
