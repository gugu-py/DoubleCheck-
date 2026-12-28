import { read } from 'xlsx';
import { cellText, decodeRange } from '../renderers/excel-selection.js';
import { renderText, textAnchor } from '../renderers/text-content.js';
import { format, locationOf, resolve, warning } from './model.js';

export const limit = 100;

function* cells(bytes) {
  const book = read(bytes, { type: 'array', cellHTML: false });
  for (const sheet of book.SheetNames) {
    const ws = book.Sheets[sheet];
    // Never expand !ref: two populated cells can span the entire worksheet.
    for (const range in ws) {
      const pos = decodeRange(range)?.s;
      if (pos) yield { sheet, range, text: cellText(ws, pos.r, pos.c) };
    }
  }
}

// One transient index per open dialog. Read sequentially, retaining only text
// and coordinates, not workbook objects, PDF pages or detached DOM trees.
export async function* indexSources(documents, signal, indexPDF) {
  let chars = 8_000_000, rows = 100_000, files = 256;
  for (const doc of documents) {
    const type = format(doc.file);
    if (doc.role !== 'source' || doc.status !== 'ok' || type === 'image') continue;
    if (signal.aborted) return;
    if (!files--) return yield { doc, limited: true };
    const entries = [];
    try {
      const response = await fetch(`file/${encodeURIComponent(doc.hash)}`, { signal });
      if (!response.ok) throw Error(`HTTP ${response.status}`);
      const bytes = await response.arrayBuffer();
      signal.throwIfAborted();
      const content = type === 'pdf' ? indexPDF(bytes, signal) : type === 'excel' ? cells(bytes)
        : [{ text: (await renderText(doc.file, bytes)).textContent }];
      let pages = 500;
      for await (const entry of content) {
        if (signal.aborted) return;
        if (entry.page && !pages--) break;
        if (!rows-- || entry.text.length > chars) {
          if (chars && rows >= 0) entries.push({ ...entry, text: entry.text.slice(0, chars) });
          return yield { doc, entries, limited: true };
        }
        chars -= entry.text.length;
        if (entry.text) entries.push(entry);
      }
      yield { doc, entries, limited: pages < 0 };
    } catch {
      if (!signal.aborted) yield { doc, entries, failed: true };
    }
  }
}

function snippet(text, match) {
  const start = Math.max(0, match.index - 16), end = match.index + match[0].length + 28;
  return (start ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '');
}

// Split text into plain and matched runs for live candidate highlighting.
export function segments(text, input) {
  const query = input.trim();
  if (!text) return [];
  if (!query) return [{ text, hit: false }];
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
  const result = [];
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) result.push({ text: text.slice(last, match.index), hit: false });
    result.push({ text: match[0], hit: true });
    last = match.index + match[0].length;
  }
  if (last < text.length) result.push({ text: text.slice(last), hit: false });
  return result;
}

export function findSources(documents, notes, index, input) {
  const sources = documents.filter(doc => doc.role === 'source');
  const query = input.trim();
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'iu');
  const hits = [];
  for (const doc of sources) {
    if (pattern.test(doc.file)) hits.push({ target: { doc }, label: doc.file, hint: warning[doc.status] || '文件' });
    if (hits.length === limit) return hits;
  }
  if (!query) return hits;

  for (const note of notes) {
    const point = note.role === 'source' ? note : note.reference;
    if (point?.role !== 'source') continue;
    const other = point === note ? note.reference : note;
    const where = locationOf(point.anchor);
    const fields = [point.anchor.quote, other?.anchor.quote, note.comment, where,
      other && locationOf(other.anchor), other?.file];
    const text = fields.find(value => value && pattern.test(value));
    if (!text) continue;
    const doc = resolve(sources, point);
    if (doc) hits.push({ target: { doc, note }, label: snippet(text, pattern.exec(text)), hint: `标注 · ${where}` });
    if (hits.length === limit) return hits;
  }

  const all = new RegExp(pattern, 'giu');
  for (const { doc, entries } of index) {
    if (doc.role !== 'source') continue;
    for (const { text, page, sheet, range } of entries ?? []) {
      for (const match of text.matchAll(all)) {
        const anchor = page ? { kind: 'page', page } : range ? { kind: 'cells', sheet, range }
          : textAnchor(match.index, match[0]);
        hits.push({ target: { doc, anchor }, label: snippet(text, match),
          hint: page ? `第 ${page} 页` : locationOf(anchor) });
        if (hits.length === limit) return hits;
        if (page || range) break; // One destination per page or cell.
      }
    }
  }
  return hits;
}
