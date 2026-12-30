import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveTextAnchor } from '../web/renderers/text-content.js';
import { checkPlacement, pdfEvidence, report, rotated, upright, wordEvidence } from './fixtures/evidence.js';

// Isolate docx-preview's ambient DOM globals, just like scripts/text-anchor.mjs.
const dir = mkdtempSync(join(tmpdir(), 'anchors-'));
test.after(() => rmSync(dir, { recursive: true, force: true }));
function resolveBatch(file, bytes, targets, hash) {
  const path = join(dir, file);
  writeFileSync(path, bytes);
  const args = ['scripts/resolve-anchors.mjs', path];
  if (hash) args.push(hash);
  return JSON.parse(execFileSync(process.execPath, args, { input: JSON.stringify(targets), stdio: 'pipe' }));
}

test('batch keeps order, rejects stale files and returns only unique rendered UTF-16 ranges', async () => {
  const bytes = Buffer.from(report);
  const targets = ['确认', '*合计* 120 元', '合计 120 元', '确认\n确认', '🚕', ' ', '字'.repeat(21846)]
    .map(quote => ({ quote }));
  targets.push({ quote: '合计 120 元', start: 0, end: 8 });
  const { hash, results } = resolveBatch('report.md', bytes, targets);
  assert.deepEqual(results.map(r => r.status), ['ambiguous', 'missing', 'resolved', 'resolved', 'resolved', 'invalid', 'invalid', 'invalid']);
  assert.deepEqual(results[3].anchor, { kind: 'text', quote: '确认\n确认', start: 2, end: 7 });
  assert.equal(results[4].anchor.end, 2);
  const quote = '原件金额 120 元';
  const word = resolveBatch('source.docx', await wordEvidence(), [{ quote }]);
  assert.deepEqual(word.results[0].anchor, resolveTextAnchor(quote, { kind: 'text', quote }));
  assert.throws(() => resolveBatch('report.md', Buffer.from(report + '!'), targets, hash), /content changed/);
});

test('PDF batch never promotes uncertain placement to a resolved anchor', async () => {
  const bytes = pdfEvidence();
  const first = { page: 1, quote: upright.quote }, second = { page: 2, quote: rotated.quote };
  const { results } = resolveBatch('receipt.pdf', bytes, [second, { page: 1, quote: 'TOT' }, first,
    { page: 1, quote: '0' }, { page: 1, quote: 'missing' }, { page: 3, quote: 'TOTAL' }]);
  assert.deepEqual(results.map(r => r.reason ?? r.status),
    ['verify-placement', 'partial-run', 'verify-placement', 'ambiguous', 'missing', 'invalid']);
  assert.ok(results.every(r => !r.anchor));
  assert.deepEqual(results.map(r => r.candidate?.page), [2, undefined, 1, undefined, undefined, undefined]);
  await checkPlacement(bytes, [results[0].candidate, results[2].candidate]);
  const blank = resolveBatch('scan.pdf', pdfEvidence('0 0 10 10 re f\n'), [first]);
  assert.deepEqual(blank.results, [{ status: 'review', reason: 'no-text-layer' }]);
});
