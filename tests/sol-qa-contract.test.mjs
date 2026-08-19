import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, copyFileSync, cpSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { rewriteFixtureArgs } from './fixture-sandbox.mjs';
import { canonicalJson } from '../dist/packages/release-core/src/index.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const cli = join(root, 'dist/src/bin.js');
const localProcessEnv = { ...process.env };
delete localProcessEnv.CI;
delete localProcessEnv.GITHUB_ACTIONS;
const run = (cwd, ...args) => spawnSync(process.execPath, [cli, ...rewriteFixtureArgs(args)], { cwd, encoding: 'utf8', env: localProcessEnv });
const temp = () => mkdtempSync(join(tmpdir(), 'avpax-sol-qa-'));

function signedFixture() {
  const dir = temp();
  const scan = join(dir, 'scan'); const baseline = join(dir, 'baseline.json');
  const keys = join(dir, 'keys'); const evidence = join(dir, 'evidence');
  assert.equal(run(root, 'scan', 'fixtures/invoice-agent/v1', '--output', scan).status, 0);
  assert.equal(run(root, 'baseline', '--from', scan, '--output', baseline, '--accept', 'invoice-v1', '--accepted-by', 'sol-qa').status, 0);
  assert.equal(run(root, 'keygen', '--output', keys, '--passphrase', 'qa-pass').status, 0);
  assert.equal(run(root, 'verify', 'fixtures/invoice-agent/v1', '--baseline', baseline, '--output', evidence, '--signing-key', join(keys, 'ed25519-private.pem'), '--passphrase', 'qa-pass').status, 0);
  return { dir, evidence, baseline, keys, envelope: join(evidence, 'attestation.dsse.json'), publicKey: join(keys, 'ed25519-public.pem') };
}

function mutateEnvelope(source, mutate) {
  const target = join(temp(), 'attestation.dsse.json');
  const value = JSON.parse(readFileSync(source, 'utf8')); mutate(value);
  writeFileSync(target, JSON.stringify(value)); return target;
}

test('keygen creates owner-only private key and refuses overwrite', () => {
  const dir = temp(); const keys = join(dir, 'keys');
  assert.equal(run(root, 'keygen', '--output', keys, '--passphrase', 'first').status, 0);
  assert.equal(lstatSync(join(keys, 'ed25519-private.pem')).mode & 0o777, 0o600);
  assert.notEqual(run(root, 'keygen', '--output', keys, '--passphrase', 'second').status, 0);
});

test('strictly rejects non-base64 payload text even when decoded bytes are unchanged', () => {
  const f = signedFixture(); const altered = mutateEnvelope(f.envelope, x => { x.payload += '!'; });
  assert.equal(run(root, 'verify-attestation', altered, '--public-key', f.publicKey).status, 40);
});

test('strictly rejects non-base64 signature text even when decoded bytes are unchanged', () => {
  const f = signedFixture(); const altered = mutateEnvelope(f.envelope, x => { x.signatures[0].sig += '!'; });
  assert.equal(run(root, 'verify-attestation', altered, '--public-key', f.publicKey).status, 40);
});

test('rejects a signed envelope when required evidence artifacts are absent', () => {
  const f = signedFixture(); const alone = join(temp(), 'attestation.dsse.json'); copyFileSync(f.envelope, alone);
  assert.equal(run(root, 'verify-attestation', alone, '--public-key', f.publicKey).status, 40);
});

test('rejects duplicate JSON keys before signature processing', () => {
  const f = signedFixture(); const env = JSON.parse(readFileSync(f.envelope, 'utf8'));
  const duplicate = join(f.evidence, 'duplicate.dsse.json');
  writeFileSync(duplicate, `{"payload":"AAAA","payloadType":${JSON.stringify(env.payloadType)},"payload":${JSON.stringify(env.payload)},"signatures":${JSON.stringify(env.signatures)}}`);
  assert.equal(run(root, 'verify-attestation', duplicate, '--public-key', f.publicKey).status, 40);
});

test('keyid remains a hint: trusted key verifies a valid signature despite a nonmatching keyid', () => {
  const f = signedFixture(); const altered = mutateEnvelope(f.envelope, x => { x.signatures[0].keyid = 'nonmatching-hint'; });
  assert.equal(run(root, 'verify-attestation', altered, '--public-key', f.publicKey, '--evidence', f.evidence).status, 0);
});

test('invalid or incomplete policy fails input validation rather than allowing PASS', () => {
  const dir = temp(); const policy = join(dir, 'policy.json'); writeFileSync(policy, '{}');
  const f = signedFixture();
  assert.equal(run(root, 'verify', 'fixtures/invoice-agent/v2', '--baseline', f.baseline, '--policy', policy, '--output', join(dir, 'out')).status, 30);
});

test('incompatible baseline cannot produce PASS', () => {
  const dir = temp(); const scan = join(dir, 'scan'); const malformed = join(dir, 'baseline.json');
  assert.equal(run(root, 'scan', 'fixtures/invoice-agent/v1', '--output', scan).status, 0);
  const authority = JSON.parse(readFileSync(join(scan, 'authority.json'), 'utf8'));
  writeFileSync(malformed, JSON.stringify({ authorities: authority.authorities }));
  assert.notEqual(run(root, 'verify', 'fixtures/invoice-agent/v1', '--baseline', malformed, '--output', join(dir, 'out')).status, 0);
});

test('unsupported security-relevant configuration cannot produce PASS', () => {
  const dir = temp(); const base = join(dir, 'base'); const candidate = join(dir, 'candidate');
  mkdirSync(base); mkdirSync(candidate);
  writeFileSync(join(base, 'avpax.release.yaml'), 'version: 1\nproject: unsupported\n');
  cpSync(base, candidate, { recursive: true });
  writeFileSync(join(candidate, 'agent.toml'), 'tools = ["email.send"]\n');
  const scan = join(dir, 'scan'); const baseline = join(dir, 'baseline.json');
  assert.equal(run(root, 'scan', base, '--output', scan).status, 0);
  assert.equal(run(root, 'baseline', '--from', scan, '--output', baseline, '--accept', 'unsupported-base', '--accepted-by', 'sol-qa').status, 0);
  assert.notEqual(run(root, 'verify', candidate, '--baseline', baseline, '--output', join(dir, 'out')).status, 0);
});

test('escaping symlink prevents a PASS decision', () => {
  const dir = temp(); const project = join(dir, 'project'); mkdirSync(project);
  writeFileSync(join(project, 'avpax.release.yaml'), 'version: 1\nproject: symlink\n');
  symlinkSync('/etc/hosts', join(project, 'outside-link'));
  const scan = join(dir, 'scan'); const baseline = join(dir, 'baseline.json');
  assert.equal(run(root, 'scan', project, '--output', scan).status, 0);
  assert.equal(run(root, 'baseline', '--from', scan, '--output', baseline, '--accept', 'symlink-project', '--accepted-by', 'sol-qa').status, 0);
  assert.notEqual(run(root, 'verify', project, '--baseline', baseline, '--output', join(dir, 'out')).status, 0);
});

test('canonical JSON rejects non-finite numbers and undefined', () => {
  assert.throws(() => canonicalJson(Number.NaN));
  assert.throws(() => canonicalJson({ value: undefined }));
});

test('repeated init is a no-op and never overwrites the existing configuration', () => {
  const dir = temp();
  assert.equal(run(root, 'init', dir).status, 0);
  const config = readFileSync(join(dir, 'avpax.release.yaml'));
  const repeated = run(root, 'init', dir, '--format', 'json');
  assert.equal(repeated.status, 0, repeated.stderr);
  assert.ok(JSON.parse(repeated.stdout).reasonCodes.includes('init.already-initialized'));
  assert.equal(readFileSync(join(dir, 'avpax.release.yaml')).equals(config), true);
});

test('filesystem scan failure uses stable exit code 50', () => {
  assert.equal(run(root, 'scan', join(temp(), 'missing')).status, 50);
});

test('manifest and signed evidence file tampering fails with exit 40', () => {
  const f = signedFixture();
  writeFileSync(join(f.evidence, 'decision.json'), '{}');
  assert.equal(run(root, 'verify-attestation', f.envelope, '--public-key', f.publicKey).status, 40);
});

test('changed payload, changed signature, and wrong trusted key fail with exit 40', () => {
  const f = signedFixture();
  const payload = mutateEnvelope(f.envelope, x => { x.payload = `${x.payload.slice(0, -4)}AAAA`; });
  const signature = mutateEnvelope(f.envelope, x => { x.signatures[0].sig = `${x.signatures[0].sig.slice(0, -4)}AAAA`; });
  const other = join(temp(), 'keys'); assert.equal(run(root, 'keygen', '--output', other, '--passphrase', 'other').status, 0);
  assert.equal(run(root, 'verify-attestation', payload, '--public-key', f.publicKey).status, 40);
  assert.equal(run(root, 'verify-attestation', signature, '--public-key', f.publicKey).status, 40);
  assert.equal(run(root, 'verify-attestation', f.envelope, '--public-key', join(other, 'ed25519-public.pem')).status, 40);
});
