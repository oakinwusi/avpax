import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { rewriteFixtureArgs } from './fixture-sandbox.mjs';
import { canonicalJson, signEvidence } from '../dist/packages/release-core/src/index.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const cli = join(root, 'dist/src/bin.js');
const run = (cwd, ...args) => spawnSync(process.execPath, [cli, ...rewriteFixtureArgs(args)], { cwd, encoding: 'utf8' });
const temp = () => mkdtempSync(join(tmpdir(), 'avpax-sol11-'));
const hash = value => createHash('sha256').update(value).digest('hex');
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const write = (path, value) => writeFileSync(path, `${canonicalJson(value)}\n`);

function providerFixture() {
  const dir = temp(); const before = join(dir, 'before'); const after = join(dir, 'after');
  mkdirSync(before); mkdirSync(after);
  writeFileSync(join(before, 'avpax.release.yaml'), 'version: 1\nproject: provider-change\n');
  writeFileSync(join(after, 'avpax.release.yaml'), 'version: 1\nproject: provider-change\n');
  writeFileSync(join(before, 'agent.json'), JSON.stringify({ provider: 'provider-a', model: 'model-a' }));
  writeFileSync(join(after, 'agent.json'), JSON.stringify({ provider: 'provider-b', model: 'model-b' }));
  const scanBefore = join(dir, 'scan-before'); const scanAfter = join(dir, 'scan-after'); const baseline = join(dir, 'baseline.json');
  assert.equal(run(root, 'scan', before, '--output', scanBefore).status, 0);
  assert.equal(run(root, 'baseline', '--from', scanBefore, '--output', baseline, '--accept', 'before', '--accepted-by', 'sol-phase11').status, 0);
  assert.equal(run(root, 'scan', after, '--output', scanAfter).status, 0);
  return { dir, before, after, scanBefore, scanAfter, baseline };
}

function signedFixture() {
  const dir = temp(); const scan = join(dir, 'scan'); const baseline = join(dir, 'baseline.json');
  const keys = join(dir, 'keys'); const evidence = join(dir, 'evidence');
  assert.equal(run(root, 'scan', 'fixtures/invoice-agent/v1', '--output', scan).status, 0);
  assert.equal(run(root, 'baseline', '--from', scan, '--output', baseline, '--accept', 'v1', '--accepted-by', 'sol-phase11').status, 0);
  assert.equal(run(root, 'keygen', '--output', keys, '--passphrase', 'sol11-pass').status, 0);
  assert.equal(run(root, 'verify', 'fixtures/invoice-agent/v1', '--baseline', baseline, '--output', evidence,
    '--sign-key', join(keys, 'ed25519-private.pem'), '--passphrase', 'sol11-pass').status, 0);
  return { dir, keys, evidence };
}

test('Phase 11 all shipped JSON Schemas are syntactically valid', () => {
  const schemaDir = join(root, 'spec/schemas');
  for (const name of readdirSync(schemaDir).filter(name => name.endsWith('.json')).sort()) {
    assert.doesNotThrow(() => JSON.parse(readFileSync(join(schemaDir, name), 'utf8')), name);
  }
});

test('Phase 11 vendored checksum inventory matches every listed artifact', () => {
  const entries = readFileSync(join(root, 'spec/VENDORED_CHECKSUMS.sha256'), 'utf8').trim().split('\n');
  for (const line of entries) {
    const match = line.match(/^([a-f0-9]{64})  (.+)$/);
    assert.ok(match, `malformed checksum entry: ${line}`);
    assert.equal(hash(readFileSync(join(root, match[2]))), match[1], match[2]);
  }
});

test('Phase 11 baseline surface substitution cannot suppress provider/model expansion', () => {
  const f = providerFixture(); const baseline = read(f.baseline); baseline.surfaces = read(join(f.scanAfter, 'surface.json')).surfaces;
  const tampered = join(f.dir, 'tampered-baseline.json'); write(tampered, baseline);
  assert.notEqual(run(root, 'verify', f.after, '--baseline', tampered, '--output', join(f.dir, 'candidate')).status, 0);
});

test('Phase 11 diff --candidate reports material provider/model surface changes', () => {
  const f = providerFixture();
  const result = run(root, 'diff', '--baseline', f.baseline, '--candidate', f.scanAfter, '--format', 'json');
  assert.equal(result.status, 0);
  const value = JSON.parse(result.stdout);
  assert.ok(Array.isArray(value.surfaceChanges) && value.surfaceChanges.length > 0);
  assert.ok(value.surfaceSummary.material > 0);
});

test('Phase 11 baseline never infers acceptance label or accepting assertion', () => {
  const dir = temp(); const scan = join(dir, 'scan');
  assert.equal(run(root, 'scan', 'fixtures/invoice-agent/v1', '--output', scan).status, 0);
  assert.equal(run(root, 'baseline', '--from', scan, '--output', join(dir, 'missing-both.json')).status, 30);
  assert.equal(run(root, 'baseline', '--from', scan, '--output', join(dir, 'missing-actor.json'), '--accept', 'v1').status, 30);
});

test('Phase 11 extra positional arguments are rejected with usage exit 30', () => {
  const dir = temp();
  assert.equal(run(root, 'standards', 'unexpected').status, 30);
  assert.equal(run(root, 'scan', 'fixtures/invoice-agent/v1', 'unexpected', '--output', join(dir, 'scan')).status, 30);
  assert.equal(run(root, 'init', join(dir, 'project'), 'unexpected').status, 30);
});

test('Phase 11 security-relevant configured exclusions cannot produce PASS', () => {
  const dir = temp(); const before = join(dir, 'before'); const after = join(dir, 'after'); mkdirSync(before); mkdirSync(after);
  const config = 'version: 1\nproject: excluded-authority\nexclude:\n  - agent.json\n';
  writeFileSync(join(before, 'avpax.release.yaml'), config); writeFileSync(join(after, 'avpax.release.yaml'), config);
  writeFileSync(join(before, 'agent.json'), JSON.stringify({ tools: ['invoice.read'] }));
  writeFileSync(join(after, 'agent.json'), JSON.stringify({ tools: ['email.send'] }));
  const scan = join(dir, 'scan'); const baseline = join(dir, 'baseline.json');
  assert.equal(run(root, 'scan', before, '--output', scan).status, 0);
  assert.equal(run(root, 'baseline', '--from', scan, '--output', baseline, '--accept', 'excluded', '--accepted-by', 'sol-phase11').status, 0);
  assert.notEqual(run(root, 'verify', after, '--baseline', baseline, '--output', join(dir, 'candidate')).status, 0);
});

test('Phase 11 evidence verification rejects unknown release-index fields', () => {
  const f = signedFixture(); const releasePath = join(f.evidence, 'release-index.json'); const release = read(releasePath);
  release.securityOverride = true;
  const { releaseDigest: _old, ...unsigned } = release; release.releaseDigest = hash(Buffer.from(canonicalJson(unsigned))); write(releasePath, release);

  const manifestPath = join(f.evidence, 'evidence-manifest.json'); const manifest = read(manifestPath); manifest.releaseDigest = release.releaseDigest;
  const releaseEntry = manifest.files.find(item => item.path === 'release-index.json'); releaseEntry.sha256 = hash(readFileSync(releasePath)); releaseEntry.size = statSync(releasePath).size;
  const decisionPath = join(f.evidence, 'decision.json'); const decision = read(decisionPath); decision.releaseDigest = release.releaseDigest;
  const normalized = { ...manifest, manifestDigest: '', files: manifest.files.map(item => item.path === 'decision.json' ? { ...item, sha256: '', size: 0 } : item) };
  manifest.manifestDigest = hash(Buffer.from(canonicalJson(normalized))); decision.evidenceManifestDigest = manifest.manifestDigest; write(decisionPath, decision);
  const decisionEntry = manifest.files.find(item => item.path === 'decision.json'); decisionEntry.sha256 = hash(readFileSync(decisionPath)); decisionEntry.size = statSync(decisionPath).size; write(manifestPath, manifest);
  signEvidence(f.evidence, join(f.keys, 'ed25519-private.pem'), 'sol11-pass');

  assert.equal(run(root, 'verify-attestation', join(f.evidence, 'attestation.dsse.json'), '--public-key',
    join(f.keys, 'ed25519-public.pem'), '--evidence', f.evidence).status, 40);
});

test('Phase 11 vendored DSSE vectors contain a published executable vector', () => {
  const vectors = read(join(root, 'spec/attestation/v1/vectors.json'));
  assert.ok(Array.isArray(vectors.vectors) && vectors.vectors.length > 0);
  assert.ok(vectors.vectors.some(vector => vector.payloadType && vector.serializedBody && vector.pae));
});
