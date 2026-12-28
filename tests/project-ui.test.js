import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as flush } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { build } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { locationOf } from '../web/project/model.js';

// Component tests: compile the workspace in memory and drive the renderer
// contract directly. No browser, filesystem writes or live project required.
const { output } = await build({
  configFile: false, logLevel: 'silent',
  plugins: [svelte(), { name: 'test-renderers', load(id) {
    if (id.endsWith('/renderers/pdf-index.js')) return 'export async function* indexPDF() {}';
    if (/\/renderers\/(text|image|pdf|excel)\.js$/.test(id)) return 'export const mount = window.renderer';
  } }],
  build: { write: false, rollupOptions: { input: 'web/workspace.js', output: { format: 'iife' } } },
});
const script = output.find(item => item.type === 'chunk').code;
const left = { file: 'a.md', role: 'deliverable', hash: 'sha256:1' };
const right = { ...left, role: 'source' };
const pdf = { file: 'b.pdf', role: 'source', hash: 'sha256:2' };
const quote = { kind: 'text', quote: 'example' };
const page = { kind: 'pdf', page: 1, boxes: [[0, 0, .1, .2]] };
const note = { ...left, anchor: quote, author: 'ai', id: 'a', reference: { ...pdf, anchor: page } };

async function workspace(t, annotations = []) {
  const { window: w } = new JSDOM('<div id="app"></div>', { runScripts: 'outside-only', url: 'http://localhost/p/test/' });
  t.after(() => w.close());
  const data = { revision: 2, stamp: 's', annotations,
    documents: [left, right, pdf, { ...right, file: 'alias.md' }].map(d => ({ ...d, status: 'ok' })) };
  const posts = [];
  Object.assign(w, { TextDecoder, TextEncoder });
  w.fetch = async (url, init) => {
    if (init.method === 'POST') {
      posts.push({ url, body: init.body });
      return w.post(url, init.body);
    }
    if (url === 'files') return Response.json({ files: ['a.md'] });
    if (url.startsWith('file/')) return new Response('test phrase');
    assert.ok(['data', 'revision'].includes(url));
    return Response.json(data);
  };
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
  w.renderer = async ctx => {
    ctx.root.ctx = ctx;
    ctx.modes({ '框选': () => ctx.hint('drag'), '移动': () => ctx.hint('pan') });
    return {
      paint(marks, active) { Object.assign(ctx, { marks, active }); },
      jump(mark) { ctx.jumped = mark; },
      find(query, step) { ctx.search = [query, step]; },
      zoom(scale) { ctx.scale = scale; },
    };
  };
  const get = selector => w.document.querySelector(selector);
  const click = async selector => { get(selector).click(); await flush(); };
  const input = async (selector, value) => {
    const field = get(selector);
    field.value = value;
    field.dispatchEvent(new w.Event('input', { bubbles: true }));
    await flush();
  };
  w.eval(script);
  await flush();
  return { w, data, get, click, input, posts, first: get('.viewerBase .renderer').ctx, second: () => get('.source .viewerBase .renderer')?.ctx };
}

test('independent panes, quote-only anchors, linked jumps, modes, zoom and find', async t => {
  const { first, second, click, input, get } = await workspace(t, [note]);
  assert.equal(locationOf({ ...quote, end: 7 }), '文字 0–7');
  assert.equal(locationOf(quote), '引文');
  assert.equal(first.url, 'file/sha256%3A1');
  assert.deepEqual({ ...first.marks[0].anchor }, quote);
  const previous = second();
  assert.equal(previous.marks.length, 0);
  first.select('a');
  await flush();
  assert.ok(previous.signal.aborted);
  assert.equal(second().jumped.anchor.page, 1);
  assert.equal(second().active, 'a');
  assert.equal(get('aside'), null); // Clicking a reference should not open the directory.
  await click('header button:last-child');
  assert.ok(get('aside'));
  assert.equal(get('.actions'), null); // AI notes cannot be mutated.
  first.jumped = null;
  second().select('a');
  await flush();
  assert.equal(first.jumped.anchor.quote, 'example');
  assert.ok(get('aside')); // An explicitly opened directory stays open.
  await click('.source [title="放大"]');
  assert.equal(second().scale, 1.2);
  await click('.source [aria-pressed=false]');
  assert.equal(get('.source .controls span').textContent, 'pan');
  await click('[title="查找"]');
  await input('input[type=search]', 'abc');
  await click('[title="上一个"]');
  assert.deepEqual([...first.search], ['abc', -1]);
});

test('reverse link across tabs, revision conflict preserves the draft, aliases share a mark', async t => {
  const { w, data, first, second, click, get, input, posts } = await workspace(t);
  second().add(quote);
  await flush();
  await input('textarea', 'keep');
  await click('[title="alias.md"]');
  first.add({ kind: 'text', end: 7 });
  await flush();
  assert.equal(second().marks.length, 1);
  w.post = () => { data.revision++; return new Response('stale', { status: 409 }); };
  await click('.composer .primary');
  assert.equal(get('textarea').value, 'keep');
  assert.equal(posts.length, 1);
  assert.deepEqual(JSON.parse(posts[0].body), { revision: 2, annotations: [{ ...right, anchor: quote,
    reference: { ...left, anchor: { kind: 'text', end: 7 } }, comment: 'keep' }] });
  w.post = (url, body) => {
    const { revision, annotations } = JSON.parse(body);
    assert.equal(revision, 3);
    data.annotations = [{ ...annotations[0], id: 'saved', author: 'human' }];
    return Response.json(data);
  };
  await click('.composer .primary');
  assert.equal(get('textarea'), null);
  assert.equal(second().active, 'saved');
  assert.equal(first.marks[0].id, 'saved');
});

test('hover peeks opposite endpoint, restores base tab, and click jumps without a toast', async t => {
  const { w, first, second, get, click } = await workspace(t, [{ ...note, comment: '证据说明' }]);
  const base = second();
  first.hover('a');
  await flush(); await flush();
  const peek = get('.source .viewerPeek .renderer')?.ctx;
  assert.equal(peek.file, 'b.pdf');
  assert.equal(peek.jumped.anchor.page, 1);
  assert.equal(peek.active, 'a');
  assert.equal(get('.source .strip [aria-current=true]').title, 'b.pdf');
  assert.equal(second(), base);
  assert.equal(base.signal.aborted, false);
  assert.equal(get('aside'), null);
  first.hover(null);
  await flush();
  assert.equal(get('.viewerPeek'), null);
  assert.equal(get('.source .strip [aria-current=true]').title, 'a.md');
  assert.equal(second(), base);

  first.select('a');
  await flush();
  assert.equal(second().file, 'b.pdf');
  assert.equal(second().jumped.anchor.page, 1);
  assert.equal(get('.notice'), null);
  assert.equal(get('aside'), null);

  second().hover('a');
  await flush(); await flush();
  const leftPeek = get('[aria-label="交付物"] .viewerPeek .renderer')?.ctx;
  assert.equal(leftPeek.file, 'a.md');
  assert.equal(leftPeek.jumped.anchor.quote, 'example');
  assert.equal(get('.source .viewerPeek'), null);
  second().hover(null);
  await flush();
  assert.equal(get('.viewerPeek'), null);

  await click('header button:last-child');
  const card = get('.note');
  card.dispatchEvent(new w.PointerEvent('pointerenter'));
  await flush(); await flush();
  assert.ok(get('[aria-label="交付物"] .viewerPeek .renderer'));
  assert.ok(get('.source .viewerPeek .renderer'));
  card.dispatchEvent(new w.PointerEvent('pointerleave'));
  await flush();
  assert.equal(get('.viewerPeek'), null);
});

test('polling releases an opposite preview when the hovered viewer disappears', async t => {
  const { w, data, first, second, get } = await workspace(t, [note]);
  const base = second();
  first.hover('a');
  await flush();
  const peek = get('.viewerPeek .renderer').ctx;
  assert.equal(get('.source .viewerBase').inert, true);
  data.documents[0].status = 'changed';
  data.stamp = 'changed';
  w.dispatchEvent(new w.Event('focus'));
  await flush();
  assert.ok(first.signal.aborted);
  assert.ok(peek.signal.aborted);
  assert.equal(get('.viewerPeek'), null);
  assert.equal(get('.source .viewerBase').inert, false);
  assert.equal(get('.source .viewerBase').hasAttribute('aria-hidden'), false);
  assert.equal(second(), base);
  assert.equal(base.active, null);
});

test('splitter drag resizes only the panes, double click resets; theme switches in place', async t => {
  const { w, get, click, first } = await workspace(t);
  const handle = get('input[type=range]');
  handle.setPointerCapture = () => {};
  Object.defineProperty(handle.previousElementSibling, 'offsetWidth', { value: 450 });
  Object.defineProperty(handle.nextElementSibling, 'offsetWidth', { value: 550 });
  for (const [type, clientX] of [['pointerdown',450],['pointermove',600]]) {
    handle.dispatchEvent(new w.PointerEvent(type, { clientX, pointerId: 1, bubbles: true }));
  }
  await flush();
  assert.equal(get('main').style.getPropertyValue('--left'), '60fr');
  handle.dispatchEvent(new w.Event('lostpointercapture'));
  handle.dispatchEvent(new w.MouseEvent('dblclick', { bubbles: true }));
  await flush();
  assert.equal(get('main').style.getPropertyValue('--left'), '45fr');
  await click('[title="切换到深色模式"]');
  assert.ok(get('.workspace.dark'));
  await click('[title="切换到浅色模式"]');
  assert.equal(get('.workspace.dark'), null);
  assert.equal(first.signal.aborted, false);
});

test('source search opens by button and shortcut and jumps without creating an annotation', async t => {
  const { w, get, click, input, second, posts } = await workspace(t, [note]);
  const headerButtons = [...get('header').querySelectorAll('button')];
  const searchAt = headerButtons.findIndex(b => b.getAttribute('aria-label') === '搜索原件');
  assert.ok(searchAt >= 0);
  assert.equal(headerButtons[searchAt].textContent.trim(), '搜索原件');
  assert.equal(headerButtons[searchAt + 1].textContent.trim(), '导入原件');
  await click('button[aria-label="搜索原件"]');
  assert.ok(get('dialog[open]'));
  await input('input[role=combobox]', 'b.pdf');
  await click('#source-hit-0');
  assert.equal(second().file, 'b.pdf');
  w.dispatchEvent(new w.KeyboardEvent('keydown', { ctrlKey: true, key: 'k' }));
  await flush();
  await input('input[role=combobox]', 'PHRASE');
  await flush();
  assert.equal(get('#source-hit-0 mark').textContent.toLowerCase(), 'phrase');
  get('input[role=combobox]').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await flush();
  assert.equal(second().jumped.anchor.start, 5);
  assert.equal(second().jumped.anchor.end, 11);
  assert.equal(get('aside'), null);
  assert.equal(posts.length, 0);
});

test('single-file CLI shares the viewer, without source, importer or reference controls', async t => {
  const { data, w, first, get } = await workspace(t);
  data.single = true;
  data.documents = [data.documents[0]];
  data.revision++;
  w.dispatchEvent(new w.Event('focus'));
  await flush();
  assert.equal(get('.renderer').ctx, first);
  assert.equal(get('.source,dialog,input[type=range]'), null);
  first.add(quote);
  await flush();
  assert.ok(get('textarea'));
  assert.doesNotMatch(get('.composer').textContent, /原件/);
});

function fileDrag(w, names) {
  const files = names.map(name => new w.File([name], name));
  return (type, types = ['Files']) => {
    const event = new w.Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', { value: { files, types, dropEffect: '' } });
    w.dispatchEvent(event);
  };
}

test('dropping files shows a drop target and confirms copy for every file', async t => {
  const { w, data, get, click, posts } = await workspace(t);
  let revision = data.revision;
  w.post = url => {
    const name = new URL(url, 'http://localhost/p/test/').searchParams.get('name');
    return Response.json({ ...data, revision: ++revision, imported: name });
  };
  const fire = fileDrag(w, ['one.md', 'two.pdf']);
  fire('dragenter', ['text/plain']);
  assert.equal(get('.dropOverlay'), null);
  fire('dragenter');
  fire('dragover');
  await flush();
  assert.ok(get('.dropOverlay'));
  fire('drop');
  await flush();
  assert.equal(get('.dropOverlay'), null);
  assert.ok(get('dialog[open]'));
  assert.match(get('dialog').textContent, /one\.md/);
  assert.match(get('dialog').textContent, /two\.pdf/);
  assert.equal(posts.length, 0);
  await click('dialog .primary');
  await flush();
  assert.equal(posts.length, 2);
  assert.match(posts[0].url, /name=one\.md/);
  assert.match(posts[1].url, /name=two\.pdf/);
  assert.match(posts[1].url, /revision=3/);
  assert.equal(get('dialog[open]'), null);
});

test('a failed drop shows and retries only uncommitted files', async t => {
  const { w, data, get, click, posts } = await workspace(t);
  const names = ['one.md', 'two.md', 'three.md', 'four.md'];
  fileDrag(w, names)('drop');
  await flush();
  w.post = (_, file) => posts.length === 3 ? new Response('locked', { status: 423 })
    : Response.json({ ...data, revision: ++data.revision, imported: file.name });
  await click('dialog .primary');
  assert.ok(get('dialog[open] [role=alert]'));
  assert.deepEqual([...get('dialog ul').querySelectorAll('b')].map(b => b.textContent), names.slice(2));
  await click('dialog .primary');
  assert.deepEqual(posts.map(p => p.body.name), [...names.slice(0, 3), ...names.slice(2)]);
  assert.equal(get('dialog[open]'), null);
});

test('Back from a direct drop loads the workspace picker without uploading', async t => {
  const { w, get, click, posts } = await workspace(t);
  fileDrag(w, ['offer.md'])('drop');
  await flush();
  await click('dialog[open] .row:last-of-type button');
  assert.equal(get('dialog[open] .paths button')?.textContent, 'a.md');
  assert.equal(w.document.activeElement, get('dialog[open] input[type=search]'));
  assert.equal(posts.length, 0);
});

test('workspace import and explicit confirmation before sending external bytes', async t => {
  const { w, data, click, get, posts } = await workspace(t);
  w.post = () => Response.json({ ...data, imported: 'a.md' });
  await click('header button:nth-last-child(2)');
  await click('.paths button');
  assert.equal(posts[0].url, 'import');
  assert.deepEqual(JSON.parse(posts[0].body), { revision: 2, file: 'a.md' });
  await click('header button:nth-last-child(2)');
  const picker = get('input[type=file]');
  const file = new w.File(['abc'], '1 & 2.md');
  Object.defineProperty(picker, 'files', { value: [file] });
  picker.dispatchEvent(new w.Event('change', { bubbles: true }));
  await flush();
  assert.equal(posts.length, 1);
  assert.match(get('dialog p').textContent, /1 & 2.md/);
  await click('dialog .primary');
  assert.equal(posts[1].url, 'import?revision=2&name=1%20%26%202.md');
  assert.equal(posts[1].body, file);
});

test('human edits can unlink, retry after a lock and delete by ID', async t => {
  const { w, data, first, click, get, posts } = await workspace(t, [{ ...note, author: 'human', comment: 'old' }]);
  first.select('a');
  await flush();
  await click('header button:last-child');
  await click('.actions button');
  await click('[title="移除引用"]');
  w.post = () => new Response('busy', { status: 423 });
  await click('.composer .primary');
  assert.equal(get('textarea').value, 'old');
  w.post = (url, body) => {
    data.annotations = JSON.parse(body).annotations.map(n => ({ ...n, author: 'human' }));
    data.revision++;
    return Response.json(data);
  };
  await click('.composer .primary');
  assert.deepEqual(JSON.parse(posts[1].body).annotations, [{ ...left, id: 'a', anchor: quote, comment: 'old' }]);
  w.confirm = () => true;
  await click('.actions button:last-child');
  assert.deepEqual(JSON.parse(posts[2].body), { revision: 3, annotations: [], delete: ['a'] });
  assert.equal(first.marks.length, 0);
});

test('polling preserves concurrent edits; same-revision file changes never retarget an anchor', async t => {
  const { w, data, first, click, get, input, posts } = await workspace(t, [{ ...note, author: 'human' }]);
  first.select('a');
  await flush();
  await click('header button:last-child');
  await click('.actions button');
  await input('textarea', 'mine');
  data.revision++;
  data.annotations[0].comment = 'theirs';
  const poll = async () => { w.dispatchEvent(new w.Event('focus')); await flush(); };
  await poll();
  assert.equal(get('.composer .primary').textContent, '另存为新标注');
  data.documents[0].status = 'changed';
  data.documents.push({ ...data.documents[0], hash: 'sha256:3', status: 'ok' });
  data.stamp = 'new';
  await poll();
  assert.ok(first.signal.aborted);
  assert.ok(get('.composer .primary').disabled);
  await click('[aria-label="交付物"] .strip button:last-child');
  assert.equal(get('.renderer').ctx.marks.length, 0);
  assert.equal(get('textarea').value, 'mine');
  assert.equal(posts.length, 0);
});
