import test from 'node:test';
import assert from 'node:assert/strict';
import { createPrivateKey, sign } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('..', import.meta.url));
const cli = join(root, 'dist/src/bin.js');
const run = (cwd, ...args) => spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' });
const temp = () => mkdtempSync(join(tmpdir(), 'avpax-sol5-'));
const pae = (type, body) => Buffer.concat([
  Buffer.from('DSSEv1 '), Buffer.from(String(type.length)), Buffer.from(' '), type,
  Buffer.from(' '), Buffer.from(String(body.length)), Buffer.from(' '), body,
]);

function signedFixture() {
  const dir = temp(); const scan = join(dir, 'scan'); const baseline = join(dir, 'baseline.json');
  const keys = join(dir, 'keys'); const evidence = join(dir, 'evidence');
  assert.equal(run(root, 'scan', 'fixtures/invoice-agent/v1', '--output', scan).status, 0);
  assert.equal(run(root, 'baseline', '--from', scan, '--output', baseline, '--accept', 'v1', '--accepted-by', 'sol-phase5').status, 0);
  assert.equal(run(root, 'keygen', '--output', keys, '--passphrase', 'qa-pass').status, 0);
  assert.equal(run(root, 'verify', 'fixtures/invoice-agent/v1', '--baseline', baseline, '--output', evidence, '--sign-key', join(keys, 'ed25519-private.pem'), '--passphrase', 'qa-pass').status, 0);
  return { dir, evidence, keys, envelope: join(evidence, 'attestation.dsse.json') };
}

test('verifier rejects a valid signature whose predicate decision digest is false', () => {
  const f = signedFixture(); const env = JSON.parse(readFileSync(f.envelope, 'utf8'));
  const statement = JSON.parse(Buffer.from(env.payload, 'base64').toString('utf8'));
  statement.predicate.decision.sha256 = '0'.repeat(64);
  const body = Buffer.from(JSON.stringify(statement)); const type = Buffer.from(env.payloadType);
  const key = createPrivateKey({ key: readFileSync(join(f.keys, 'ed25519-private.pem')), format: 'pem', passphrase: 'qa-pass' });
  env.payload = body.toString('base64'); env.signatures[0].sig = sign(null, pae(type, body), key).toString('base64');
  const altered = join(f.dir, 'false-predicate.dsse.json'); writeFileSync(altered, JSON.stringify(env));
  assert.equal(run(root, 'verify-attestation', altered, '--public-key', join(f.keys, 'ed25519-public.pem'), '--evidence', f.evidence).status, 40);
});

test('output through an existing parent symlink is rejected and cannot escape', () => {
  const dir = temp(); const outside = join(dir, 'outside'); const link = join(dir, 'link'); mkdirSync(outside); symlinkSync(outside, link);
  const result = run(root, 'scan', 'fixtures/invoice-agent/v1', '--output', join(link, 'evidence'));
  assert.notEqual(result.status, 0); assert.equal(existsSync(join(outside, 'evidence')), false);
});

test('removing a human-approval constraint is a blocking expansion', () => {
  const dir = temp(); const before = join(dir, 'before'); const after = join(dir, 'after'); mkdirSync(before); mkdirSync(after);
  writeFileSync(join(before, 'avpax.release.yaml'), 'version: 1\nproject: constrained\nauthorities:\n  - {"action":"email.send","resource":"approved.example","constraints":["human-approval"]}\n');
  writeFileSync(join(after, 'avpax.release.yaml'), 'version: 1\nproject: constrained\nauthorities:\n  - {"action":"email.send","resource":"approved.example","constraints":[]}\n');
  const scan = join(dir, 'scan'); const baseline = join(dir, 'baseline.json');
  assert.equal(run(root, 'scan', before, '--output', scan).status, 0);
  assert.equal(run(root, 'baseline', '--from', scan, '--output', baseline, '--accept', 'constrained', '--accepted-by', 'sol-phase5').status, 0);
  assert.equal(run(root, 'verify', after, '--baseline', baseline, '--output', join(dir, 'candidate')).status, 20);
});

test('all frozen core schemas are present', () => {
  const expected = ['release-index', 'surface', 'authority', 'changes', 'checks', 'decision', 'coverage', 'evidence', 'evidence-manifest', 'baseline', 'policy'];
  const missing = expected.filter(name => !existsSync(join(root, 'spec', 'schemas', `${name}.v1.schema.json`)));
  assert.deepEqual(missing, []);
});

test('Action declares every output and its workflow has a usable baseline', () => {
  const action = readFileSync(join(root, '.github/actions/avpax-release-gate/action.yml'), 'utf8');
  assert.match(action, /^  attestation-path:/m);
  assert.equal(existsSync(join(root, '.avpax/release-assurance/baseline.json')), true, 'workflow baseline is absent');
});
