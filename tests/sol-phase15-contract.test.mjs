import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { rewriteFixtureArgs } from './fixture-sandbox.mjs';
import { canonicalJson } from '../dist/packages/release-core/src/index.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const cli = join(root, 'dist/src/bin.js');
const run = (cwd, ...args) => spawnSync(process.execPath, [cli, ...rewriteFixtureArgs(args)], { cwd, encoding: 'utf8' });
const hash = value => createHash('sha256').update(value).digest('hex');

test('Phase 15 runtime baseline validation rejects unknown nested provenance location fields', () => {
  const dir = mkdtempSync(join(tmpdir(), 'avpax-sol15-'));
  const scan = join(dir, 'scan');
  const baselinePath = join(dir, 'baseline.json');
  assert.equal(run(root, 'scan', 'fixtures/invoice-agent/v1', '--output', scan).status, 0);
  assert.equal(run(root, 'baseline', '--from', scan, '--output', baselinePath,
    '--accept', 'v1', '--accepted-by', 'sol-phase15').status, 0);

  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  baseline.authorities[0].provenance.location.securityOverride = true;
  baseline.authorityManifestDigest = hash(canonicalJson({ schemaVersion: '1', authorities: baseline.authorities }));
  const tamperedPath = join(dir, 'baseline-unknown-location.json');
  writeFileSync(tamperedPath, `${canonicalJson(baseline)}\n`);

  const result = run(root, 'verify', 'fixtures/invoice-agent/v1', '--baseline', tamperedPath,
    '--output', join(dir, 'evidence'));
  assert.equal(result.status, 30, `stdout=${result.stdout}\nstderr=${result.stderr}`);
});
