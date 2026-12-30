import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { buildBinary, version } from './binary.mjs';

// A failed cross-build must never leave a partially updated candidate.
mkdirSync('bin', { recursive: true });
const target = join('bin', `v${version}`);
const stage = mkdtempSync(join('bin', '.build-'));
const skill = 'skills/doublecheck';
const bundle = 'doublecheck-skill.zip';
const artifacts = [];
const docs = [
  'README.md',
  'docs/cover.png',
  'docs/agent-setup.md',
  'docs/privacy.md',
  'docs/implementation-plan.md',
  'docs/e2e.md',
  'docs/e2e-anchor-integrity.md',
  'docs/e2e-anchor-reasoning.md',
  'docs/decisions.md',
];
function entries(dir, prefix = '') {
  const result = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const name = prefix ? `${prefix}/${entry.name}` : entry.name;
    result.push(name);
    if (entry.isDirectory()) result.push(...entries(join(dir, entry.name), name));
  }
  return result;
}
try {
  for (const os of ['linux', 'darwin', 'windows']) {
    for (const arch of ['amd64', 'arm64']) {
      const name = buildBinary(stage, os, arch);
      artifacts.push(name);
    }
  }
  writeFileSync(join(stage, bundle), execFileSync('go', ['run', '.', '-skill-zip']));
  artifacts.push(bundle);
  const instructions = entries(skill).filter(name => name.endsWith('.md')).map(name => `${skill}/${name}`);
  for (const file of [...instructions, ...docs]) {
    const destination = join(stage, file);
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(file, destination);
    artifacts.push(file);
  }
  const checksums = artifacts.map(file => {
    const digest = createHash('sha256').update(readFileSync(join(stage, file))).digest('hex');
    return `${digest}  ${file}`;
  });
  writeFileSync(join(stage, 'SHA256SUMS'), checksums.join('\n') + '\n');
  if (existsSync(target)) {
    // Never discard user files stored alongside a release.
    const outputs = new Set(entries(stage));
    for (const name of entries(target)) {
      if (!outputs.has(name)) {
        throw new Error(`Refusing to overwrite unexpected entry: ${join(target, name)}`);
      }
    }
    // Keep the last successful build available until the new directory is complete.
    const previous = `${stage}-previous`;
    renameSync(target, previous);
    try {
      renameSync(stage, target);
    } catch (error) {
      renameSync(previous, target);
      throw error;
    }
    rmSync(previous, { recursive: true });
  } else {
    renameSync(stage, target);
  }
  console.log(`${target}: MCP binaries + ${bundle} + docs (${checksums.length} files) + SHA256SUMS`);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
