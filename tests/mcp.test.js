// Real stdio + HTTP integration with disposable documents, not human E2E.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { utils, write as writeWorkbook } from 'xlsx';
import { buildBinary, version } from '../scripts/binary.mjs';

async function connect(t, exe, dir) {
  const child = spawn(exe, ['-no-open', '-root', dir], {
    stdio: ['pipe', 'pipe', 'inherit'], timeout: 30000,
  });
  const done = once(child, 'close');
  t.after(async () => {
    child.stdin.end();
    const [code] = await done;
    assert.equal(code, 0, 'MCP must exit cleanly on EOF');
  });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let seq = 0;
  async function rpc(method, params, notify = false) {
    const id = notify ? undefined : ++seq;
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    if (notify) return;
    for (;;) {
      const line = await lines.next();
      assert(!line.done, `server exited during ${method}`);
      const response = JSON.parse(line.value);
      if (response.id === undefined) continue;
      assert.equal(response.id, id);
      assert.equal(response.error, undefined, JSON.stringify(response.error));
      return response.result;
    }
  }
  const init = await rpc('initialize', {
    protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'integration', version: '1' },
  });
  assert.equal(init.serverInfo.version, version);
  await rpc('notifications/initialized', {}, true);
  const { tools } = await rpc('tools/list', {});
  assert.deepEqual(tools.map(t => t.name).sort(), ['read_annotations', 'write_annotations']);
  const write = tools.find(t => t.name === 'write_annotations');
  assert.deepEqual(write.inputSchema.required, ['revision']);
  return async (name, args = {}, failure) => {
    const response = await rpc('tools/call', { name, arguments: args });
    const text = response.content[0]?.text;
    if (failure) {
      assert.ok(response.isError, text);
      assert.match(text, failure);
      return;
    }
    assert.ok(!response.isError, text);
    return response.structuredContent;
  };
}

const root = mkdtempSync(join(tmpdir(), 'doublecheck-test-'));
process.on('exit', () => rmSync(root, { recursive: true, force: true }));
const [os, arch] = execFileSync('go', ['env', 'GOHOSTOS', 'GOHOSTARCH'], { encoding: 'utf8' }).trim().split(/\s+/);
const exe = join(root, buildBinary(root, os, arch));

test('the bundled Skill matches the release and its example works over MCP', async t => {
  const skill = execFileSync(exe, ['-skill']);
  assert.deepEqual(skill, readFileSync('skills/doublecheck/SKILL.md'));
  const text = skill.toString('utf8');
  const frontmatter = text.split(/^---\r?$/m)[1];
  assert.match(frontmatter, /^name: doublecheck$/m);
  assert.match(frontmatter, /^description: .+$/m);
  assert.equal(frontmatter.match(/^metadata:\r?\n  version: "(.+)"$/m)?.[1], version);
  assert.equal(execFileSync(exe, ['-version'], { encoding: 'utf8' }).trim(), version);

  const dir = mkdtempSync(join(root, 'skill-'));
  writeFileSync(join(dir, '审核报告.md'), '# 本期合计 120 元');
  mkdirSync(join(dir, '原件'));
  const book = utils.book_new();
  const sheet = utils.aoa_to_sheet([['', '项目', '数量', '金额'], ['', 'A', 1, 30], ['', 'B', 1, 40], ['', 'C', 1, 50]]);
  utils.book_append_sheet(book, sheet, '明细');
  writeFileSync(join(dir, '原件', '明细.xlsx'), writeWorkbook(book, { type: 'buffer', bookType: 'xlsx' }));
  const call = await connect(t, exe, dir);
  const example = JSON.parse(text.match(/```json\s*([\s\S]*?)```/)[1]);
  const before = await call('read_annotations');
  assert.equal(example.revision, before.revision);
  const receipt = await call('write_annotations', example);
  const after = await call('read_annotations', { author: 'ai', file: '原件/明细.xlsx' });
  assert.equal(receipt.url, before.url);
  assert.equal(after.revision, receipt.revision);
  assert.equal(after.annotations.length, 1);
  const [note] = after.annotations;
  assert.deepEqual(receipt.ids, [note.id]);
  assert.deepEqual(note.anchor, { kind: 'text', quote: '本期合计 120 元' });
  assert.deepEqual(note.reference.anchor, { kind: 'cells', sheet: '明细', range: 'B2:D4' });
  assert.match(note.hash, /^sha256:[0-9a-f]{64}$/);
  assert.match(note.reference.hash, /^sha256:[0-9a-f]{64}$/);
});

test('two tools, independent writers, linked notes, author isolation and combined filters', async t => {
  const dir = mkdtempSync(join(root, 'project-'));
  writeFileSync(join(dir, 'report.md'), '# Report');
  writeFileSync(join(dir, 'evidence.md'), 'Evidence');
  const a = await connect(t, exe, dir), b = await connect(t, exe, dir);
  const read = 'read_annotations', write = 'write_annotations';
  const { url, revision } = await a(read);
  assert.equal(revision, 0);
  assert.notEqual(url, (await b(read)).url);
  const { origin, hostname } = new URL(url);
  assert.equal(hostname, '127.0.0.1');
  assert.match(await (await fetch(url)).text(), /<html/);
  const report = { file: 'report.md', role: 'deliverable', anchor: { kind: 'text', quote: 'Report' } };
  const source = { file: 'evidence.md', role: 'source', anchor: { kind: 'text', start: 0, end: 8 } };
  const batch = { revision, annotations: [{ ...report, reference: source }, source] };
  const results = await Promise.allSettled([a(write, batch), b(write, batch)]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1, JSON.stringify(results));
  assert.match(results.find(r => r.status === 'rejected').reason.message, /locked|revision conflict/);
  const { ids } = results.find(r => r.status === 'fulfilled').value;
  const get = async () => (await fetch(url + 'data')).json();
  const state = await get();
  assert.equal(state.documents.length, 2);
  assert.equal(state.annotations.length, 2);
  const hash = state.annotations[0].hash;
  assert.equal(await (await fetch(url + 'file/' + encodeURIComponent(hash))).text(), '# Report');
  const post = (path, body) => fetch(url + path, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  assert.equal((await post('annotations', { revision: 1, delete: ids })).status, 400);
  const note = { revision: 1, annotations: [{ ...report, hash, comment: '请核实' }] };
  const response = await post('annotations', note);
  assert.equal(response.status, 200);
  assert.equal((await post('annotations', note)).status, 409);
  const query = async filter => (await b(read, filter)).annotations;
  const [human] = await query({ author: 'human', file: report.file });
  assert.equal(human.comment, '请核实');
  assert.deepEqual(await query({ author: 'human', file: source.file }), []);
  assert.equal((await query({ author: 'ai', file: report.file })).length, 1);
  assert.equal((await query({ file: source.file })).length, 2);
  assert.equal((await query({ author: 'human' })).length, 1);
  await b(read, { author: 'other' }, /author/);
  await b(write, { revision: 2, delete: [human.id] }, /read-only/);
  await b(write, { revision: 2, annotations: [{ ...report, id: human.id }] }, /read-only/);
  const updated = await b(write, { revision: 2, delete: [ids[1]], annotations: [{ ...report, id: ids[0], comment: 'updated' }] });
  assert.deepEqual(updated.ids, [ids[0]]);
  assert.equal((await a(read)).annotations.length, 2);
  const copied = await fetch(url + 'import?revision=3&name=copy.md', { method: 'POST', headers: { Origin: origin }, body: 'Evidence' });
  assert.equal((await copied.json()).imported, source.file);
  assert.equal(JSON.parse(readFileSync(join(dir, '.dcheck'))).revision, 4);
});
