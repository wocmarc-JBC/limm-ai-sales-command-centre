// An isolated render of a bounded number of pages. No network or form actions.
const { workerData, parentPort } = require("node:worker_threads");
const { PDFiumLibrary } = require("@hyzyla/pdfium");
(async () => {
  const engine = await PDFiumLibrary.init({
    wasmBinary: new Uint8Array(workerData.wasm),
  });
  try {
    const doc = await engine.loadDocument(new Uint8Array(workerData.data));
    try {
      const count = doc.getPageCount(),
        pages = [];
      if (count < 1) throw Error("empty");
      for (let i = 0; i < Math.min(count, workerData.limit); i++) {
        const p = doc.getPage(i),
          { originalWidth: w, originalHeight: h } = p.getOriginalSize();
        if (!(w >= 10 && h >= 10 && Math.max(w, h) < 15000))
          throw Error("invalid size");
        const bitmap = await p.render({
          scale: 1152 / Math.max(w, h),
          colorSpace: "RGBA",
          renderFormFields: false,
          render: "bitmap",
        });
        if (
          !bitmap.width ||
          !bitmap.height ||
          bitmap.width > 1180 ||
          bitmap.height > 1180 ||
          bitmap.data.length !== 4 * bitmap.width * bitmap.height
        )
          throw Error("bitmap");
        pages.push({
          width: bitmap.width,
          height: bitmap.height,
          data: bitmap.data,
        });
      }
      parentPort.postMessage({ count, pages });
    } finally {
      doc.destroy();
    }
  } finally {
    engine.destroy();
  }
})().catch(() => parentPort.postMessage(null));
