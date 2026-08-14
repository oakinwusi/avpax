import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createPrivateKey, sign } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { canonicalJson, signEvidence } from '../dist/packages/release-core/src/index.js';
import { rewriteFixtureArgs } from './fixture-sandbox.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const cli = join(root, 'dist/src/bin.js');
const run = (cwd, ...args) => spawnSync(process.execPath, [cli, ...rewriteFixtureArgs(args)], { cwd, encoding: 'utf8' });
const temp = () => mkdtempSync(join(tmpdir(), 'avpax-sol9-'));
const hash = value => createHash('sha256').update(value).digest('hex');
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const write = (path, value) => writeFileSync(path, `${canonicalJson(value)}\n`);
const pae = (type, body) => Buffer.concat([Buffer.from('DSSEv1 '), Buffer.from(String(type.length)), Buffer.from(' '), type, Buffer.from(' '), Buffer.from(String(body.length)), Buffer.from(' '), body]);

function fixture() {
  const dir = temp(); const scan = join(dir, 'scan'); const baseline = join(dir, 'baseline.json');
  const keys = join(dir, 'keys'); const evidence = join(dir, 'evidence');
  assert.equal(run(root, 'scan', 'fixtures/invoice-agent/v1', '--output', scan).status, 0);
  assert.equal(run(root, 'baseline', '--from', scan, '--output', baseline, '--accept', 'invoice-v1', '--accepted-by', 'sol-phase9').status, 0);
  assert.equal(run(root, 'keygen', '--output', keys, '--passphrase', 'sol9-pass').status, 0);
  assert.equal(run(root, 'verify', 'fixtures/invoice-agent/v1', '--baseline', baseline, '--output', evidence,
    '--sign-key', join(keys, 'ed25519-private.pem'), '--passphrase', 'sol9-pass').status, 0);
  return { dir, scan, baseline, keys, evidence };
}

function rewriteAndResign(f, relativePath, mutate, decisionMutate = () => {}, rawSigner = false) {
  const path = join(f.evidence, relativePath); const document = read(path); mutate(document); write(path, document);
  const manifestPath = join(f.evidence, 'evidence-manifest.json'); const manifest = read(manifestPath);
  const entry = manifest.files.find(x => x.path === relativePath); entry.sha256 = hash(readFileSync(path)); entry.size = statSync(path).size;
  const decisionPath = join(f.evidence, 'decision.json'); const decision = read(decisionPath);
  const digestField = { 'release-index.json': null, 'surface.json': 'surfaceDigest', 'authority.json': 'authorityDigest',
    'coverage.json': null, 'changes.json': 'changesDigest', 'checks.json': 'checksDigest',
    'ai-bom.cdx.json': 'bomDigest' }[relativePath];
  if (digestField) decision[digestField] = entry.sha256;
  if (relativePath === 'release-index.json') { decision.releaseDigest = document.releaseDigest; manifest.releaseDigest = document.releaseDigest; }
  decisionMutate(decision, document);
  const normalized = { ...manifest, manifestDigest: '', files: manifest.files.map(x => x.path === 'decision.json' ? { ...x, sha256: '', size: 0 } : x) };
  manifest.manifestDigest = hash(Buffer.from(canonicalJson(normalized)));
  decision.evidenceManifestDigest = manifest.manifestDigest;
  write(decisionPath, decision);
  const decisionEntry = manifest.files.find(x => x.path === 'decision.json');
  decisionEntry.sha256 = hash(readFileSync(decisionPath)); decisionEntry.size = statSync(decisionPath).size;
  write(manifestPath, manifest);
  if (!rawSigner) { signEvidence(f.evidence, join(f.keys, 'ed25519-private.pem'), 'sol9-pass'); return; }
  const envelopePath = join(f.evidence, 'attestation.dsse.json'); const envelope = read(envelopePath);
  const statement = JSON.parse(Buffer.from(envelope.payload, 'base64').toString('utf8'));
  const artifactField = { 'release-index.json': 'releaseIndex', 'surface.json': 'surface', 'authority.json': 'authority',
    'coverage.json': 'coverage', 'changes.json': 'changes', 'checks.json': 'checks', 'ai-bom.cdx.json': 'bom', 'evidence.json': 'evidence' }[relativePath];
  statement.predicate.evidenceManifest.sha256 = manifest.manifestDigest;
  statement.predicate.decision.sha256 = hash(readFileSync(decisionPath));
  statement.predicate.decision.verdict = decision.verdict;
  if (artifactField) statement.predicate.artifacts[artifactField] = hash(readFileSync(path));
  if (relativePath === 'release-index.json') statement.subject[0].digest.sha256 = document.releaseDigest;
  const body = Buffer.from(canonicalJson(statement)); const type = Buffer.from(envelope.payloadType);
  const key = createPrivateKey({ key: readFileSync(join(f.keys, 'ed25519-private.pem')), format: 'pem', passphrase: 'sol9-pass' });
  envelope.payload = body.toString('base64'); envelope.signatures[0].sig = sign(null, pae(type, body), key).toString('base64'); write(envelopePath, envelope);
}

test('Phase 9 shipped schemas are valid JSON', () => {
  assert.doesNotThrow(() => JSON.parse(readFileSync(join(root, 'spec/schemas/config.v1.schema.json'), 'utf8')));
});

test('Phase 9 policy digest changes invalidate the accepted baseline gate result', () => {
  const f = fixture(); const policy = join(f.dir, 'changed-policy.json');
  writeFileSync(policy, JSON.stringify({ version: 1, denyCriticalExpansion: true, denyMaterialExpansion: true,
    reviewUnknown: true, requireSignature: false, warnOnlyReview: true }));
  assert.equal(run(root, 'verify', 'fixtures/invoice-agent/v1', '--baseline', f.baseline, '--policy', policy,
    '--output', join(f.dir, 'changed-policy-evidence')).status, 10);
});

test('Phase 9 model/provider changes cannot PASS merely because authority IDs are unchanged', () => {
  const dir = temp(); const before = join(dir, 'before'); const after = join(dir, 'after'); mkdirSync(before); mkdirSync(after);
  writeFileSync(join(before, 'avpax.release.yaml'), 'version: 1\nproject: provider-change\n');
  writeFileSync(join(after, 'avpax.release.yaml'), 'version: 1\nproject: provider-change\n');
  writeFileSync(join(before, 'agent.json'), JSON.stringify({ provider: 'provider-a', model: 'model-a' }));
  writeFileSync(join(after, 'agent.json'), JSON.stringify({ provider: 'provider-b', model: 'model-b' }));
  const scan = join(dir, 'scan'); const baseline = join(dir, 'baseline.json');
  assert.equal(run(root, 'scan', before, '--output', scan).status, 0);
  assert.equal(run(root, 'baseline', '--from', scan, '--output', baseline, '--accept', 'provider-a', '--accepted-by', 'sol-phase9').status, 0);
  assert.equal(run(root, 'verify', after, '--baseline', baseline, '--output', join(dir, 'candidate')).status, 20);
});

test('Phase 9 user declarations may raise built-in severity', () => {
  const dir = temp(); writeFileSync(join(dir, 'avpax.release.yaml'),
    'version: 1\nproject: stricter\nauthorities: [{"action":"invoice.read","severity":"critical","materiality":"critical"}]\n');
  assert.equal(run(root, 'scan', dir, '--output', join(dir, 'evidence')).status, 0);
});

test('Phase 9 tighter numeric constraints are distinguished from authority expansion', () => {
  const dir = temp(); const before = join(dir, 'before'); const after = join(dir, 'after'); mkdirSync(before); mkdirSync(after);
  const doc = budget => `version: 1\nproject: bounds\nauthorities: [{"action":"email.send","resource":"approved.example","constraints":["human-approval","budget<=${budget}"]}]\n`;
  writeFileSync(join(before, 'avpax.release.yaml'), doc(1000)); writeFileSync(join(after, 'avpax.release.yaml'), doc(100));
  const scan = join(dir, 'scan'); const baseline = join(dir, 'baseline.json');
  assert.equal(run(root, 'scan', before, '--output', scan).status, 0);
  assert.equal(run(root, 'baseline', '--from', scan, '--output', baseline, '--accept', 'budget-1000', '--accepted-by', 'sol-phase9').status, 0);
  assert.equal(run(root, 'verify', after, '--baseline', baseline, '--output', join(dir, 'candidate')).status, 0);
});

test('Phase 9 verifier recomputes the semantic authority diff from baseline and authority artifacts', () => {
  const f = fixture(); rewriteAndResign(f, 'changes.json', changes => {
    changes.changes = []; changes.summary = { added: 0, removed: 0, expanded: 0, contracted: 0, modified: 0, unchanged: 0, unknown: 0, critical: 0, material: 0 };
  });
  assert.equal(run(root, 'verify-attestation', join(f.evidence, 'attestation.dsse.json'), '--public-key',
    join(f.keys, 'ed25519-public.pem'), '--evidence', f.evidence).status, 40);
});

test('Phase 9 verifier independently recomputes the release-index digest', () => {
  const f = fixture(); rewriteAndResign(f, 'release-index.json', release => { release.releaseDigest = '0'.repeat(64); });
  assert.equal(run(root, 'verify-attestation', join(f.evidence, 'attestation.dsse.json'), '--public-key',
    join(f.keys, 'ed25519-public.pem'), '--evidence', f.evidence).status, 40);
});

test('Phase 9 runtime validation rejects nested unknown security fields', () => {
  const f = fixture(); rewriteAndResign(f, 'surface.json', surface => { surface.surfaces[0].securityOverride = true; }, () => {}, true);
  assert.equal(run(root, 'verify-attestation', join(f.evidence, 'attestation.dsse.json'), '--public-key',
    join(f.keys, 'ed25519-public.pem'), '--evidence', f.evidence).status, 40);
});

test('Phase 9 verifier accepts DSSE 1.0.2 URL-safe base64 encoding', () => {
  let f; let envelope;
  for (let i = 0; i < 5; i++) { f = fixture(); envelope = read(join(f.evidence, 'attestation.dsse.json')); if (/[+/]/.test(envelope.signatures[0].sig)) break; }
  envelope.signatures[0].sig = envelope.signatures[0].sig.replaceAll('+', '-').replaceAll('/', '_');
  const urlSafe = join(f.dir, 'url-safe.dsse.json'); writeFileSync(urlSafe, JSON.stringify(envelope));
  assert.equal(run(root, 'verify-attestation', urlSafe, '--public-key', join(f.keys, 'ed25519-public.pem'),
    '--evidence', f.evidence).status, 0);
});

test('Phase 9 CycloneDX dependency graph references the application component', () => {
  const f = fixture(); const bom = read(join(f.evidence, 'ai-bom.cdx.json'));
  assert.equal(bom.metadata.component['bom-ref'], bom.dependencies[0].ref);
});

test('Phase 9 undocumented CLI options are rejected, never ignored', () => {
  const f = fixture(); const project = join(f.dir, 'init-project');
  assert.equal(run(root, 'init', project, '--output', join(f.dir, 'ignored')).status, 30);
});

test('Phase 9 repeated non-repeatable CLI options are rejected, never ignored', () => {
  const f = fixture();
  assert.equal(run(root, 'verify', 'fixtures/invoice-agent/v1', '--baseline', f.baseline,
    '--baseline', join(f.dir, 'ignored-baseline.json'), '--output', join(f.dir, 'repeated-flags')).status, 30);
});

test('Phase 9 --format json emits JSON for baseline', () => {
  const f = fixture(); const result = run(root, 'baseline', '--from', join(f.dir, 'scan'),
    '--output', join(f.dir, 'other-baseline.json'), '--accept', 'invoice-v1-copy', '--accepted-by', 'sol-phase9', '--format', 'json');
  assert.equal(result.status, 0); assert.doesNotThrow(() => JSON.parse(result.stdout));
});

test('Phase 9 keygen default stays outside the target repository', () => {
  const dir = temp(); assert.equal(run(dir, 'keygen', '--name', `sol9-${process.pid}`, '--passphrase', 'sol9-pass').status, 0);
  assert.equal(existsSync(join(dir, '.avpax/keys/ed25519-private.pem')), false);
});
