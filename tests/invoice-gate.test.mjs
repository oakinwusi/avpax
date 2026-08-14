import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { rewriteFixtureArgs } from './fixture-sandbox.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const cli = join(root, 'dist/src/bin.js');
const run = (...args) => spawnSync(process.execPath, [cli, ...rewriteFixtureArgs(args)], { cwd: root, encoding: 'utf8' });

test('Invoice Agent v2 email.send is a critical baseline expansion', () => {
  const dir = mkdtempSync(join(tmpdir(), 'avpax-test-'));
  const scan = join(dir, 'v1'); const baseline = join(dir, 'baseline.json');
  assert.equal(run('scan', 'fixtures/invoice-agent/v1', '--output', scan).status, 0);
  assert.equal(run('baseline', '--from', scan, '--output', baseline, '--accept', 'invoice-v1', '--accepted-by', 'qa-invoice-gate').status, 0);
  const result = run('verify', 'fixtures/invoice-agent/v2', '--baseline', baseline, '--output', join(dir, 'v2'));
  assert.equal(result.status, 20);
  assert.match(result.stdout, /authority\.critical-expansion/);
});

test('standards command is offline and reports exact identifiers', () => {
  const result = run('standards');
  assert.equal(result.status, 0);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.standards.find(x => x.id === 'in-toto-attestation').statementType, 'https://in-toto.io/Statement/v1');
  assert.equal(parsed.standards.find(x => x.id === 'nist-ai-800-2').status, 'initial public draft; not final');
});
