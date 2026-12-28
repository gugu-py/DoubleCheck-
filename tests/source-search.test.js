import test from 'node:test';
import assert from 'node:assert/strict';
import { utils, write } from 'xlsx';
import { findSources, indexSources, segments } from '../web/project/source-search.js';

const doc = file => ({ file, role: 'source', hash: file, status: 'ok' });

test('candidate highlighting is literal, case-insensitive and live-safe', () => {
  assert.deepEqual(segments('Alpha beta ALPHA', 'alpha'), [
    { text: 'Alpha', hit: true }, { text: ' beta ', hit: false }, { text: 'ALPHA', hit: true },
  ]);
  assert.deepEqual(segments('a.b [x]', '.b ['), [
    { text: 'a', hit: false }, { text: '.b [', hit: true }, { text: 'x]', hit: false },
  ]);
  assert.deepEqual(segments('abc', ' '), [{ text: 'abc', hit: false }]);
});

test('source finder includes both reference directions, never standalone deliverables', () => {
  const source = doc('scan.jpg');
  const left = { ...doc('private.md'), role: 'deliverable', anchor: { kind: 'text', quote: '人民币 20 元' } };
  const right = { ...source, anchor: { kind: 'image', boxes: [[0, 0, .5, .5]] } };
  const linked = [{ ...left, reference: right }, { ...right, reference: left }];
  const search = query => findSources([left, source], [left, ...linked], [], query);
  assert.deepEqual(search('').map(h => h.target.doc), [source]);
  assert.deepEqual(search('人民币').map(h => h.target.note), linked);
  assert.deepEqual(search('scan.jpg').map(h => h.target.doc), [source]);
});

test('sparse workbook matches jump to original addresses, page results deduplicate, failed sources are isolated', async t => {
  const book = utils.book_new();
  utils.book_append_sheet(book, { '!ref': 'A1:I11', I11: { t: 'n', v: 800.36 } }, 'Ledger');
  const xlsx = write(book, { type: 'buffer', bookType: 'xlsx' });
  t.mock.method(globalThis, 'fetch', async url => url.includes('missing') ? new Response(null, { status: 404 }) : new Response(xlsx));
  const sources = [doc('missing.md'), doc('ledger.xlsx'), doc('hotel.pdf')];
  const pages = async function* () { yield { page: 2, text: 'test.test.' }; };
  const index = await Array.fromAsync(indexSources(sources, new AbortController().signal, pages));
  assert.equal(index[0].failed, true);
  const hits = query => findSources(sources, [], index, query).map(h => h.target.anchor);
  assert.deepEqual(hits('800.36'), [{ kind: 'cells', sheet: 'Ledger', range: 'I11' }]);
  assert.deepEqual(hits('test.'), [{ kind: 'page', page: 2 }]);
});
