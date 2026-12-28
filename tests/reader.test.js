// DOM-level smoke tests of the built Svelte demo. No live browser, OCR or user data.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setImmediate as flush } from 'node:timers/promises';
import { JSDOM } from 'jsdom';

const html = readFileSync('dist/index.html', 'utf8');

async function reader(t, fetch) {
  const url = fetch ? 'https://demo.invalid/d/test/' : 'https://demo.invalid/';
  const dom = new JSDOM(html, { url, runScripts: 'outside-only' });
  const w = dom.window;
  if (fetch) w.fetch = fetch;
  const doc = w.document;
  t.after(() => w.close());
  // jsdom has no layout engine, scrolling or native dialogs.
  w.HTMLElement.prototype.scrollTo = function (left, top) {
    this.scrollLeft = left;
    this.scrollTop = top;
  };
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.HTMLElement.prototype.setPointerCapture = () => {};
  w.HTMLDialogElement.prototype.show = w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; };
  w.Range.prototype.getBoundingClientRect = () => ({ top: 100, left: 40, width: 90, bottom: 120 });
  w.CSS ??= {};
  w.CSS.highlights = new Map();
  w.Highlight = class extends Set {
    constructor(...ranges) { super(ranges); }
  };
  const find = selector => doc.querySelector(selector);
  const get = selector => {
    const el = find(selector);
    assert.ok(el, `Missing UI element: ${selector}`);
    return el;
  };
  const click = async selector => { get(selector).click(); await flush(); };
  const change = async (selector, value, event = 'input') => {
    const el = get(selector);
    el.value = value;
    el.dispatchEvent(new w.Event(event, { bubbles: true }));
    await flush();
  };
  w.eval(get('script[type="module"]').textContent);
  await flush();
  return { w, doc, get, find, click, change, sample: name => change('select', name, 'change') };
}

test('dual panes, Markdown fallback and a prompt citation without previous AI', async t => {
  const { get, find, click, sample } = await reader(t);
  assert.equal(get('main.side .tabs .selected').textContent.trim(), '我的提问');
  assert.equal(find('.tabs button:nth-child(2)'), null);
  await click('article [data-ref="1"]');
  assert.match(get('article .chosen').textContent, /30 人/);
  assert.match(get('.textSource').textContent, /限 20 人/);
  await sample('plain');
  assert.match(get('main.side .textSource').textContent, /^# 对拍/);
  await click('[title="显示或隐藏原文"]');
  assert.equal(find('.browser'), null);
  await click('[title="显示或隐藏原文"]');
  assert.ok(get('.browser'));
});

test('source text reverse lookup and highlights track the mounted pane', async t => {
  const { w, get, find, click } = await reader(t);
  const evidence = () => [...w.CSS.highlights.get('evidence')].map(String);
  assert.deepEqual(evidence(), ['周六下午三点']);
  w.Range.prototype.getClientRects = function () {
    return this.startOffset === 21 ? [{ top: 0, left: 0, bottom: 20, right: 60 }] : [];
  };
  await click('.textSource div');
  assert.match(get('article .chosen').textContent, /30 人/);
  assert.deepEqual(evidence(), [get('.textSource div').textContent.slice(21, 27)]);
  await click('[title="显示或隐藏原文"]');
  assert.equal(find('article .chosen'), null);
  assert.deepEqual(evidence(), []);
  await click('[title="显示或隐藏原文"]');
  const [range] = w.CSS.highlights.get('evidence');
  assert.equal(range.startContainer.parentElement, get('.textSource div'));
});

test('wide Markdown and TSV tables retain source offsets and reveal off-screen cells', async t => {
  const text = 'ID\tItem\tAmount\r\n01\t🚕\t$42.60\r\n02\t\t$15.00\nStatus\tSubmitted';
  const start = text.indexOf('$15.00');
  const markdown = `| Claim | Amount |\n|---|---:|\n| 02 | <dc ref="ledger#text@${start},${start + 6}">$15.00</dc> |`;
  const { w, doc, get, click } = await reader(t, async () => ({ json: async () => ({
    markdown, sources: [{ id: 'ledger', title: 'Claims.xlsx', text }],
  }) }));
  const cell = get('.spreadsheet tbody tr:nth-child(2) td:nth-child(3)');
  assert.equal(get('.textSource').textContent, text);
  assert.equal(get('.spreadsheet th:last-child').firstChild.data, 'Amount');
  const [range] = w.CSS.highlights.get('evidence');
  assert.equal(range.startContainer.parentElement, cell);
  assert.equal(range.toString(), '$15.00');
  const viewer = get('.viewer');
  viewer.getBoundingClientRect = () => ({ left: 0, right: 400, width: 400, top: 0, bottom: 600 });
  w.Range.prototype.getBoundingClientRect = () => ({ left: 900, right: 950, width: 50, top: 80, bottom: 110 });
  await click('article .tableScroll[tabindex="0"] table td .phrase');
  assert.equal(viewer.scrollLeft, 725);
  w.getSelection().addRange(range);
  doc.dispatchEvent(new w.Event('selectionchange'));
  await flush();
  await click('.popup button:nth-child(2)');
  assert.match(get('.chips button').textContent, new RegExp(`ledger#text@${start},${start + 6}`));
});

test('demo editor keeps search closed and previews custom Markdown and prompt', async t => {
  const { w, get, find, click, change } = await reader(t);
  await click('header select + button');
  get('.editor[open]');
  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
  assert.equal(find('.finder[open]'), null);
  await change('.editor [aria-label="Markdown"]', '# Custom\n\n[Question](#prompt)');
  await change('.editor details textarea', 'Why?');
  await click('.editor .send');
  assert.equal(get('article h1').textContent, 'Custom');
  assert.equal(get('.textSource').textContent, 'Why?');
  assert.equal(get('select').value, 'custom');
});

test('select text across formatting, add its coordinates and remove only the draft quote', async t => {
  const { w, doc, get, find, click } = await reader(t);
  const range = doc.createRange();
  range.selectNodeContents(get('article p'));
  const selection = w.getSelection();
  selection.addRange(range);
  doc.dispatchEvent(new w.Event('selectionchange'));
  await flush();
  await click('.popup button:nth-child(2)');
  const chip = get('.chips button');
  assert.equal(chip.title, range.toString());
  assert.equal(w.CSS.highlights.get('marked').size, 1);
  assert.match(chip.textContent, /summary#text@\d+,\d+/);
  await click('[title="移除引用"]');
  assert.equal(find('.chips'), null);
  assert.match(get('[title="标记与反馈"]').textContent, /1/);
  await click('[title="标记与反馈"]');
  await click('[title="删除标记"]');
  assert.equal(w.CSS.highlights.get('marked').size, 0);
});

test('drafts and pending quotes survive switching documents until reset', async t => {
  const { w, doc, get, find, click, change, sample } = await reader(t);
  const range = doc.createRange();
  range.selectNodeContents(get('.textSource div'));
  w.getSelection().addRange(range);
  doc.dispatchEvent(new w.Event('selectionchange'));
  await flush();
  await click('.popup button:nth-child(2)');
  assert.equal(doc.activeElement, get('form textarea'));
  await change('form textarea', 'draft');
  await sample('plain');
  assert.equal(find('form'), null);
  await sample('chat');
  assert.equal(get('form textarea').value, 'draft');
  assert.match(get('.chips button').textContent, /^prompt#text@0,/);
  await click('[title="标记与反馈"]');
  await click('.quick > button');
  assert.equal(find('form'), null);
  assert.equal(find('[title="标记与反馈"]'), null);
});

test('failed feedback retains the draft for a retry; only sending posts it', async t => {
  const posts = [];
  const { get, find, click, change } = await reader(t, async (url, options) => {
    if (url === 'data') return { json: async () => ({ markdown: '# Report' }) };
    posts.push([url, options.method, JSON.parse(options.body)]);
    return { ok: posts.length > 1 };
  });
  await click('[title="反馈"]');
  await change('form textarea', 'retry');
  assert.equal(posts.length, 0);
  await click('form .send');
  assert.equal(get('form textarea').value, 'retry');
  assert.match(get('[role="status"]').textContent, /发送失败/);
  await click('form .send');
  assert.equal(find('form'), null);
  assert.equal(get('.reply').textContent.trim(), 'retry');
  assert.deepEqual(posts, Array(2).fill(['feedback', 'POST', { text: 'retry', quotes: [] }]));
});

test('switching tabs restores zoom and scroll per source; Escape cancels the pen', async t => {
  const { w, get, find, click, sample } = await reader(t);
  await sample('report');
  await click('[title="放大"]');
  get('.viewer').scrollTo(20, 45);
  await click('.tabs button:nth-child(3)');
  assert.equal(get('.sheet').style.width, '100%');
  await click('.tabs button:nth-child(2)');
  assert.equal(get('.sheet').style.width, '120%');
  assert.equal(get('.viewer').scrollLeft, 20);
  assert.equal(get('.viewer').scrollTop, 45);
  await click('[title="拖动框选 PDF 或图片"]');
  get('.sheet.pen');
  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape' }));
  await flush();
  assert.equal(find('.sheet.pen'), null);
});

test('PDF preview reverse lookup, field search, image annotation and feedback jump', async t => {
  const { w, get, find, click, change, sample } = await reader(t);
  await sample('report');
  assert.match(get('.sheet img').src, /p2\.jpg$/);
  assert.ok(get('.region.hot'));
  await click('.region[title="返回引用"]');
  assert.match(get('article .chosen').textContent, /128\.60/);
  await click('.find');
  await change('.finder input', '30%');
  await click('.hits button');
  assert.match(get('.sheet img').src, /regions\.png$/);
  await click('[title="拖动框选 PDF 或图片"]');
  const sheet = get('.sheet');
  sheet.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 200 });
  for (const [name, x, y] of [['pointerdown', 200, 100], ['pointermove', 40, 20], ['pointerup', 40, 20]]) {
    sheet.dispatchEvent(new w.MouseEvent(name, { bubbles: true, clientX: x, clientY: y, button: 0 }));
    await flush();
  }
  await click('.popup button');
  assert.equal(find('form'), null, 'standalone mark must not open the composer');
  assert.equal(get('.region.note').dataset.note, 'regions.png#1@100,100,500,500');
  await click('.region.note');
  await change('form textarea', '核对地区占比');
  await click('form .send');
  await click('article .phrase');
  get('[title="标记与反馈"]').dispatchEvent(new w.MouseEvent('mouseenter'));
  await flush();
  assert.match(get('.quick[open] .reply').textContent, /核对地区占比/);
  await click('.reply button');
  assert.match(get('.sheet img').src, /regions\.png$/);
  assert.equal(get('.spot').style.left, '10%');
});
