import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
if (!/^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/.test(version)) {
  throw new Error('Expected a release version in package.json, e.g. 0.1.0 or 0.1.0-rc.1');
}

export function buildBinary(dir, os, arch) {
  const name = `doublecheck-${os}-${arch}${os === 'windows' ? '.exe' : ''}`;
  execFileSync('go', [
    'build', '-trimpath', '-buildvcs=false', '-ldflags', `-s -w -X main.version=${version}`,
    '-o', join(dir, name), '.',
  ], {
    env: { ...process.env, CGO_ENABLED: '0', GOOS: os, GOARCH: arch },
    stdio: 'inherit',
  });
  return name;
}
