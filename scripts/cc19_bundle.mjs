// In addition to Next's tracing, bundle the PDFium worker dependencies on the two new routes.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
for (const route of [
  "conversion/page",
  "api/operations/conversion-review/route",
]) {
  const target = path.resolve(".next/server/app", route + ".js.nft.json");
  const base = path.dirname(target);
  const src = JSON.parse(readFileSync(target, "utf8"));
  const included = new Set(src.files);
  for (const file of [
    "lib/cc19/reader.cjs",
    "node_modules/@hyzyla/pdfium/dist/pdfium.wasm",
    "node_modules/@hyzyla/pdfium/dist/index.cjs",
    "node_modules/@hyzyla/pdfium/package.json",
    "node_modules/sharp/package.json",
  ]) {
    assert(existsSync(file));
    included.add(path.relative(base, path.resolve(file)));
  }
  writeFileSync(
    target,
    JSON.stringify({ ...src, files: [...included].sort() }),
  );
  const files = JSON.parse(readFileSync(target, "utf8")).files;
  for (const name of [
    "pdfium.wasm",
    "reader.cjs",
    "pdfium/dist/index.cjs",
    "sharp/package.json",
  ])
    assert(
      files.some(
        (x) => x.endsWith("/" + name) && existsSync(path.resolve(base, x)),
      ),
    );
}
console.log("CC19_BUNDLE_OK • conversion page and review worker");
