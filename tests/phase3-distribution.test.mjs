import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseActionOutputs, validateActionBindings, validateMachineResult } from '../scripts/rehearse-onboarding-lib.mjs';
import { assertClaimsBounded } from '../scripts/validate-docs-lib.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

test('Phase 3 package metadata has no runtime dependency and docs validate', () => {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
  assert.equal(pkg.name, '@oakinwusi/avpax');
  assert.equal(lock.name, '@oakinwusi/avpax');
  assert.equal(lock.packages[''].name, '@oakinwusi/avpax');
  assert.deepEqual(pkg.bin, { avpax: 'dist/src/bin.js' });
  assert.equal(pkg.dependencies, undefined);
  assert.equal(lock.packages[''].dependencies, undefined);
  assert.ok(readFileSync(join(root, 'examples/consumer/minimal-agent/package.json')));
  assert.ok(readFileSync(join(root, 'examples/consumer/minimal-agent/avpax.release.yaml')));
  assert.equal(spawnSync(process.execPath, [join(root, 'scripts/validate-docs.mjs')], { cwd: root, encoding: 'utf8' }).status, 0);
});

test('Phase 3 exact tarball rehearses offline external onboarding', () => {
  const packDir = mkdtempSync(join(tmpdir(), 'avpax-phase3-pack-'));
  const cacheDir = mkdtempSync(join(tmpdir(), 'avpax-phase3-cache-'));
  try {
    const report = JSON.parse(execFileSync('npm', ['pack', '--ignore-scripts', '--pack-destination', packDir, '--json'], { cwd: root, encoding: 'utf8', env: { ...process.env, npm_config_cache: cacheDir } }))[0];
    assert.equal(report.name, '@oakinwusi/avpax');
    assert.equal(report.filename, 'oakinwusi-avpax-0.1.0.tgz');
    assert.ok(report.files.some(({ path }) => path === 'docs/GETTING_STARTED.md'));
    assert.ok(report.files.some(({ path }) => path === 'templates/integrations/github-actions-avpax.yml'));
    assert.equal(report.files.some(({ path }) => /^docs\/PHASE.*\.md$/i.test(path)), false);
    assert.equal(report.files.some(({ path }) => /^(?:scripts|tests|examples|artifacts|launch)\//i.test(path)), false);
    const rehearsal = spawnSync(process.execPath, [join(root, 'scripts/rehearse-onboarding.mjs'), join(packDir, report.filename)], { cwd: root, encoding: 'utf8', env: { ...process.env, npm_config_registry: 'http://127.0.0.1:9', npm_config_offline: 'true' } });
    assert.equal(rehearsal.status, 0, rehearsal.stderr || rehearsal.stdout);
    const result = JSON.parse(rehearsal.stdout);
    assert.deepEqual({ init: result.init, verify: result.verify, verifyDot: result.verifyDot, action: result.action, evidenceRunsDistinct: result.evidenceRunsDistinct }, { init: 'SUCCESS', verify: 'PASS', verifyDot: 'PASS', action: 'PASS', evidenceRunsDistinct: true });
  } finally {
    rmSync(packDir, { recursive: true, force: true });
    rmSync(cacheDir, { recursive: true, force: true });
  }
});

test('Phase 3 validators reject malformed results, forged Action digests, and unsafe claims', () => {
  assert.throws(() => validateMachineResult({ schemaVersion: 1, command: 'verify' }, { command: 'verify', project: tmpdir(), productionValidate: () => {} }), /exit code/);
  assert.throws(() => parseActionOutputs('verdict=PASS\nrelease-digest=not-a-digest\nevidence-digest=\nattestation-path=\n'), /digest/);
  const evidence = mkdtempSync(join(tmpdir(), 'avpax-phase3-evidence-'));
  try {
    writeFileSync(join(evidence, 'release-index.json'), JSON.stringify({ releaseDigest: 'a'.repeat(64) }));
    writeFileSync(join(evidence, 'evidence-manifest.json'), JSON.stringify({ manifestDigest: 'b'.repeat(64) }));
    writeFileSync(join(evidence, 'decision.json'), JSON.stringify({ verdict: 'PASS' }));
    assert.throws(() => validateActionBindings(`verdict=PASS\nrelease-digest=${'c'.repeat(64)}\nevidence-digest=${'b'.repeat(64)}\nattestation-path=\n`, evidence, tmpdir()), /release digest/);
  } finally {
    rmSync(evidence, { recursive: true, force: true });
  }
  assert.doesNotThrow(() => assertClaimsBounded('AVPax does not guarantee safety, completeness, or certification.'));
  assert.throws(() => assertClaimsBounded('AVPax guarantees that every scanned release is secure and complete.'), /unsupported categorical claim/);
  assert.throws(() => assertClaimsBounded('AVPAX   GUARANTEES   secure and complete releases.'), /unsupported categorical claim/);
  assert.throws(() => assertClaimsBounded('AVPax guarantees secure releases, but it does not claim certification.'), /unsupported categorical claim/);
  assert.throws(() => assertClaimsBounded('AVPax is an official IDE plugin and partnership.'), /unsupported categorical claim/);
});

test('Phase 3 claims are clause-scoped and every artifact path is bound to real files', () => {
  const safeLimitations = [
    'AVPax does not guarantee safety, completeness, or certification.',
    'AVPax has no official IDE or agent partnership.',
    'AVPax does not provide comprehensive discovery.',
    'AVPax is not a certification system.',
  ];
  for (const text of safeLimitations) assert.doesNotThrow(() => assertClaimsBounded(text));
  const unsafeClaims = [
    'AVPax does not collect telemetry, but guarantees secure and complete releases.',
    'AVPax does not collect telemetry, and guarantees comprehensive security.',
    'AVPax does not collect telemetry, and guaranteed secure releases.',
    'AVPax does not collect telemetry, and guaranteeing safe releases.',
    'AVPax is not hosted and is an official IDE plugin.',
    'AVPax is not slow, and guarantees safety.',
    'AVPax is not a certification system, but is certified.',
    'AVPax is not a certification system, but is certifying releases.',
    'AVPax is not a certification system, and has official plugins.',
    'AVPAX   DOES NOT   COLLECT TELEMETRY, BUT   GUARANTEES   SECURE AND COMPLETE RELEASES.',
  ];
  for (const text of unsafeClaims) assert.throws(() => assertClaimsBounded(text), /unsupported categorical claim/);

  const project = mkdtempSync(join(tmpdir(), 'avpax-phase3-path-project-'));
  const outside = mkdtempSync(join(tmpdir(), 'avpax-phase3-path-outside-'));
  const evidence = join(outside, 'release-evidence');
  mkdirSync(evidence);
  writeFileSync(join(evidence, 'release-index.json'), JSON.stringify({ releaseDigest: 'a'.repeat(64) }));
  writeFileSync(join(evidence, 'evidence-manifest.json'), JSON.stringify({ manifestDigest: 'b'.repeat(64) }));
  writeFileSync(join(evidence, 'decision.json'), JSON.stringify({ verdict: 'PASS' }));
  const result = { schemaVersion: 1, command: 'verify', outcome: 'PASS', exitCode: 0, releaseDigest: 'a'.repeat(64), evidence: { path: 'escaped', manifestDigest: 'b'.repeat(64), attestationPath: null } };
  try {
    symlinkSync(evidence, join(project, 'escaped'), 'dir');
    assert.throws(() => validateMachineResult(result, { command: 'verify', project, productionValidate: () => {} }), /symlink|outside/);
    assert.throws(() => validateMachineResult({ ...result, evidence: { ...result.evidence, path: '../outside' } }, { command: 'verify', project, productionValidate: () => {} }), /traversal|escapes/);

    const actionText = `verdict=PASS\nrelease-digest=${'a'.repeat(64)}\nevidence-digest=${'b'.repeat(64)}\nattestation-path=missing-attestation.json\n`;
    assert.throws(() => validateActionBindings(actionText, evidence, tmpdir()), /missing|regular file/);
    const linked = join(evidence, 'linked-attestation.json');
    writeFileSync(join(outside, 'forged-attestation.json'), 'forged');
    symlinkSync(join(outside, 'forged-attestation.json'), linked);
    assert.throws(() => validateActionBindings(`verdict=PASS\nrelease-digest=${'a'.repeat(64)}\nevidence-digest=${'b'.repeat(64)}\nattestation-path=${linked}\n`, evidence, tmpdir()), /symlink|bound/);
  } finally {
    rmSync(project, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});
