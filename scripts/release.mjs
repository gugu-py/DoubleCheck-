import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildBinary, version } from './binary.mjs';

// A failed cross-build must never leave a partially updated candidate.
mkdirSync('bin', { recursive: true });
const target = join('bin', `v${version}`);
const stage = mkdtempSync(join('bin', '.build-'));
const checksums = [];
try {
  for (const os of ['linux', 'darwin', 'windows']) {
    for (const arch of ['amd64', 'arm64']) {
      const name = buildBinary(stage, os, arch);
      const digest = createHash('sha256').update(readFileSync(join(stage, name))).digest('hex');
      checksums.push(`${digest}  ${name}`);
    }
  }
  writeFileSync(join(stage, 'SHA256SUMS'), checksums.join('\n') + '\n');
  if (existsSync(target)) {
    // Never discard user files stored alongside a release.
    const outputs = new Set(readdirSync(stage));
    for (const entry of readdirSync(target, { withFileTypes: true })) {
      if (!entry.isFile() || !outputs.has(entry.name)) {
        throw new Error(`Refusing to overwrite unexpected entry: ${join(target, entry.name)}`);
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
  console.log(`${target}: ${checksums.length} binaries + SHA256SUMS`);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
