// Offline parity probe, not an MCP file endpoint. Run on trusted local files:
// node scripts/resolve-anchors.mjs FILE [sha256:...] < targets.json
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { locateQuote, renderText, textAnchor } from '../web/renderers/text-content.js';
import { textBoxes } from '../web/renderers/media.js';

// Only fresh quote requests: never discard a supplied range or rectangle.
function valid(target) {
  const quote = target?.quote;
  return typeof quote === 'string' && quote.trim() && quote.isWellFormed() && Buffer.byteLength(quote) <= 65536
    && Object.keys(target).every(key => key === 'quote' || key === 'page');
}

async function resolveText(file, bytes, targets) {
  const { JSDOM } = await import('jsdom');
  const { window } = new JSDOM();
  const { document, Node, DOMParser } = window;
  Object.assign(globalThis, { window, document, Node, DOMParser });
  try {
    const text = (await renderText(file, bytes)).textContent;
    return targets.map(target => {
      if (!valid(target) || target.page !== undefined) return { status: 'invalid' };
      const match = locateQuote(text, target.quote);
      if (match.status !== 'resolved') return match;
      return { status: 'resolved', anchor: textAnchor(match.start, target.quote) };
    });
  } finally {
    window.close();
  }
}

// PDF.js exposes run advances, not glyph positions. Never apportion a run by
// character count. Even full-run font metrics need visual confirmation.
function pageMatcher(view, { items, styles }) {
  let text = '';
  const runs = [];
  for (const item of items) {
    const start = text.length;
    text += item.str;
    if (item.str.trim()) runs.push({ item, start, end: text.length });
    if (item.hasEOL) text += '\n';
  }
  return ({ page, quote }) => {
    if (!runs.length) return { status: 'review', reason: 'no-text-layer' };
    const match = locateQuote(text, quote);
    if (match.status !== 'resolved') return match;
    const hits = runs.filter(run => run.start < match.end && run.end > match.start);
    if (hits[0]?.start !== match.start || hits.at(-1)?.end !== match.end) {
      return { status: 'review', reason: 'partial-run' };
    }
    const rects = [];
    for (const { item } of hits) {
      const [a, b, c, d, x, y] = item.transform;
      const style = styles[item.fontName];
      if (item.dir !== 'ltr' || style?.vertical || b || c || !(a > 0 && d > 0 && item.width > 0)) {
        return { status: 'review', reason: 'unsupported-layout' };
      }
      const top = y + d * (style?.ascent || 0.8); // PDF.js default when font metrics are absent.
      const [x1, y1, x2, y2] = view.convertToViewportRectangle([x, top - d, x + item.width, top]);
      if (![x1, x2].every(v => v >= 0 && v <= view.width) || ![y1, y2].every(v => v >= 0 && v <= view.height)) {
        return { status: 'review', reason: 'outside-crop' };
      }
      rects.push({ left: Math.min(x1, x2), top: Math.min(y1, y2), right: Math.max(x1, x2), bottom: Math.max(y1, y2) });
    }
    const boxes = textBoxes({ left: 0, top: 0, width: view.width, height: view.height }, rects);
    if (boxes.length !== hits.length || boxes.length > 4096) return { status: 'review', reason: 'invalid-boxes' };
    return { status: 'review', reason: 'verify-placement', candidate: { kind: 'pdf', page, quote, boxes } };
  };
}

async function resolvePDF(bytes, targets) {
  const { getDocument, VerbosityLevel } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const assets = fileURLToPath(new URL('../../', import.meta.resolve('pdfjs-dist/legacy/build/pdf.mjs')));
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: VerbosityLevel.ERRORS,
    cMapUrl: assets + 'cmaps/', cMapPacked: true, standardFontDataUrl: assets + 'standard_fonts/',
    isEvalSupported: false, enableXfa: false });
  try {
    const doc = await task.promise;
    const results = [], pages = new Map();
    for (const target of targets) {
      const page = target?.page;
      if (!valid(target) || !Number.isInteger(page) || page < 1 || page > doc.numPages) {
        results.push({ status: 'invalid' });
        continue;
      }
      if (!pages.has(page)) {
        try {
          const p = await doc.getPage(page);
          pages.set(page, pageMatcher(p.getViewport({ scale: 1 }), await p.getTextContent()));
          p.cleanup();
        } catch {
          pages.set(page, () => ({ status: 'review', reason: 'unreadable-page' }));
        }
      }
      results.push(pages.get(page)(target));
    }
    return results;
  } finally {
    await task.destroy();
  }
}

async function resolveBatch(file, bytes, targets, expectedHash) {
  if (!Array.isArray(targets)) throw Error('Expected an array of targets');
  const hash = 'sha256:' + createHash('sha256').update(bytes).digest('hex');
  if (expectedHash !== undefined && hash !== expectedHash) throw Error('File content changed');
  if (/\.pdf$/i.test(file)) return { hash, results: await resolvePDF(bytes, targets) };
  if (/\.(md|docx)$/i.test(file)) return { hash, results: await resolveText(file, bytes, targets) };
  throw Error('Expected Markdown, DOCX or PDF');
}

try {
  const [, , file, hash] = process.argv;
  if (!file) throw Error('Usage: node scripts/resolve-anchors.mjs FILE [sha256:...] < targets.json');
  const batch = await resolveBatch(file, readFileSync(file), JSON.parse(readFileSync(0, 'utf8')), hash);
  console.log(JSON.stringify(batch));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
