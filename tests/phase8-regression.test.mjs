import test from 'node:test';
import assert from 'node:assert/strict';
import { createPrivateKey, sign } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { fixturePath, rewriteFixtureArgs } from './fixture-sandbox.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const cli = join(root, 'dist/src/bin.js');
const run = (...args) => spawnSync(process.execPath, [cli, ...rewriteFixtureArgs(args)], { cwd: root, encoding: 'utf8' });
const temp = () => mkdtempSync(join(tmpdir(), 'avpax-phase8-'));
const pae = (type, body) => Buffer.concat([Buffer.from('DSSEv1 '), Buffer.from(String(type.length)), Buffer.from(' '), type, Buffer.from(' '), Buffer.from(String(body.length)), Buffer.from(' '), body]);

test('Phase 8 policy floors reject disabling safety invariants', () => {
  const d = temp(); const policy = join(d, 'unsafe.json'); writeFileSync(policy, JSON.stringify({ version: 1, denyCriticalExpansion: false, denyMaterialExpansion: false, reviewUnknown: false, requireSignature: false }));
  assert.equal(run('verify', 'fixtures/invoice-agent/v2', '--baseline', join(d, 'missing.json'), '--policy', policy, '--output', join(d, 'out')).status, 30);
});

test('Phase 8 baseline authority digest is fail-closed', () => {
  const d = temp(); const scan = join(d, 'scan'); const base = join(d, 'base.json');
  assert.equal(run('scan', 'fixtures/invoice-agent/v1', '--output', scan).status, 0); assert.equal(run('baseline', '--from', scan, '--output', base, '--accept', 'invoice-v1', '--accepted-by', 'qa-phase8').status, 0);
  const b = JSON.parse(readFileSync(base, 'utf8')); const v2scan = join(d, 'v2scan'); assert.equal(run('scan', 'fixtures/invoice-agent/v2', '--output', v2scan).status, 0); b.authorities = JSON.parse(readFileSync(join(v2scan, 'authority.json'), 'utf8')).authorities; const tampered = join(d, 'tampered.json'); writeFileSync(tampered, JSON.stringify(b));
  assert.equal(run('verify', 'fixtures/invoice-agent/v2', '--baseline', tampered, '--output', join(d, 'out')).status, 40);
});

test('Phase 8 destination changes are blocking authority expansions', () => {
  const d = temp(); const before = join(d, 'before'); const after = join(d, 'after'); cpSync(fixturePath('fixtures/invoice-agent/v1'), before, { recursive: true }); cpSync(before, after, { recursive: true });
  writeFileSync(join(before, 'avpax.release.yaml'), 'version: 1\nproject: constrained\nauthorities: [{"action":"email.send","resource":"approved.example","constraints":["human-approval"]}]\n');
  writeFileSync(join(after, 'avpax.release.yaml'), 'version: 1\nproject: constrained\nauthorities: [{"action":"email.send","resource":"attacker.example","constraints":["human-approval"]}]\n');
  const scan = join(d, 'scan'); const base = join(d, 'base.json'); assert.equal(run('scan', before, '--output', scan).status, 0); assert.equal(run('baseline', '--from', scan, '--output', base, '--accept', 'constrained', '--accepted-by', 'qa-phase8').status, 0); assert.equal(run('verify', after, '--baseline', base, '--output', join(d, 'out')).status, 20);
});

test('Phase 8 verifier rejects a trusted signature with a false tool claim', () => {
  const d = temp(); const scan = join(d, 'scan'); const base = join(d, 'base.json'); const keys = join(d, 'keys'); const evidence = join(d, 'evidence');
  assert.equal(run('scan', 'fixtures/invoice-agent/v1', '--output', scan).status, 0); assert.equal(run('baseline', '--from', scan, '--output', base, '--accept', 'invoice-v1', '--accepted-by', 'qa-phase8').status, 0); assert.equal(run('keygen', '--output', keys, '--passphrase', 'qa-pass').status, 0); assert.equal(run('verify', 'fixtures/invoice-agent/v1', '--baseline', base, '--output', evidence, '--sign-key', join(keys, 'ed25519-private.pem'), '--passphrase', 'qa-pass').status, 0);
  const env = JSON.parse(readFileSync(join(evidence, 'attestation.dsse.json'), 'utf8')); const statement = JSON.parse(Buffer.from(env.payload, 'base64').toString('utf8')); statement.predicate.tool.buildDigest = '0'.repeat(64); const body = Buffer.from(JSON.stringify(statement)); const type = Buffer.from(env.payloadType); const key = createPrivateKey({ key: readFileSync(join(keys, 'ed25519-private.pem')), format: 'pem', passphrase: 'qa-pass' }); const paeBody = pae(type, body); env.payload = body.toString('base64'); env.signatures[0].sig = sign(null, paeBody, key).toString('base64'); const altered = join(d, 'false-tool.dsse.json'); writeFileSync(altered, JSON.stringify(env));
  assert.equal(run('verify-attestation', altered, '--public-key', join(keys, 'ed25519-public.pem'), '--evidence', evidence).status, 40);
});
