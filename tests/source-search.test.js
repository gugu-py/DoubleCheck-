import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { findSources, indexSources } from '../web/project/source-search.js';

const doc = file => ({ file, role: 'source', hash: file, status: 'ok' });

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
  const xlsx = await readFile('experiment/src/samples/claims_ledger_trip_TRIP-2026-031.xlsx');
  t.mock.method(globalThis, 'fetch', async url => url.includes('missing') ? new Response(null, { status: 404 }) : new Response(xlsx));
  const sources = [doc('missing.md'), doc('ledger.xlsx'), doc('hotel.pdf')];
  const pages = async function* () { yield { page: 2, text: 'test.test.' }; };
  const index = await Array.fromAsync(indexSources(sources, new AbortController().signal, pages));
  assert.equal(index[0].failed, true);
  const hits = query => findSources(sources, [], index, query).map(h => h.target.anchor);
  assert.deepEqual(hits('800.36'), [{ kind: 'cells', sheet: 'Claims Ledger', range: 'I11' }]);
  assert.deepEqual(hits('test.'), [{ kind: 'page', page: 2 }]);
});
