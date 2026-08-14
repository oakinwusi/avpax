import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateBaseline } from '../dist/packages/release-core/src/index.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const stale = new RegExp([['assur', 'ance'].join(''), ['release-', 'assur', 'ance'].join(''), ['avpax-', 'release-', 'assur', 'ance'].join('')].join('|'), 'i');

test('pre-release terminology contract has no stale first-party identifiers', () => {
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === 'dist') continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else files.push(path);
    }
  };
  walk(root);
  const hits = files.filter((path) => {
    const rel = relative(root, path).replaceAll('\\', '/');
    if (rel === 'QA_REPORT.md' || rel.startsWith('spec/vendor/')) return false;
    return stale.test(readFileSync(path, 'utf8')) || stale.test(rel);
  });
  assert.deepEqual(hits, [], `stale first-party terminology: ${hits.join(', ')}`);
});

test('renamed state, Action, and predicate contracts are present', () => {
  assert.equal(existsSync(join(root, '.avpax/release-check/policy.json')), true);
  assert.equal(existsSync(join(root, '.avpax/release-check/invoice-agent-v1-baseline.json')), true);
  const baselinePath = join(root, '.avpax/release-check/baseline.json');
  assert.equal(existsSync(baselinePath), true);
  const baselineBytes = readFileSync(baselinePath);
  assert.equal(createHash('sha256').update(baselineBytes).digest('hex'), 'd5e43a716eea6a80db6530ea63b4c3a17cbab0055370a7e7f083e02d2b23dc65');
  const baseline = JSON.parse(baselineBytes);
  validateBaseline(baseline);
  assert.equal(baseline.acceptedBy, 'oakinwusi');
  assert.equal(baseline.acceptanceLabel, 'oakinwusi-avpax-0.1.0-package');
  assert.equal(baseline.releaseDigest, 'ef2fe8d4177e492d06ed95405c4f91fb816f04408c481f48caa801dc002a4f3b');
  assert.equal(baseline.supersedesBaselineDigest, '09127d14756a2fc1d95af95f742bce69c1b3d3746b9d750ec2ebccac348784f9');
  assert.equal(baseline.authorities.length, 4);
  assert.deepEqual(baseline.surfaces, []);
  assert.equal(existsSync(join(root, '.github/actions/avpax-release-check/action.yml')), true);
  assert.equal(existsSync(join(root, '.github/actions/avpax-release-check/bundle/cli.js')), true);
  assert.equal(existsSync(join(root, '.github/actions', ['avpax', 'release', 'gate'].join('-'))), false);
  const statement = JSON.parse(readFileSync(join(root, 'spec/schemas/statement.v1.schema.json'), 'utf8'));
  assert.equal(statement.properties.predicateType.const, 'https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/attestation/v1/predicate.schema.json');
  const attestation = JSON.parse(readFileSync(join(root, 'spec/attestation/v1/predicate.schema.json'), 'utf8'));
  assert.equal(attestation.$id, 'https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/attestation/v1/predicate.schema.json');
});
