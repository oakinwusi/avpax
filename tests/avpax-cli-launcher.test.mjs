import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const launcherRoot = join(root, 'packages/avpax-cli');

test('temporary avpax-cli launcher is minimal, pinned, and script-free', () => {
  const manifest = JSON.parse(readFileSync(join(launcherRoot, 'package.json'), 'utf8'));
  assert.equal(manifest.name, 'avpax-cli');
  assert.equal(manifest.version, '0.1.0');
  assert.deepEqual(manifest.bin, { 'avpax-cli': 'bin/avpax-cli.js' });
  assert.deepEqual(manifest.dependencies, { '@oakinwusi/avpax': '0.1.0' });
  assert.equal(manifest.scripts, undefined);
  assert.equal(manifest.publishConfig.access, 'public');
  assert.equal(manifest.repository.directory, 'packages/avpax-cli');

  const launcher = readFileSync(join(launcherRoot, 'bin/avpax-cli.js'), 'utf8');
  assert.equal(launcher, "#!/usr/bin/env node\n\nimport '@oakinwusi/avpax/dist/src/bin.js';\n");
});

test('temporary avpax-cli tarball contains only the launcher contract', () => {
  const packDir = mkdtempSync(join(tmpdir(), 'avpax-cli-pack-'));
  try {
    const report = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--ignore-scripts', '--json'], {
      cwd: launcherRoot,
      encoding: 'utf8',
      env: { ...process.env, npm_config_cache: join(packDir, 'npm-cache') },
    }))[0];
    assert.equal(report.name, 'avpax-cli');
    assert.equal(report.version, '0.1.0');
    assert.equal(report.filename, 'avpax-cli-0.1.0.tgz');
    assert.deepEqual(report.files.map(({ path }) => path).sort(), [
      'LICENSE',
      'NOTICE',
      'README.md',
      'bin/avpax-cli.js',
      'package.json',
    ]);
  } finally {
    rmSync(packDir, { recursive: true, force: true });
  }
});
