let loaded;
async function library() {
  const url = "/static/pdf.min.mjs";
  const pdf = await (loaded ??= import(/* @vite-ignore */ url));
  pdf.GlobalWorkerOptions.workerSrc = "/static/pdf.worker.min.mjs";
  return pdf;
}

// Extract the text layer locally only after a user starts a search.
export async function indexPDF(src) {
  const pdf = await library(),
    task = pdf.getDocument({ url: src, isEvalSupported: false }),
    rows = [];
  try {
    const doc = await task.promise;
    for (let page = 1; page <= doc.numPages; page++) {
      const p = await doc.getPage(page),
        v = p.getViewport({ scale: 1 });
      const { items } = await p.getTextContent();
      let line;
      for (const item of items) {
        if (!item.str) {
          if (item.hasEOL) line = null;
          continue;
        }
        const [a, b, c, d, tx, ty] = pdf.Util.transform(
          v.transform,
          item.transform,
        );
        const h = Math.hypot(c, d),
          scale = Math.hypot(a, b) || 1;
        const rx = tx + (a / scale) * item.width,
          ry = ty + (b / scale) * item.width;
        const q = (n, max) =>
          Math.max(0, Math.min(1000, Math.round((n / max) * 1000)));
        const x = q(Math.min(tx, rx, tx + c, rx + c), v.width),
          y = q(Math.min(ty, ry, ty + d, ry + d) - 1, v.height),
          r = q(Math.max(tx, rx, tx + c, rx + c), v.width),
          bottom = q(Math.max(ty, ry, ty + d, ry + d) + h * 0.2, v.height);
        if (!line || Math.abs(line.y - y) > 5) {
          line = { page, x, y, r, b: bottom, label: "" };
          rows.push(line);
        }
        line.label += item.str;
        line.x = Math.min(line.x, x);
        line.r = Math.max(line.r, r);
        line.y = Math.min(line.y, y);
        line.b = Math.max(line.b, bottom);
        if (item.hasEOL) line = null;
      }
      p.cleanup();
    }
    return rows;
  } finally {
    await task.destroy();
  }
}
export function pdfPage(canvas, { src, page, loaded: ready, fail }) {
  let stopped = false,
    task;
  async function draw() {
    const pdf = await library();
    if (stopped) return;
    task = pdf.getDocument({ url: src, isEvalSupported: false });
    const doc = await task.promise;
    if (stopped) return;
    const p = await doc.getPage(page);
    if (stopped) return;
    const view = p.getViewport({ scale: 1 });
    const viewport = p.getViewport({
      scale: Math.min(1900 / view.width, 3000 / view.height),
    });
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await p.render({ canvas, viewport }).promise;
    if (!stopped) ready(doc.numPages);
  }
  draw().catch(() => {
    if (!stopped) fail();
  });
  return {
    destroy() {
      stopped = true;
      task?.destroy();
    },
  };
}
