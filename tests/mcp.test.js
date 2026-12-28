// Real stdio server + local HTTP, using only the fictional demo. Not human E2E.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { buildBinary, version } from '../scripts/binary.mjs';

async function withSession(exe, dir, session, run) {
  const child = spawn(exe, ['-no-open', '-sessions-dir', dir, '-session', session, '-root', 'demo'], {
    stdio: ['pipe', 'pipe', 'inherit'], timeout: 20000,
  });
  const done = once(child, 'close');
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let seq = 0;
  // Requests are serialized. Ignore asynchronous MCP notifications, not errors.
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
  try {
    const init = await rpc('initialize', {
      protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'integration', version: '1' },
    });
    assert.equal(init.serverInfo.version, version);
    await rpc('notifications/initialized', {}, true);
    const { tools } = await rpc('tools/list', {});
    const show = tools.find(t => t.name === 'show_markdown');
    assert.deepEqual(show.inputSchema.required, ['markdown']);
    assert(!('prior' in show.inputSchema.properties));
    return await run(async (name, args = {}, expectError = false) => {
      const response = await rpc('tools/call', { name, arguments: args });
      assert.equal(Boolean(response.isError), expectError, name);
      return response.structuredContent;
    });
  } finally {
    child.stdin.end();
    const [code] = await done;
    assert.equal(code, 0, 'MCP must exit cleanly on EOF');
  }
}

test('published tool contract, document isolation and restart with new local links', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'doublecheck-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const [os, arch] = execFileSync('go', ['env', 'GOHOSTOS', 'GOHOSTARCH'], { encoding: 'utf8' }).trim().split(/\s+/);
  const exe = join(dir, buildBinary(dir, os, arch));
  assert.equal(execFileSync(exe, ['-version'], { encoding: 'utf8' }).trim(), version);
  const message = { text: 'Please verify this figure', quotes: ['report#2@65,340,935,391'] };
  const id = await withSession(exe, dir, 'alpha', async call => {
    const plain = await call('show_markdown', { markdown: '# Plain' });
    assert.equal((await (await fetch(plain.url + 'data')).json()).markdown, '# Plain');
    const doc = await call('show_markdown', {
      markdown: '# Report\n\n[Evidence](#report)',
      sources: [{ id: 'report', path: 'annual.pdf' }],
    });
    const { origin, hostname } = new URL(doc.url);
    assert.equal(hostname, '127.0.0.1');
    assert.match(await (await fetch(doc.url)).text(), /<html/);
    const posted = await fetch(doc.url + 'feedback', {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(message),
    });
    assert.equal(posted.status, 204);
    assert.deepEqual((await call('read_feedback', { id: plain.id })).messages, []);
    return doc.id;
  });
  await withSession(exe, dir, 'beta', async call => {
    assert.deepEqual((await call('list_documents')).documents, []);
    await call('read_feedback', { id }, true);
  });
  await withSession(exe, dir, 'alpha', async call => {
    const { documents } = await call('list_documents');
    assert.equal(documents.length, 2);
    const { url } = documents.find(d => d.id === id);
    const data = await (await fetch(url + 'data')).json();
    assert.deepEqual(data.messages, [message]);
    assert.deepEqual((await call('read_feedback', { id })).messages, [message]);
    const bytes = await (await fetch(url + 'file/report')).arrayBuffer();
    assert.deepEqual(Buffer.from(bytes), readFileSync('demo/annual.pdf'));
  });
});
