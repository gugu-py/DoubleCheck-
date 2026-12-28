import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { JSDOM } from 'jsdom';
import JSZip from 'jszip';
import { renderText, resolveTextAnchor, textAnchor } from '../web/renderers/text-content.js';

// jsdom has neither CSS Highlights nor layout. Load the production module with
// only its CSS import stubbed; supply rects where the interaction needs them.
register('data:text/javascript,' + encodeURIComponent(`
  export function load(url, ctx, next) {
    if (url.endsWith('/renderers/text.css')) return { format: 'module', shortCircuit: true, source: '' };
    return next(url, ctx);
  }
`));
const { mount } = await import('../web/renderers/text.js');
const rect = { top: 650, bottom: 670, left: 900, right: 960, width: 60 };
const anchor = quote => ({ kind: 'text', quote });
const mark = (id, quote) => ({ id, author: 'ai', anchor: anchor(quote) });

function environment(t, files) {
  const { window } = new JSDOM('', { pretendToBeVisual: true });
  const { document, Node, NodeFilter, DOMParser } = window;
  Object.assign(globalThis, { window, document, Node, NodeFilter, DOMParser });
  t.after(() => window.close());
  window.CSS ??= {};
  window.CSS.highlights = new Map();
  window.Highlight = class extends Set {};
  window.Range.prototype.getClientRects = () => [rect];
  t.mock.method(globalThis, 'fetch', async url => new Response(files[url], { status: url in files ? 200 : 404 }));
  const ranges = layer => [...(window.CSS.highlights.get(`dc-text-${layer}`) ?? [])];
  async function pane(file) {
    const root = document.createElement('div');
    document.body.append(root);
    const controller = new window.AbortController();
    t.after(() => controller.abort());
    const added = [], selected = [], hints = [], hovered = [];
    const api = await mount({
      root, file, url: file, signal: controller.signal, hint: message => hints.push(message),
      add: item => added.push(item), select: id => selected.push(id), hover: id => hovered.push(id),
    });
    const view = root.querySelector('.dc-text');
    view.getBoundingClientRect = () => ({ top: 50, height: 600 });
    return { ...api, root, view, body: view.firstChild, added, selected, hints, hovered, controller };
  }
  return { ranges, pane };
}

test('wire anchors: omitted zeros, exclusive UTF-16, exact guards and overlapping matches', () => {
  const text = '🚕e\u0301 aaa\n';
  assert.deepEqual(resolveTextAnchor(text, { ...anchor('🚕'), end: 2 }), { ...anchor('🚕'), start: 0, end: 2 });
  assert.deepEqual(resolveTextAnchor(text, anchor(' aaa\n')), { ...anchor(' aaa\n'), start: 4, end: 9 });
  assert.throws(() => resolveTextAnchor(text, { ...anchor('aa'), start: 0, end: 0 }), /多处/);
  assert.throws(() => resolveTextAnchor(text, anchor('é')), /未找到/);
  assert.throws(() => resolveTextAnchor(text, { ...anchor('aaa'), start: 4, end: 7 }), /不符/);
  assert.throws(() => resolveTextAnchor(text, { kind: 'text', end: 10 }), /超出/);
  assert.throws(() => resolveTextAnchor(text, { kind: 'text', start: 1.5, end: 2 }), /超出/);
  assert.deepEqual(resolveTextAnchor(text, textAnchor(6, 'aa')), textAnchor(6, 'aa'));
});

test('quote byte limit: retain exact text up to 64 KiB, never truncate a longer selection', () => {
  const exact = '🚕'.repeat(16384);
  assert.equal(textAnchor(0, exact).quote, exact);
  assert.deepEqual(textAnchor(3, exact + 'a'), { kind: 'text', start: 3, end: 32772 });
});

test('Markdown is inert and exposes only rendered text, not URLs, markup or controls', async t => {
  environment(t, {});
  const source = `# 🚕 **A** &amp; B

[site](https://example.invalid/) ![alt](../data) ![x](data:image/png;base64,AA)

<img src="/secret"> <style>body{display:none}</style> <https://example.invalid>`;
  const body = await renderText('report.md', Buffer.from(source));
  assert.equal(body.querySelector('img, a, style, iframe, [src], [href]'), null);
  assert.equal(body.textContent, '🚕 A & B\nsite alt x\n<img src="/secret"> <style>body{display:none}</style> https://example.invalid\n');
});

async function wordFile() {
  const zip = new JSZip();
  const ns = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const xmlns = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${ns}"`;
  const rel = (id, type, target, extra = '') => `<Relationship Id="${id}" Type="${ns}/${type}" Target="${target}" ${extra}/>`;
  zip.file('_rels/.rels', `<Relationships>${rel('doc', 'officeDocument', 'word/document.xml')}</Relationships>`);
  zip.file('word/_rels/document.xml.rels', `<Relationships>
    ${rel('head', 'header', 'header.xml')}${rel('pic', 'image', 'media/x.svg')}
    ${rel('link', 'hyperlink', 'https://example.invalid/', 'TargetMode="External"')}
    ${rel('style', 'styles', 'styles.xml')}${rel('html', 'aFChunk', 'chunk.html')}
  </Relationships>`);
  zip.file('word/media/x.svg', '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://example.invalid/"/></svg>');
  zip.file('word/chunk.html', '<img src="/secret">');
  zip.file('word/styles.xml', `<w:styles ${xmlns}><w:style w:type="paragraph" w:styleId="Heading1"><w:rPr>
    <w:rFonts w:ascii="x;}body{background:url(https://example.invalid/)}"/>
  </w:rPr></w:style></w:styles>`);
  zip.file('word/header.xml', `<w:hdr ${xmlns}><w:p><w:r><w:t>Head</w:t>
    <w:sym w:font="x" w:char="41;&lt;img src='/secret'&gt;"/></w:r></w:p></w:hdr>`);
  zip.file('word/document.xml', `<w:document ${xmlns}><w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:rPr><w:b/>
      <w:rFonts w:ascii="url(https://example.invalid/)"/></w:rPr><w:t>Trip🚕</w:t></w:r>
      <w:hyperlink r:id="link"><w:r><w:t> claim</w:t></w:r></w:hyperlink></w:p>
    <w:p><w:r><w:drawing><w:inline><w:graphic><w:graphicData><w:pic>
      <w:blipFill><w:blip r:embed="pic"/></w:blipFill><w:spPr/>
    </w:pic></w:graphicData></w:graphic></w:inline></w:drawing></w:r></w:p>
    <w:altChunk r:id="html"/>
    <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Total</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
    <w:sectPr><w:headerReference w:type="default" r:id="head"/></w:sectPr>
  </w:body></w:document>`);
  return zip.generateAsync({ type: 'uint8array' });
}

test('Word strips resource loaders before render, never attaches generated CSS, and highlights across runs', async t => {
  const { pane, ranges } = environment(t, { 'test.DOCX': await wordFile() });
  const create = t.mock.method(document, 'createElement');
  const objects = t.mock.method(URL, 'createObjectURL');
  const word = await pane('test.DOCX');
  assert.equal(objects.mock.callCount(), 0);
  assert.ok(!create.mock.calls.some(({ arguments: [tag] }) => ['img', 'iframe', 'a'].includes(tag)));
  assert.equal(document.querySelector('style, iframe, img, a, svg, [src], [href], [id]'), null);
  assert.doesNotMatch(word.body.innerHTML, /example.invalid|url\(|secret/);
  assert.equal(word.body.textContent, 'Head�Trip🚕 claimTotal');
  assert.equal(word.body.querySelector('.dc-title span').style.fontWeight, 'bold');
  assert.equal(word.body.querySelector('.tableScroll[tabindex="0"] td').textContent, 'Total');
  word.paint([mark('id', '🚕 claim')], 'id');
  assert.equal(String(ranges('focus')[0]), '🚕 claim');
});

test('two panes own ranges independently; invalid marks warn and neither paint nor jump', async t => {
  const { pane, ranges } = environment(t, { 'a.md': 'aaa **valid**' });
  const [left, right] = await Promise.all([pane('a.md'), pane('a.md')]);
  const valid = mark('good', 'valid');
  left.paint([valid, mark('overlap', 'aa'), mark('missing', 'gone')], null);
  assert.match(left.hints.at(-1), /多处.*未找到/);
  right.paint([valid], null);
  assert.deepEqual(ranges('ai').map(String), ['valid', 'valid']);
  const mismatch = { id: 'bad', anchor: { ...anchor('valid'), end: 5 } };
  left.paint([mismatch, { ...valid, author: 'human' }], null);
  left.jump(mismatch);
  assert.match(left.hints.at(-1), /不符/);
  assert.equal(left.view.scrollTop, 0);
  assert.deepEqual(ranges('human').map(String), ['valid']);
  left.paint([valid], 'good');
  assert.equal(ranges('human').length, 0);
  assert.equal(ranges('focus').length, 1);
  assert.equal(ranges('ai').length, 1);
  left.view.dispatchEvent(new window.PointerEvent('pointermove', { clientX: 930, clientY: 660 }));
  left.view.dispatchEvent(new window.PointerEvent('pointerleave'));
  assert.deepEqual(left.hovered, ['good', null]);
  assert.deepEqual(left.selected, []);
  left.body.dispatchEvent(new window.MouseEvent('click', { clientX: 930, clientY: 660 }));
  assert.deepEqual(left.selected, ['good']);
  left.find('valid', 1);
  right.find('valid', 1);
  assert.equal(ranges('find').length, 2);
  left.controller.abort();
  assert.equal(ranges('find').length, 1);
  assert.equal(left.root.childElementCount, 0);
  assert.ok(right.body.contains(ranges('ai')[0].startContainer));
  assert.equal(ranges('focus').length, 0);
  right.controller.abort();
  assert.equal(window.CSS.highlights.size, 0);
});

test('cross-block selection preserves whitespace and UTF-16 while rejecting cross-pane selection', async t => {
  const { pane, ranges } = environment(t, { 'a.md': '🚕 **One**\n\nTwo ends' });
  const left = await pane('a.md'), right = await pane('a.md');
  const select = async end => {
    const range = document.createRange();
    range.setStart(left.body.querySelector('p').firstChild, 2);
    range.setEnd(end.body.querySelector('p:last-child').firstChild, 4);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
    left.body.dispatchEvent(new window.Event('pointerup', { bubbles: true }));
    await new Promise(resolve => window.requestAnimationFrame(resolve));
  };
  await select(right);
  assert.equal(left.added.length, 0);
  await select(left);
  assert.deepEqual(left.added, [{ kind: 'text', start: 2, end: 11, quote: ' One\nTwo ' }]);
  left.paint([{ id: 'sel', anchor: left.added[0], author: 'human' }], null);
  assert.equal(String(ranges('human')[0]), left.added[0].quote);
});

test('wide cell jump and literal find use the inner scroller at zoom, wrap both ways and preserve marks', async t => {
  const { pane, ranges } = environment(t, { 'a.md': 'A.b\n\n| X | Y |\n|---|---|\n| x | a.B |' });
  const p = await pane('a.md');
  const item = mark('cell', 'a.B');
  const table = p.body.querySelector('.tableScroll');
  table.getBoundingClientRect = () => ({ left: 100, right: 500, width: 400 });
  p.zoom(2);
  p.paint([item], null);
  p.jump(item);
  assert.equal(p.view.scrollTop, 400);
  assert.equal(p.view.scrollLeft, 0);
  assert.equal(table.scrollLeft, 315);
  p.find('a.b', -1);
  assert.equal(String(ranges('find')[0]), 'a.B');
  p.find('a.b', 1);
  assert.equal(String(ranges('find')[0]), 'A.b');
  p.find('a.b', -1);
  assert.equal(p.root.querySelector('output').textContent, '2 / 2');
  p.find('[', 1);
  assert.equal(p.root.querySelector('output').textContent, '未找到');
  p.find('', 1);
  assert.equal(ranges('find').length, 0);
  assert.equal(String(ranges('ai')[0]), 'a.B');
});
