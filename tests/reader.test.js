// DOM-level smoke tests of the built Svelte demo. No live browser, OCR or user data.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setImmediate as flush } from 'node:timers/promises';
import { JSDOM } from 'jsdom';

const html = readFileSync('dist/index.html', 'utf8');

async function reader(t) {
  const dom = new JSDOM(html, { url: 'https://demo.invalid/', runScripts: 'outside-only' });
  const w = dom.window;
  const doc = w.document;
  t.after(() => w.close());
  // jsdom has no layout engine, scrolling or native dialogs.
  w.HTMLElement.prototype.scrollTo = () => {};
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.HTMLElement.prototype.setPointerCapture = () => {};
  w.HTMLDialogElement.prototype.show = w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; };
  w.Range.prototype.getBoundingClientRect = () => ({ top: 100, left: 40, width: 90, bottom: 120 });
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
  assert.match(chip.textContent, /summary#text@\d+,\d+/);
  await click('[title="移除引用"]');
  assert.equal(find('.chips'), null);
  assert.match(get('[title="标记与反馈"]').textContent, /1/);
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
