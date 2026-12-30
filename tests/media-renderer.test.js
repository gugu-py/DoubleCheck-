import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { setTimeout as wait } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { imageBox, textBoxes } from '../web/renderers/media.js';
import { pdfEvidence, rotated, upright } from './fixtures/evidence.js';

// Supply Vite's browser entry resolution and omit bundled assets in Node.
register('data:text/javascript,' + encodeURIComponent(`
  import { readFile } from 'node:fs/promises';
  export function resolve(id, ctx, next) {
    return next(id === '@panzoom/panzoom' ? id + '/dist/panzoom.es.js' : id, ctx);
  }
  export async function load(url, ctx, next) {
    const module = source => ({ format: 'module', shortCircuit: true, source });
    if (url.endsWith('.css')) return module('');
    if (url.endsWith('?raw')) return module('export default ' + JSON.stringify(await readFile(new URL(url), 'utf8')));
    if (url.endsWith('/pdf-assets.js')) return module('import.meta.glob = () => ({});' + await readFile(new URL(url), 'utf8'));
    return next(url, ctx);
  }
`));

const { window } = new JSDOM('', { pretendToBeVisual: true });
window.ResizeObserver = class { observe() {} disconnect() {} };
for (const key of ['window', 'document', 'Image', 'HTMLElement', 'SVGElement', 'Element', 'Node', 'NodeList',
  'ShadowRoot', 'CustomEvent', 'PointerEvent', 'ResizeObserver', 'requestAnimationFrame', 'getComputedStyle',
  'AbortController', 'AbortSignal', 'MutationObserver']) globalThis[key] = window[key];
test.after(() => window.close());

function pane(t) {
  const root = document.createElement('div');
  document.body.append(root);
  const controller = new AbortController();
  t.after(() => { controller.abort(); root.remove(); });
  return {
    root, controller, signal: controller.signal, url: 'file/sha256%3Atest', file: 'sample',
    added: [], selected: [], hints: [], hovered: [], hover(id) { this.hovered.push(id); },
    add(a) { this.added.push(a); }, select(id) { this.selected.push(id); },
    hint(message) { this.hints.push(message); },
    modes(options) { this.options = options; Object.values(options)[0](); },
  };
}

function pointer(element, type, clientX, clientY) {
  element.dispatchEvent(new window.PointerEvent('pointer' + type,
    { clientX, clientY, pointerId: 1, isPrimary: true, bubbles: true }));
}

test('normalized page boxes deduplicate spans and clip to the content boundary', () => {
  const page = { left: -100, top: 40, width: 800, height: 400 };
  const line = { left: 100, top: 140, right: 900, bottom: 190 };
  assert.deepEqual(textBoxes(page, [line, line, { ...line, top: 190 }]), [[.25, .25, .75, .125]]);
  assert.deepEqual(imageBox({ x: -10, y: 50, w: 110, h: 500 }, { naturalWidth: 200, naturalHeight: 200 }),
    [0, .25, .5, .75]);
});

test('Annotorious: independent panes, zoomed jump, add, select and cancel without ghost shapes', async t => {
  const { mount } = await import('../web/renderers/image.js');
  window.HTMLImageElement.prototype.decode = async function () {
    Object.defineProperties(this, { naturalWidth: { value: 1600 }, naturalHeight: { value: 1200 },
      clientWidth: { value: 800 }, clientHeight: { value: 600 } });
  };
  const a = pane(t), b = pane(t);
  const [left, right] = await Promise.all([mount(a), mount(b)]);
  const mark = { id: 'same', author: 'ai', anchor: { kind: 'image', boxes: [[.5, .25, .25, .5]] } };
  left.paint([mark], null);
  right.paint([mark], mark.id);
  right.zoom(1.6);
  right.jump(mark);
  await new Promise(resolve => window.requestAnimationFrame(resolve));
  const rect = ctx => ctx.root.querySelector('rect.a9s-inner');
  assert.equal(rect(a).getAttribute('x'), '800');
  assert.notEqual(rect(a).style.stroke, rect(b).style.stroke);
  assert.equal(b.root.querySelector('.dc-image > div').style.transform, 'scale(1.6) translate(-100px, 0px)');
  a.controller.abort();
  assert.equal(a.root.childElementCount, 0);

  const svg = b.root.querySelector('svg');
  Object.defineProperties(svg, { viewBox: { value: { baseVal: { width: 1600, height: 1200 } } },
    clientWidth: { value: 800 }, clientHeight: { value: 600 } });
  svg.getBoundingClientRect = () => ({ x: 0, y: 0, width: 800, height: 600 });
  svg.setPointerCapture = () => {};
  pointer(svg, 'move', 450, 180);
  pointer(svg, 'leave', 0, 0);
  assert.deepEqual(b.hovered, ['same', null]);
  assert.deepEqual(b.selected, []);
  pointer(svg, 'down', 450, 180);
  pointer(svg, 'up', 450, 180);
  await wait(10); // Annotorious queues lifecycle events on a timer.
  assert.deepEqual(b.selected, [mark.id]);
  pointer(svg, 'down', 100, 150);
  pointer(svg, 'move', 300, 300);
  pointer(svg, 'up', 300, 300);
  await wait(10);
  assert.deepEqual(b.added, [{ kind: 'image', boxes: [[.125, .25, .25, .25]] }]);
  assert.equal(svg.querySelectorAll('[data-id]').length, 1);
  right.paint([], null);
  await Promise.resolve();
  assert.equal(svg.querySelectorAll('[data-id]').length, 0);
});

// Two blank physical pages, with no text layer, for deterministic PDF.js tests.
function blankPDF() {
  let pdf = '%PDF-1.4\n';
  const page = '/Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >>';
  const offsets = ['/Type /Catalog /Pages 2 0 R', '/Type /Pages /Kids [3 0 R 4 0 R] /Count 2', page, page].map((body, i) => {
    const offset = pdf.length;
    pdf += `${i+1} 0 obj\n<< ${body} >>\nendobj\n`;
    return String(offset).padStart(10, '0') + ' 00000 n \n';
  });
  return pdf + `xref\n0 5\n0000000000 65535 f \n${offsets.join('')}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF`;
}

async function pdfEnvironment(t, bytes) {
  const { mount } = await import('../web/renderers/pdf.js');
  const { WorkerMessageHandler } = await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
  t.mock.method(globalThis, 'fetch', async () => new Response(bytes));
  // Run the real PDF.js parser over local message channels; jsdom has no
  // browser workers, layout or canvas. This does not exercise CSP or paint pixels.
  const ports = new Set();
  globalThis.Worker = class {
    constructor(url, options) {
      assert.match(url, /^blob:/);
      assert.equal(options.type, 'module');
      const { port1, port2 } = new MessageChannel();
      ports.add(port1);
      WorkerMessageHandler.initializeFromPort(port2);
      port1.terminate = () => { ports.delete(port1); port1.close(); port2.close(); };
      return port1;
    }
  };
  t.after(() => { for (const port of ports) port.terminate(); });
  return { mount, ports };
}

test('PDF.js: multiline evidence paints once per line in each cropped page’s reading orientation', async t => {
  const { mount } = await pdfEnvironment(t, pdfEvidence());
  const ctx = pane(t);
  const viewer = await mount(ctx);
  const anchors = [upright, rotated];
  viewer.paint(anchors.map(anchor => ({ id: String(anchor.page), author: 'ai', anchor })), null);
  for (const { page, boxes } of anchors) {
    const marks = ctx.root.querySelectorAll(`[data-page-number="${page}"] .dc-pdf-mark.quoted`);
    assert.equal(marks.length, boxes.length);
    marks.forEach(({ style }, i) => {
      for (const [j, key] of ['left', 'top', 'width', 'height'].entries()) {
        assert.ok(style[key].endsWith('%'));
        assert.ok(Math.abs(parseFloat(style[key]) / 100 - boxes[i][j]) < 1e-6, `page ${page}, line ${i + 1}, ${key}`);
      }
    });
  }
});

test('PDF.js: two documents, reverse drag, text selection, click, jump and independent teardown', async t => {
  const { mount, ports } = await pdfEnvironment(t, blankPDF());
  const a = pane(t), b = pane(t);
  const [left, right] = await Promise.all([mount(a), mount(b)]);
  assert.equal(ports.size, 2);
  // Exercise text extraction on each independent document
  // before closing one of them, including the no-match and clear paths.
  const status = ctx => ctx.root.querySelector('output').textContent;
  left.find('payment', 1);
  right.find('invoice', -1);
  for (let i = 0; i < 100 && (!status(a) || !status(b)); i++) await wait(10);
  assert.equal(status(b), '没有找到文字');
  right.find('', 1);
  assert.equal(status(b), '');
  assert.equal(status(a), '没有找到文字');
  const page = b.root.querySelector('[data-page-number="2"]');
  page.getBoundingClientRect = () => ({ left: 10, top: 40, width: 800, height: 400 });
  const container = b.root.querySelector('.dc-pdf');
  Object.defineProperty(page, 'offsetParent', { value: container });
  container.setPointerCapture = () => {};
  let scroll;
  container.scrollBy = (...args) => { scroll = args; };
  b.options.框选();
  pointer(page, 'down', 610, 340);
  pointer(page, 'move', 210, 140);
  pointer(page, 'up', 210, 140);
  const anchor = { kind: 'pdf', page: 2, boxes: [[.25, .25, .5, .5]] };
  assert.deepEqual(b.added, [anchor]);
  pointer(page, 'down', 610, 340);
  window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }));
  pointer(page, 'up', 210, 140);
  assert.equal(b.added.length, 1);
  assert.equal(page.querySelector('.dc-pdf-box'), null);
  const mark = { id: 'same', anchor, author: 'human' };
  left.paint([mark], null);
  right.paint([mark, { ...mark, id: 'overlap', author: 'ai' }], mark.id);
  assert.equal(a.root.querySelector('.dc-pdf-mark.focus'), null);
  assert.equal(page.querySelector('.dc-pdf-mark.focus').style.left, '25%');
  a.controller.abort();
  assert.equal(a.root.childElementCount, 0);
  b.options.划词();
  pointer(page, 'move', 410, 240);
  pointer(page, 'move', 0, 0);
  assert.deepEqual(b.hovered, ['same', null]);
  assert.deepEqual(b.selected, []);
  right.jump({ anchor: { kind: 'page', page: 2 } });
  pointer(page, 'down', 410, 240);
  pointer(page, 'up', 410, 240);
  assert.deepEqual(b.selected, ['same']);
  const text = document.createTextNode('Invoice 123');
  page.append(text);
  const range = document.createRange();
  range.setStart(text, 8);
  range.setEnd(text, 11);
  range.getClientRects = () => [{ left: 210, top: 140, right: 610, bottom: 340 }];
  pointer(page, 'down', 210, 140);
  window.getSelection().addRange(range);
  pointer(page, 'up', 610, 340);
  assert.deepEqual(b.added[1], { ...anchor, quote: '123' });
  right.jump(mark);
  assert.deepEqual(scroll, [410, 240]);
  right.paint([], null);
  assert.equal(page.querySelector('.dc-pdf-mark'), null);
  b.controller.abort();
  for (let i = 0; i < 50 && ports.size; i++) await wait(10);
  assert.equal(ports.size, 0);
});
