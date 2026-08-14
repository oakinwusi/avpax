import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));

function runGuardCase(name, mutation, prepare = '') {
  const dir = mkdtempSync(join(tmpdir(), `avpax-guard-${name}-`));
  try {
    mkdirSync(join(dir, 'scripts'), { recursive: true });
    mkdirSync(join(dir, 'tests'), { recursive: true });
    mkdirSync(join(dir, 'fixtures', 'base'), { recursive: true });
    cpSync(join(root, 'scripts/test-with-fixture-guard.mjs'), join(dir, 'scripts/test-with-fixture-guard.mjs'));
    writeFileSync(join(dir, 'fixtures', 'base', 'source.txt'), 'source');
    writeFileSync(join(dir, 'fixtures', 'base', 'other.txt'), 'other');
    if (prepare) prepare(dir);
    writeFileSync(join(dir, 'tests', 'mutation.test.mjs'), `import test from 'node:test';\nimport { mkdirSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';\nimport { join } from 'node:path';\nimport { fileURLToPath } from 'node:url';\nconst root = fileURLToPath(new URL('..', import.meta.url));\ntest('fixture mutation probe', () => { ${mutation} });\n`);
    const { NODE_TEST_CONTEXT, ...childEnv } = process.env;
    return spawnSync(process.execPath, [join(dir, 'scripts/test-with-fixture-guard.mjs')], { cwd: dir, encoding: 'utf8', env: childEnv });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('fixture guard inventories legitimate symlinks and rejects all fixture mutations', () => {
  const clean = runGuardCase('existing-symlink', '', (dir) => symlinkSync('source.txt', join(dir, 'fixtures', 'base', 'link')));
  assert.equal(clean.status, 0, clean.stderr);

  const cases = [
    ['ignored-addition', "mkdirSync(join(root, 'fixtures/base/.avpax'), { recursive: true }); writeFileSync(join(root, 'fixtures/base/.avpax/run.json'), 'generated');"],
    ['deletion', "unlinkSync(join(root, 'fixtures/base/source.txt'));"],
    ['modification', "writeFileSync(join(root, 'fixtures/base/source.txt'), 'changed');"],
    ['symlink-addition', "symlinkSync('source.txt', join(root, 'fixtures/base/link'));"],
    ['symlink-retarget', "unlinkSync(join(root, 'fixtures/base/link')); symlinkSync('other.txt', join(root, 'fixtures/base/link'));"],
  ];
  for (const [name, mutation] of cases) {
    const result = runGuardCase(name, mutation, name === 'symlink-retarget' ? (dir) => symlinkSync('source.txt', join(dir, 'fixtures', 'base', 'link')) : undefined);
    assert.notEqual(result.status, 0, `${name}: mutation was accepted`);
    assert.match(result.stderr, /fixture integrity guard/, `${name}: no intentional integrity diagnostic`);
    assert.doesNotMatch(result.stderr, /ReferenceError.*readlinkSync/, `${name}: symlink handling regressed to ReferenceError`);
  }
});
