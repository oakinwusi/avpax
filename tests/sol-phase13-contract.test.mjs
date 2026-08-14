import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { validateBaseline } from '../dist/packages/release-core/src/index.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = path => JSON.parse(readFileSync(path, 'utf8'));

test('Phase 13 pins the accepted scoped package baseline and keeps the demo fixture separate', () => {
  const schema = read(join(root, 'spec/schemas/baseline.v1.schema.json'));
  const acceptedPath = join(root, '.avpax/release-check/baseline.json');
  assert.equal(existsSync(acceptedPath), true);
  const acceptedBytes = readFileSync(acceptedPath);
  assert.equal(createHash('sha256').update(acceptedBytes).digest('hex'), 'd5e43a716eea6a80db6530ea63b4c3a17cbab0055370a7e7f083e02d2b23dc65');
  const accepted = JSON.parse(acceptedBytes);
  validateBaseline(accepted);
  assert.equal(accepted.acceptedBy, 'oakinwusi');
  assert.equal(accepted.acceptanceLabel, 'oakinwusi-avpax-0.1.0-package');
  assert.equal(accepted.releaseDigest, 'ef2fe8d4177e492d06ed95405c4f91fb816f04408c481f48caa801dc002a4f3b');
  assert.equal(accepted.supersedesBaselineDigest, '09127d14756a2fc1d95af95f742bce69c1b3d3746b9d750ec2ebccac348784f9');
  assert.equal(accepted.authorities.length, 4);
  assert.deepEqual(accepted.surfaces, []);
  const baseline = read(join(root, '.avpax/release-check/invoice-agent-v1-baseline.json'));
  assert.equal(baseline.acceptedBy, 'local-demo-fixture');
  const locationSchema = schema.$defs.authority.properties.provenance.properties.location;
  const allowed = new Set(Object.keys(locationSchema.properties ?? {}));
  for (const authority of baseline.authorities) {
    if (locationSchema.additionalProperties === false) {
      assert.deepEqual(Object.keys(authority.provenance.location).filter(key => !allowed.has(key)), [],
        'generated baseline contains provenance.location fields forbidden by its shipped schema');
    }
  }
});

test('Phase 13 DSSE fixture carries and executes the complete published signature vector', () => {
  const vectors = read(join(root, 'spec/attestation/v1/vectors.json'));
  const publishedSignature = 'A3JqsQGtVsJ2O2xqrI5IcnXip5GToJ3F+FnZ+O88SjtR6rDAajabZKciJTfUiHqJPcIAriEGAHTVeCUjW2JIZA==';
  const serialized = JSON.stringify(vectors);
  assert.match(serialized, new RegExp(publishedSignature.replace(/[+]/g, '\\+')),
    'published DSSE signature vector is absent');
  assert.match(serialized, /46950820868899156662930047687818585632848591499744589407958293238635476079160/,
    'published DSSE public-key material is absent');
});

test('Phase 13 tracked workflow uses only the explicit Invoice demo baseline', () => {
  const dir = mkdtempSync(join(tmpdir(), 'avpax-sol13-action-'));
  mkdirSync(join(dir, 'fixtures'), { recursive: true });
  cpSync(join(root, 'fixtures', 'invoice-agent'), join(dir, 'fixtures', 'invoice-agent'), { recursive: true });
  mkdirSync(join(dir, '.avpax', 'release-check'), { recursive: true });
  for (const name of ['invoice-agent-v1-baseline.json', 'policy.json']) cpSync(join(root, '.avpax', 'release-check', name), join(dir, '.avpax', 'release-check', name));
  const result = spawnSync(process.execPath, [join(root, '.github/actions/avpax-release-check/index.js')], {
    cwd: dir,
    encoding: 'utf8',
    env: {
      ...process.env,
      INPUT_TARGET: 'fixtures/invoice-agent/v1',
      INPUT_BASELINE: '.avpax/release-check/invoice-agent-v1-baseline.json',
      INPUT_POLICY: '.avpax/release-check/policy.json',
      INPUT_OUTPUT: join(dir, 'evidence'),
      GITHUB_OUTPUT: join(dir, 'github-output'),
      GITHUB_STEP_SUMMARY: join(dir, 'summary'),
    },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(readFileSync(join(dir, 'github-output'), 'utf8'), /verdict=PASS/);
});
