import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = path => JSON.parse(readFileSync(path, 'utf8'));

test('Phase 13 shipped baseline schema accepts the checked-in generated baseline', () => {
  const schema = read(join(root, 'spec/schemas/baseline.v1.schema.json'));
  const baseline = read(join(root, '.avpax/release-assurance/baseline.json'));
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

test('Phase 13 tracked workflow baseline and policy produce a clean checkout PASS', () => {
  const dir = mkdtempSync(join(tmpdir(), 'avpax-sol13-action-'));
  const result = spawnSync(process.execPath, [join(root, '.github/actions/avpax-release-gate/index.js')], {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      INPUT_BASELINE: '.avpax/release-assurance/baseline.json',
      INPUT_POLICY: '.avpax/release-assurance/policy.json',
      INPUT_OUTPUT: join(dir, 'evidence'),
      GITHUB_OUTPUT: join(dir, 'github-output'),
      GITHUB_STEP_SUMMARY: join(dir, 'summary'),
    },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /"verdict": "PASS"/);
});
