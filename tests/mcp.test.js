// Real stdio + HTTP integration with disposable documents, not human E2E.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { utils, write as writeWorkbook } from 'xlsx';
import JSZip from 'jszip';
import { buildBinary, version } from '../scripts/binary.mjs';
import { resolveTextAnchor } from '../web/renderers/text-content.js';
import { checkPlacement, chinesePDF, pdfEvidence, report, rotated, upright, wordEvidence } from './fixtures/evidence.js';

async function connect(t, exe, dir, cwd = root) {
  const child = spawn(exe, ['-no-open', ...(dir ? ['-root', dir] : [])], {
    cwd,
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
  assert.deepEqual(tools.map(t => t.name).sort(), ['inspect_evidence', 'open_workspace', 'read_annotations', 'resolve_evidence', 'write_annotations']);
  for (const { inputSchema } of tools) {
    assert.equal(inputSchema.properties.workspace.type, 'string');
    assert(!inputSchema.required?.includes('workspace'));
  }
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
  const call = await connect(t, exe, null, dir);
  const example = JSON.parse(text.match(/```json\s*([\s\S]*?)```/)[1]);
  const before = await call('open_workspace', { workspace: dir });
  assert.deepEqual(before.files, ['原件/明细.xlsx', '审核报告.md']);
  assert.equal(before.initialized, true);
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

test('file batches share inline validation, revisions and atomicity without trusting the file', async t => {
  const dir = mkdtempSync(join(root, 'batch-'));
  mkdirSync(join(dir, '.dc/tmp/job'), { recursive: true });
  writeFileSync(join(dir, 'report.md'), 'Total');
  const call = await connect(t, exe, null, dir);
  const { revision } = await call('open_workspace', { workspace: dir });
  const file = '.dc/tmp/job/edits.json';
  const req = { revision, batch_file: file };
  const note = { file: 'report.md', role: 'deliverable', anchor: { kind: 'text', quote: 'Total' } };
  const write = 'write_annotations';
  const put = data => writeFileSync(join(dir, file), JSON.stringify(data));
  for (const bad of ['../outside.json', join(dir, file), '.dcheck', 'a\\b.json']) {
    await call(write, { ...req, batch_file: bad }, /batch_file/);
  }
  if (process.platform !== 'win32') {
    symlinkSync(join(dir, 'report.md'), join(dir, 'link.json'));
    await call(write, { ...req, batch_file: 'link.json' }, /regular/);
  }
  for (const extra of [{ revision }, { workspace: dir }, { annotations: [{ ...note, author: 'human' }] }]) {
    put(extra);
    await call(write, req, /unknown field/);
  }
  writeFileSync(join(dir, file), '{} {}');
  await call(write, req, /trailing/);
  put({ annotations: [note, { ...note, reference: { ...note, role: 'source', file: 'missing.md' } }] });
  await call(write, req, /annotations\[1\]\.reference/);
  assert.deepEqual((await call('read_annotations')).annotations, []);
  put({ annotations: [note] });
  await call(write, { ...req, delete: [] }, /not both/);
  const saved = await call(write, req);
  await call(write, req, /revision conflict/);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, file))), { annotations: [note] });
  put({ delete: saved.ids });
  await call(write, { ...req, revision: saved.revision });
  assert.deepEqual((await call('read_annotations')).annotations, []);
});

test('inspect_evidence: bounded navigation, reader parity, Chinese CID positions and scans', async t => {
  const dir = mkdtempSync(join(root, 'inspect-'));
  const md = 'report.md';
  writeFileSync(join(dir, md), `# 🚕 检查\n\n<b>字面标签</b> [证据](https://example.invalid/)\n\n${report}`);
  writeFileSync(join(dir, 'long.md'), '🚕' + 'a'.repeat(1600));
  writeFileSync(join(dir, 'zh.pdf'), chinesePDF());
  writeFileSync(join(dir, 'scan.pdf'), pdfEvidence('0 0 20 20 re f\n'));
  const call = await connect(t, exe, null, dir);
  await call('open_workspace', { workspace: dir });
  const inspect = 'inspect_evidence';
  const body = await call(inspect, { file: md });
  assert.deepEqual(body.headings, ['🚕 检查']);
  assert.equal(body.text, JSON.parse(execFileSync(process.execPath, ['scripts/text-anchor.mjs', join(dir, md)])).text);
  const window = await call(inspect, { file: 'long.md' });
  assert.equal(window.next, 1501);
  assert.equal((await call(inspect, { file: 'long.md', offset: window.next })).text, 'a'.repeat(101) + '\n');
  await call(inspect, { file: 'long.md', offset: 1 }, /UTF-16/);
  const hits = await call(inspect, { file: 'long.md', query: 'aa' });
  assert.equal(hits.hits.length, 12);
  assert.equal(hits.next, 14);
  await call(inspect, { file: '../other.md' }, /invalid/);
  await call(inspect, { file: 'zh.pdf', page: 3 }, /out of range/);
  assert.equal((await call(inspect, { file: 'scan.pdf' })).review, 'no-text-layer');
  assert.equal((await call(inspect, { file: 'zh.pdf' })).text, '本期款');
  mkdirSync(join(dir, '.dc/tmp/job'), { recursive: true });
  const ledger_file = '.dc/tmp/job/in.json';
  writeFileSync(join(dir, ledger_file), JSON.stringify({ deliverable: md, facts: [
    { key: 'cid', quote: '合计 120 元', source: { file: 'zh.pdf', page: 1, quote: '期' } },
    { key: 'scan', quote: '合计 120 元', source: { file: 'scan.pdf', page: 1, quote: '期' } },
  ] }));
  const result = await call('resolve_evidence', { ledger_file });
  assert.equal(result.batch_file, undefined);
  const [cid, scan] = JSON.parse(readFileSync(join(dir, result.issues_file)));
  assert.equal(scan.reason, 'no-text-layer');
  assert.equal(cid.reason, 'review');
  assert.equal(cid.candidate.boxes[0][0], .25); // (second glyph x=120 - crop x=20) / 400
  assert.equal(cid.candidate.boxes[0][2], .05);
});

test('anchor walkthrough: resolve rendered quotes, verify PDF candidates, publish and reopen', async t => {
  const dir = mkdtempSync(join(root, 'walkthrough-'));
  const bundle = await JSZip.loadAsync(execFileSync(exe, ['-skill-zip']));
  const guide = await bundle.file('doublecheck/references/evidence.md').async('string');
  const { deliverable: md, facts: [a, b] } = JSON.parse(guide.match(/```json\s*([\s\S]*?)```/)[1]);
  const docx = a.source.file, pdf = b.source.file;
  mkdirSync(join(dir, '原件'));
  writeFileSync(join(dir, md), `| 对账明细 |
| --- |
| 订单 A：**120 元** |
| 订单 B：**120 元** |`);
  writeFileSync(join(dir, docx), await wordEvidence());
  writeFileSync(join(dir, pdf), pdfEvidence('BT /F1 20 Tf 100 520 Td (TOTAL) Tj 0 -60 Td (120.0) Tj ET\n'));
  const call = await connect(t, exe, null, dir);
  const { revision } = await call('open_workspace', { workspace: dir });
  const rows = await call('inspect_evidence', { file: md, query: '120 元' });
  assert.equal(rows.hits.length, 2);
  const receipt = await call('inspect_evidence', { file: pdf, page: 2 });
  assert.equal(receipt.pages, 2);
  assert.equal(receipt.text, 'TOTAL\n120.0');
  const ledger_file = '.dc/tmp/demo/facts.json';
  mkdirSync(join(dir, '.dc/tmp/demo'), { recursive: true });
  const json = file => JSON.parse(readFileSync(join(dir, file)));
  const resolve = facts => {
    writeFileSync(join(dir, ledger_file), JSON.stringify({ deliverable: md, hash: rows.hash, facts }));
    return call('resolve_evidence', { ledger_file });
  };
  assert.equal(b.source.quote, receipt.text);
  const first = await resolve([a, b, { ...a, key: 'markup', quote: '**120 元**' },
    { ...a, key: 'repeat', context: '' }, { ...b, key: 'partial', source: { ...b.source, quote: 'TOT' } }]);
  assert.equal(first.resolved, 1);
  assert.deepEqual(first.issues, ['B', 'markup', 'repeat', 'partial']);
  assert.equal(json(first.batch_file).annotations.length, 1);
  assert.equal((await call('read_annotations')).revision, revision);
  const issues = json(first.issues_file);
  assert.deepEqual(issues.map(i => i.reason), ['review', 'missing', 'ambiguous', 'review']);
  assert.equal(issues[3].candidate, undefined);
  t.diagnostic('Markdown: **120 元** is missing, 120 元 is ambiguous. Only the complete pair entered the batch.');
  const { candidate, hash } = issues[0];
  await checkPlacement(readFileSync(join(dir, pdf)), [candidate]);
  t.diagnostic('PDF: two lines verified against known rotated geometry. Partial text has no guessed box.');
  const ready = await resolve([a, { ...b, source: { file: pdf, hash, anchor: candidate } }]);
  assert.equal(ready.unresolved, 0);
  assert.notEqual(ready.batch_file, first.batch_file);
  const { annotations } = json(ready.batch_file);
  assert.deepEqual(annotations.map(n => n.anchor.start), rows.hits.map(h => h.start));
  const saved = await call('write_annotations', { revision, batch_file: ready.batch_file });
  const reopen = await connect(t, exe, null, dir);
  const read = await reopen('read_annotations');
  assert.equal(read.annotations.length, 2);
  assert.deepEqual(read.annotations.map(n => n.id), saved.ids);
  // Independently check the persisted positions against the production reader.
  const bodies = new Map([md, docx].map(file => [file, JSON.parse(execFileSync(process.execPath,
    ['scripts/text-anchor.mjs', join(dir, file)])).text]));
  for (const [i, { id, author, ...note }] of read.annotations.entries()) {
    assert.deepEqual(note, annotations[i]);
    const range = resolveTextAnchor(bodies.get(md), note.anchor);
    assert.equal(bodies.get(md).slice(range.start - 5, range.end), [a.context, b.context][i]);
    if (note.reference.anchor.kind === 'pdf') await checkPlacement(readFileSync(join(dir, pdf)), [note.reference.anchor]);
    else assert.equal(resolveTextAnchor(bodies.get(docx), note.reference.anchor).quote, a.source.quote);
  }
  t.diagnostic('MCP: two linked annotations reopened in a fresh process; all four endpoints verified.');
});

test('paired evidence survives MCP persistence; diagnose each endpoint and repair only failed pairs', async t => {
  const dir = mkdtempSync(join(root, 'evidence-'));
  const md = 'report.md', word = 'sources/detail.docx', pdf = 'sources/receipt.pdf';
  mkdirSync(join(dir, 'sources'));
  writeFileSync(join(dir, md), report);
  writeFileSync(join(dir, word), await wordEvidence());
  writeFileSync(join(dir, pdf), pdfEvidence());
  const call = await connect(t, exe, null, dir);
  const { revision } = await call('open_workspace', { workspace: dir });
  const text = quote => ({ kind: 'text', quote });
  const total = text('合计 120 元'), amount = text('原件金额 120 元');
  const second = { ...text('确认'), start: 5, end: 7 }; // 🚕 occupies two UTF-16 units.
  const pair = (anchor, source) => ({ file: md, role: 'deliverable', anchor,
    reference: { file: source.kind === 'pdf' ? pdf : word, role: 'source', anchor: source } });
  const annotations = [
    pair(total, amount), pair(second, upright), pair(text('确认\n确认'), rotated),
    pair(text('*合计* 120 元'), amount), // present only in the table source
    pair(text('确认'), text('原件金额 999 元')),
    pair({ ...total, start: 1, end: 1 + total.quote.length }, amount), // unique elsewhere: do not relocate
  ];
  const { ids } = await call('write_annotations', { revision, annotations });
  const stored = await call('read_annotations');
  assert.deepEqual(stored.annotations, JSON.parse(readFileSync(join(dir, '.dcheck'))).annotations);
  assert.deepEqual(stored.annotations.map(n => n.id), ids);

  // Use the same isolated DOM and production renderers as the offline CLI.
  const bodies = new Map([md, word].map(file => [file, JSON.parse(execFileSync(process.execPath,
    ['scripts/text-anchor.mjs', join(dir, file)], { encoding: 'utf8' })).text]));
  assert.ok(bodies.get(md).startsWith('🚕确认\n确认\n'));
  assert.equal(bodies.get(word), amount.quote);
  function diagnose(notes) {
    const failures = [];
    for (const note of notes) {
      for (const { role, file, anchor } of [note, note.reference]) {
        if (anchor.kind === 'pdf') continue;
        const body = bodies.get(file);
        let range;
        try { range = resolveTextAnchor(body, anchor); }
        catch (error) { failures.push([note.id, role, file, error.message]); continue; }
        assert.equal(body.slice(range.start, range.end), anchor.quote);
      }
    }
    return failures;
  }
  assert.deepEqual(diagnose(stored.annotations), [
    [ids[3], 'deliverable', md, '未找到完全匹配的引文。'],
    [ids[4], 'deliverable', md, '引文有多处匹配，请补充上下文或指定偏移。'],
    [ids[4], 'source', word, '未找到完全匹配的引文。'],
    [ids[5], 'deliverable', md, '引文与指定位置的正文不符。'],
  ]);
  assert.deepEqual(stored.annotations[1].anchor, second);
  const bytes = readFileSync(join(dir, pdf));
  const pages = stored.annotations.slice(1, 3).map(n => n.reference.anchor);
  assert.deepEqual(pages, [upright, rotated]);
  await checkPlacement(bytes, pages);
  await assert.rejects(checkPlacement(bytes, [{ ...rotated, boxes: upright.boxes }]), /misplaced evidence/);

  const repairs = [pair(total, amount), pair(second, amount), pair(text('🚕确认'), amount)]
    .map((edit, i) => ({ ...edit, id: ids[i + 3] }));
  await call('write_annotations', { revision: stored.revision, annotations: repairs });
  const fixed = await call('read_annotations');
  assert.deepEqual(fixed.annotations.map(n => n.id), ids);
  assert.deepEqual(fixed.annotations.slice(0, 3), stored.annotations.slice(0, 3));
  assert.deepEqual(diagnose(fixed.annotations), []);

  // A stale reference on the second edit must roll back the entire write.
  const old = fixed.annotations[0].reference;
  writeFileSync(join(dir, word), await wordEvidence(999));
  await call('write_annotations', { revision: fixed.revision, annotations: [
    pair(total, upright), { ...pair(total, amount), reference: old },
  ] }, /content changed/);
  assert.deepEqual(await call('read_annotations'), fixed);
});

test('dynamic workspaces initialize on demand and never follow the last call', async t => {
  const a = mkdtempSync(join(root, 'cwd-')), b = mkdtempSync(join(root, 'other-'));
  const call = await connect(t, exe, null, a);
  const read = 'read_annotations', write = 'write_annotations';
  await call(read, {}, /workspace/);
  await call(read, { workspace: '.' }, /absolute/);
  await call(read, { workspace: a, file: '../bad.md' }, /relative/);
  await call(read, { workspace: b });
  await call(read, {}, /workspace/);
  assert(!existsSync(join(a, '.dcheck')));
  const first = await call(read, { workspace: a });
  assert.equal(first.revision, 1);
  assert.deepEqual(JSON.parse(readFileSync(join(a, '.dcheck'))), {
    schemaVersion: 1, revision: 1, documents: [], annotations: [],
  });
  const second = await call(read, { workspace: b });
  assert.notEqual(first.url, second.url);
  assert.equal(new URL(first.url).origin, new URL(second.url).origin);
  writeFileSync(join(b, 'file.md'), 'Other project');
  const change = { workspace: b, revision: second.revision, annotations: [
    { file: 'file.md', role: 'deliverable', anchor: { kind: 'text', quote: 'Other project' } },
  ] };
  assert.equal((await call(write, change)).url, second.url);
  assert.deepEqual(await call(read), first);
  const data = async url => (await fetch(url + 'data')).json();
  assert.equal((await data(first.url)).annotations.length, 0);
  assert.equal((await data(second.url)).annotations.length, 1);
  const fresh = await connect(t, exe, null, b);
  assert.equal((await fresh(read)).revision, 2);
  await fresh(write, { ...change, revision: 1 }, /revision conflict/);
  const fixed = await connect(t, exe, a);
  await fixed(write, change, /does not match/);
  assert.equal((await fixed(read, { workspace: a })).revision, 1);
  rmSync(join(a, '.dcheck'));
  await call(read, {}, /dcheck/);
  assert.equal((await fetch(first.url + 'files')).status, 400);
  assert(!existsSync(join(a, '.dcheck')));
});

test('open_workspace lists all relative paths and never silently switches roots', async t => {
  const workspace = realpathSync(mkdtempSync(join(root, 'tree-')));
  const child = join(workspace, 'workspace');
  const open = 'open_workspace';
  const call = await connect(t, exe, null, workspace);
  await call(open, {}, /workspace/);
  for (const folder of ['workspace/reports/final', 'workspace/sources/2025', '.private', 'workspace/node_modules']) {
    mkdirSync(join(workspace, folder), { recursive: true });
  }
  for (const file of ['.private/secret.md', 'workspace/node_modules/pkg.md', 'workspace/archive.zip']) {
    writeFileSync(join(workspace, file), 'ignore');
  }
  const file = 'workspace/reports/final/report.md';
  writeFileSync(join(workspace, file), 'Report');
  const paths = Array.from({ length: 70 }, (_, i) => `workspace/sources/2025/${i}.md`);
  for (const path of paths) writeFileSync(join(workspace, path), 'Source');
  const first = await call(open, { workspace });
  assert.equal(first.workspace, workspace);
  assert.equal(first.suggested_workspace, child);
  assert.deepEqual(first.files, [file, ...paths.sort()]);
  const nested = await call(open, { workspace: child });
  assert.notEqual(first.url, nested.url);
  assert.equal(nested.files[0], 'reports/final/report.md');
  const receipt = await call('write_annotations', { workspace, revision: first.revision, annotations: [{
    file: first.files[0], role: 'deliverable', anchor: { kind: 'text', quote: 'Report' },
    reference: { file: first.files[1], role: 'source', anchor: { kind: 'text', quote: 'Source' } },
  }] });
  assert.equal(receipt.url, first.url);
  writeFileSync(join(workspace, 'added.md'), 'New');
  const again = await call(open);
  assert.equal(again.initialized, false);
  assert.equal(again.revision, receipt.revision);
  assert.equal(again.workspace, workspace);
  assert.equal(again.files[0], 'added.md');
  assert.deepEqual(again.nested_projects, ['workspace']);
  const another = join(workspace, 'another');
  mkdirSync(another);
  const empty = await call(open, { workspace: another });
  assert.deepEqual(empty.files, []);
  assert.match(empty.guidance, /No supported documents/);
  const multiple = await call(open);
  assert.deepEqual(multiple.nested_projects, ['another', 'workspace']);
  assert.equal(multiple.suggested_workspace, undefined);
  assert.equal(multiple.url, first.url);
  const fixed = await connect(t, exe, child);
  await fixed(open, { workspace }, /does not match/);
  assert.equal((await fixed(open)).workspace, child);
});

test('independent writers, linked notes, author isolation and combined filters', async t => {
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
