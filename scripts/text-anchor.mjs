// Run in a separate Node process: docx-preview uses ambient browser globals.
// No quote: emit the exact rendered UTF-16 string for slicing/indexOf.
// With a quote: emit an explicit anchor only for a unique, exact match.
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { renderText, resolveTextAnchor, textAnchor } from '../web/renderers/text-content.js';

const [file, quote] = process.argv.slice(2);
const { window } = new JSDOM();
Object.assign(globalThis, { window, document: window.document, Node: window.Node, DOMParser: window.DOMParser });
try {
  if (!file || !/\.(md|docx)$/i.test(file)) throw Error('Usage: node scripts/text-anchor.mjs FILE.md|FILE.docx [QUOTE]');
  const text = (await renderText(file, await readFile(file))).textContent;
  if (quote === undefined) console.log(JSON.stringify({ text }));
  else {
    const { start } = resolveTextAnchor(text, { kind: 'text', quote });
    console.log(JSON.stringify(textAnchor(start, quote)));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  window.close();
}
