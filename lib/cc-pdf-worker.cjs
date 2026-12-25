// No network or third-party URLs. Parse a local PDF in a bounded worker, never open links or run PDF actions.
const { workerData, parentPort } = require("node:worker_threads");
const { PDFiumLibrary } = require("@hyzyla/pdfium");
(async function raster() {
  const engine = await PDFiumLibrary.init();
  try {
    const doc = await engine.loadDocument(new Uint8Array(workerData));
    try {
      const page = doc.getPage(0);
      const { originalWidth: w, originalHeight: h } = page.getOriginalSize();
      if (!(w >= 10 && h >= 10 && Math.max(w, h) < 15000))
        throw Error("invalid_size");
      const out = await page.render({
        scale: 720 / Math.max(w, h),
        colorSpace: "RGBA",
        renderFormFields: false,
        render: "bitmap",
      });
      if (
        !out.width ||
        !out.height ||
        out.width > 768 ||
        out.height > 768 ||
        out.data.length !== out.width * out.height * 4
      )
        throw Error("invalid_bitmap");
      parentPort.postMessage({
        width: out.width,
        height: out.height,
        data: out.data,
      });
    } finally {
      doc.destroy();
    }
  } finally {
    engine.destroy();
  }
})().catch(() => parentPort.postMessage(null));
