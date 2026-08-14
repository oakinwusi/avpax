import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { generateKeyPair, loadJson, scanProject, signEvidence, validateBaseline, validateConfig, verifyAttestationFile, verifyEvidenceManifest } from '../dist/packages/release-core/src/index.js';
import { assertExactCanonicalSubject } from '../scripts/release-candidate-lib.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

function candidateEnv(dir, extra = {}) {
  const runtimeTemp = join(dir, 'runtime-tmp');
  mkdirSync(runtimeTemp, { recursive: true });
  return { ...process.env, TMPDIR: runtimeTemp, TMP: runtimeTemp, TEMP: runtimeTemp, ...extra, npm_config_cache: join(dir, 'npm-cache'), npm_config_registry: 'http://127.0.0.1:9', npm_config_offline: 'true' };
}

function runCandidate(dir, extra = {}) {
  return spawnSync(process.execPath, [join(root, 'scripts/generate-release-candidate.mjs'), join(dir, 'candidate')], { cwd: root, encoding: 'utf8', env: candidateEnv(dir, extra) });
}

function executableFiles(dir) {
  const out = [];
  const visit = (current) => {
    for (const name of readdirSync(current)) {
      const abs = join(current, name);
      const stat = lstatSync(abs);
      if (stat.isDirectory()) visit(abs);
      else if (stat.isFile() && /\.(?:js|mjs|cjs)$/.test(name)) out.push(relative(dir, abs).split('\\').join('/'));
    }
  };
  visit(dir);
  return out.sort();
}

function assertAcceptedPackageBaseline() {
  const baselinePath = join(root, '.avpax/release-check/baseline.json');
  assert.equal(existsSync(baselinePath), true, 'accepted package baseline is required after acceptance');
  const baselineFiles = readdirSync(join(root, '.avpax/release-check')).filter((name) => name === 'baseline.json');
  assert.deepEqual(baselineFiles, ['baseline.json']);
  const bytes = readFileSync(baselinePath);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), 'd5e43a716eea6a80db6530ea63b4c3a17cbab0055370a7e7f083e02d2b23dc65');
  const baseline = JSON.parse(bytes);
  validateBaseline(baseline);
  assert.equal(baseline.releaseDigest, 'ef2fe8d4177e492d06ed95405c4f91fb816f04408c481f48caa801dc002a4f3b');
  assert.equal(baseline.acceptedBy, 'oakinwusi');
  assert.equal(baseline.acceptanceLabel, 'oakinwusi-avpax-0.1.0-package');
  assert.equal(baseline.acceptedAt, 'deterministic');
  assert.equal(baseline.supersedesBaselineDigest, '09127d14756a2fc1d95af95f742bce69c1b3d3746b9d750ec2ebccac348784f9');
  assert.equal(baseline.authorities.length, 4);
  assert.deepEqual(baseline.surfaces, []);
  return baseline;
}

test('release candidate scans the exact packed subject and remains unaccepted', () => {
  const dir = mkdtempSync(join(tmpdir(), 'avpax-release-subject-test-'));
  try {
    const env = candidateEnv(dir);
    const result = spawnSync(process.execPath, [join(root, 'scripts/generate-release-candidate.mjs'), join(dir, 'candidate')], { cwd: root, encoding: 'utf8', env });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const review = JSON.parse(readFileSync(join(dir, 'candidate', 'review.json'), 'utf8'));
    assert.equal(review.kind, 'npm-package-review');
    assert.equal(review.packageName, '@oakinwusi/avpax');
    assert.equal(review.detectorVersion, 'node-runtime-contract-v1');
    assert.deepEqual(review.surfaces, []);
    assert.deepEqual(review.authorities.map((x) => x.action), ['file.read', 'file.write', 'crypto.key.generate', 'crypto.sign']);
    assert.equal(review.coverage.complete, true);
    const subjectRoot = join(dir, 'candidate', 'subject', 'package');
    const subjectMetadata = loadJson(join(dir, 'candidate', 'subject', 'release-subject.json'));
    assert.equal(subjectMetadata.members.length, review.fileCount);
    assert.equal(existsSync(join(subjectRoot, '.avpax')), false);
    assert.doesNotThrow(() => assertExactCanonicalSubject(subjectRoot, loadJson(join(dir, 'candidate', 'subject', 'release-subject.json'))));
    assertAcceptedPackageBaseline();
    assert.equal(JSON.stringify(review).includes('acceptedBy'), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('release contract accepts only the scoped npm identity while preserving the avpax binary', () => {
  const config = loadJson(join(root, 'release/avpax-package.release.json'));
  assert.equal(config.subject.packageName, '@oakinwusi/avpax');
  assert.doesNotThrow(() => validateConfig(config));
  assert.throws(() => validateConfig({ ...config, subject: { ...config.subject, packageName: 'avpax' } }), /invalid npm package subject configuration/);
  const manifest = loadJson(join(root, 'package.json'));
  assert.equal(manifest.name, '@oakinwusi/avpax');
  assert.deepEqual(manifest.bin, { avpax: 'dist/src/bin.js' });
});

test('release-subject schema accepts only the scoped npm tarball filename', () => {
  const schema = loadJson(join(root, 'spec/schemas/release-subject.v1.schema.json'));
  const tarballPattern = new RegExp(schema.properties.tarball.pattern);
  assert.equal(tarballPattern.test('oakinwusi-avpax-0.1.0.tgz'), true);
  assert.equal(tarballPattern.test('avpax-0.1.0.tgz'), false);
});

test('canonical release subject rejects extra, missing, and byte-changed files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'avpax-release-subject-integrity-test-'));
  try {
    const env = candidateEnv(dir);
    const prepared = spawnSync(process.execPath, [join(root, 'scripts/prepare-release-subject.mjs'), '--output', join(dir, 'subject')], { cwd: root, encoding: 'utf8', env });
    assert.equal(prepared.status, 0, prepared.stderr || prepared.stdout);
    const subject = join(dir, 'subject', 'package');
    const metadata = loadJson(join(dir, 'subject', 'release-subject.json'));
    assert.doesNotThrow(() => assertExactCanonicalSubject(subject, metadata));
    writeFileSync(join(subject, 'rogue-extra.txt'), 'extra\n');
    assert.throws(() => assertExactCanonicalSubject(subject, metadata), /membership/);
    rmSync(join(subject, 'rogue-extra.txt'));
    const removed = metadata.members.find((entry) => entry.endsWith('README.md'));
    const removedBytes = readFileSync(join(subject, removed));
    rmSync(join(subject, removed));
    assert.throws(() => assertExactCanonicalSubject(subject, metadata), /membership/);
    writeFileSync(join(subject, removed), removedBytes);
    writeFileSync(join(subject, removed), Buffer.concat([removedBytes, Buffer.from('changed\n')]));
    assert.throws(() => assertExactCanonicalSubject(subject, metadata), /digest or file count/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('candidate final commit point rejects every canonical subject mutation', () => {
  const mutations = ['extra', 'ordinary-extra', 'missing', 'byte', 'mode', 'symlink'];
  for (const mutation of mutations) {
    const dir = mkdtempSync(join(tmpdir(), `avpax-release-final-${mutation}-`));
    try {
      const env = candidateEnv(dir, { AVPAX_TEST_INJECT_CANONICAL_MUTATION: mutation });
      const result = spawnSync(process.execPath, [join(root, 'scripts/generate-release-candidate.mjs'), join(dir, 'candidate')], { cwd: root, encoding: 'utf8', env });
      assert.notEqual(result.status, 0, `${mutation} unexpectedly succeeded`);
      assert.equal(result.stdout.trim(), '', `${mutation} emitted success output`);
      assert.equal(existsSync(join(dir, 'candidate')), false, `${mutation} retained a failed candidate`);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
});

test('candidate publication is no-clobber and rejects pre-existing final paths', () => {
  for (const kind of ['file', 'directory', 'symlink']) {
    const dir = mkdtempSync(join(tmpdir(), `avpax-release-final-existing-${kind}-`));
    try {
      const candidate = join(dir, 'candidate');
      const sentinel = join(dir, 'sentinel.txt');
      writeFileSync(sentinel, 'unrelated\n');
      if (kind === 'file') writeFileSync(candidate, 'existing\n');
      else if (kind === 'directory') { mkdirSync(candidate); writeFileSync(join(candidate, 'keep.txt'), 'keep\n'); }
      else symlinkSync(sentinel, candidate);
      const before = readFileSync(sentinel, 'utf8');
      const result = runCandidate(dir);
      assert.notEqual(result.status, 0, `${kind} unexpectedly published`);
      assert.equal(readFileSync(sentinel, 'utf8'), before);
      assert.equal(lstatSync(candidate).isSymbolicLink(), kind === 'symlink');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  const dir = mkdtempSync(join(tmpdir(), 'avpax-release-final-parent-symlink-'));
  try {
    const external = join(dir, 'external'); const linked = join(dir, 'linked');
    mkdirSync(external); symlinkSync(external, linked);
    const escaped = spawnSync(process.execPath, [join(root, 'scripts/generate-release-candidate.mjs'), join(linked, 'candidate')], { cwd: root, encoding: 'utf8', env: candidateEnv(dir) });
    assert.notEqual(escaped.status, 0);
    assert.equal(existsSync(join(external, 'candidate')), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('candidate promotion race preserves an unrelated replacement and removes owned staging', () => {
  const dir = mkdtempSync(join(tmpdir(), 'avpax-release-promotion-race-'));
  try {
    const result = runCandidate(dir, { AVPAX_TEST_PROMOTION_RACE: '1' });
    assert.notEqual(result.status, 0);
    assert.equal(readFileSync(join(dir, 'candidate'), 'utf8'), 'unrelated replacement\n');
    assert.equal(readdirSync(dir).filter((name) => name.includes('avpax-stage') || name.endsWith('.avpax-lock')).length, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('replaced staging path is never recursively deleted', () => {
  const dir = mkdtempSync(join(tmpdir(), 'avpax-release-stage-replacement-'));
  try {
    const result = runCandidate(dir, { AVPAX_TEST_REPLACE_STAGE: '1' });
    assert.notEqual(result.status, 0);
    assert.equal(existsSync(join(dir, 'candidate')), false);
    const retained = readdirSync(dir).filter((name) => name.includes('.avpax-stage-'));
    assert.ok(retained.length >= 1);
    const replacement = retained.find((name) => !name.endsWith('.displaced'));
    assert.ok(replacement);
    assert.equal(readFileSync(join(dir, replacement, 'unrelated-sentinel.txt'), 'utf8'), 'do not delete\n');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('candidate remains absent until promotion and signals clean owned staging', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'avpax-release-signal-publication-'));
  const candidate = join(dir, 'candidate');
  const latch = join(dir, 'promotion-latch');
  let child;
  try {
    child = spawn(process.execPath, [join(root, 'scripts/generate-release-candidate.mjs'), candidate], { cwd: root, env: candidateEnv(dir, { AVPAX_TEST_HOLD_BEFORE_PROMOTION_MS: '1000', AVPAX_TEST_PROMOTION_LATCH: latch }), stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = ''; let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; }); child.stderr.on('data', (chunk) => { stderr += chunk; });
    for (let i = 0; i < 1000 && !existsSync(latch); i += 1) await new Promise((resolveWait) => setTimeout(resolveWait, 10));
    assert.equal(existsSync(latch), true, 'promotion latch was not reached');
    assert.equal(existsSync(candidate), false, 'final candidate was visible before promotion');
    child.kill('SIGTERM');
    const status = await new Promise((resolveExit) => child.on('close', (code, signal) => resolveExit({ code, signal })));
    assert.equal(status.code, 143, `${stderr}${stdout}`);
    assert.equal(existsSync(candidate), false);
    assert.equal(readdirSync(dir).filter((name) => name.includes('avpax-stage') || name.endsWith('.avpax-lock')).length, 0);
  } finally {
    if (child && child.exitCode === null) child.kill('SIGTERM');
    rmSync(dir, { recursive: true, force: true });
  }
});

test('candidate provenance is closed, validated before success, and signs/verifies offline', () => {
  const dir = mkdtempSync(join(tmpdir(), 'avpax-provenance-contract-test-'));
  try {
    const env = candidateEnv(dir);
    const result = spawnSync(process.execPath, [join(root, 'scripts/generate-release-candidate.mjs'), join(dir, 'candidate')], { cwd: root, encoding: 'utf8', env });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const candidate = join(dir, 'candidate'); const evidence = join(candidate, 'evidence');
    verifyEvidenceManifest(evidence, true);
    const authority = loadJson(join(evidence, 'authority.json'));
    for (const item of authority.authorities) {
      assert.equal(item.provenance.confidence, 'observed');
      assert.equal(typeof item.provenance.location.line, 'number');
      assert.equal(typeof item.provenance.location.column, 'number');
      assert.equal(typeof item.provenance.location.nodeType, 'string');
      assert.equal(typeof item.provenance.location.primitive, 'string');
    }
    const keys = join(dir, 'keys'); generateKeyPair(keys, 'provenance-test', 'provenance');
    signEvidence(evidence, join(keys, 'provenance-private.pem'), 'provenance-test');
    assert.equal(verifyAttestationFile(join(evidence, 'attestation.dsse.json'), join(keys, 'provenance-public.pem'), evidence).valid, true);
    const tamper = join(dir, 'tampered'); cpSync(evidence, tamper, { recursive: true });
    const tamperedAuthority = loadJson(join(tamper, 'authority.json')); tamperedAuthority.authorities[0].provenance.location.column += 1; writeFileSync(join(tamper, 'authority.json'), `${JSON.stringify(tamperedAuthority)}\n`);
    assert.throws(() => verifyEvidenceManifest(tamper, true));
    for (const field of ['line', 'column', 'nodeType', 'primitive']) {
      const variant = join(dir, `missing-${field}`); cpSync(evidence, variant, { recursive: true }); const doc = loadJson(join(variant, 'authority.json')); delete doc.authorities[0].provenance.location[field]; writeFileSync(join(variant, 'authority.json'), `${JSON.stringify(doc)}\n`); assert.throws(() => verifyEvidenceManifest(variant, true));
    }
    const unknown = join(dir, 'unknown-field'); cpSync(evidence, unknown, { recursive: true }); const unknownDoc = loadJson(join(unknown, 'authority.json')); unknownDoc.authorities[0].provenance.location.unexpected = true; writeFileSync(join(unknown, 'authority.json'), `${JSON.stringify(unknownDoc)}\n`); assert.throws(() => verifyEvidenceManifest(unknown, true));
    const mistyped = join(dir, 'mistyped-field'); cpSync(evidence, mistyped, { recursive: true }); const mistypedDoc = loadJson(join(mistyped, 'authority.json')); mistypedDoc.authorities[0].provenance.location.line = 'one'; writeFileSync(join(mistyped, 'authority.json'), `${JSON.stringify(mistypedDoc)}\n`); assert.throws(() => verifyEvidenceManifest(mistyped, true));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('runtime graph roots come only from manifests and every shipped executable is reachable', () => {
  const dir = mkdtempSync(join(tmpdir(), 'avpax-runtime-graph-test-'));
  try {
    const env = candidateEnv(dir);
    const prepared = spawnSync(process.execPath, [join(root, 'scripts/prepare-release-subject.mjs'), '--output', join(dir, 'subject')], { cwd: root, encoding: 'utf8', env });
    assert.equal(prepared.status, 0, prepared.stderr || prepared.stdout);
    const base = join(dir, 'subject', 'package');
    const config = loadJson(join(root, 'release/avpax-package.release.json'));
    const manifest = loadJson(join(base, 'package.json'));
    const actionText = readFileSync(join(base, '.github/actions/avpax-release-check/action.yml'), 'utf8');
    const binPath = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.avpax;
    const actionMain = actionText.match(/^\s*main:\s*([^\s#]+)\s*$/m)?.[1];
    assert.equal(manifest.name, '@oakinwusi/avpax');
    assert.deepEqual(Object.keys(typeof manifest.bin === 'string' ? { avpax: manifest.bin } : manifest.bin), ['avpax']);
    assert.equal(binPath, 'dist/src/bin.js');
    assert.equal(actionMain, 'index.js');
    assert.deepEqual([...config.subject.runtimeRoots].sort(), ['.github/actions/avpax-release-check', 'dist']);
    assert.equal(existsSync(join(base, '.github/actions/avpax-release-check/bundle/index.js')), false);
    assert.equal(readFileSync(join(root, 'packages/release-core/src/index.ts'), 'utf8').includes('bundle/index.js'), false);
    assert.equal(readFileSync(join(root, 'scripts/build-action.mjs'), 'utf8').includes('bundle/index.js'), false);
    const executable = executableFiles(join(base, 'dist')).map((file) => `dist/${file}`)
      .concat(executableFiles(join(base, '.github/actions/avpax-release-check')).map((file) => `.github/actions/avpax-release-check/${file}`)).sort();
    assert.equal(executable.length, 10);
    assert.ok(executable.includes('dist/src/bin.js'));
    assert.ok(executable.includes('.github/actions/avpax-release-check/index.js'));
    const clean = scanProject(base, config);
    assert.equal(clean.coverage.complete, true, JSON.stringify(clean.coverage.gaps));
    assert.equal(clean.coverage.gaps.some((gap) => gap.code === 'runtime.untraced-executable'), false);

    const unreferenced = join(base, 'dist/unreferenced-runtime-graph-regression.js');
    const unreferencedAction = join(base, '.github/actions/avpax-release-check/unreferenced-runtime-graph-regression.js');
    writeFileSync(unreferenced, 'export {};\n');
    writeFileSync(unreferencedAction, 'export {};\n');
    const attacked = scanProject(base, config);
    assert.equal(attacked.coverage.complete, false);
    assert.ok(attacked.coverage.gaps.some((gap) => gap.code === 'runtime.untraced-executable' && gap.source === 'dist/unreferenced-runtime-graph-regression.js'));
    assert.ok(attacked.coverage.gaps.some((gap) => gap.code === 'runtime.untraced-executable' && gap.source === '.github/actions/avpax-release-check/unreferenced-runtime-graph-regression.js'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('release subject runtime contract reviews dynamic and external imports without execution', () => {
  const dir = mkdtempSync(join(tmpdir(), 'avpax-runtime-contract-test-'));
  try {
    mkdirSync(join(dir, 'dist'), { recursive: true });
    const config = { version: 1, subject: { kind: 'npm-package', packageName: '@oakinwusi/avpax', discoveryMode: 'node-runtime-contract-v1', runtimeRoots: ['dist'] }, authorities: [
      { action: 'file.read' }, { action: 'file.write' }, { action: 'crypto.key.generate' }, { action: 'crypto.sign' },
    ] };
    writeFileSync(join(dir, 'dist', 'dynamic.js'), "import pkg from 'unexpected-runtime';\nimport './missing.js';\nexport const value = import('unexpected-runtime');\n");
    const dynamic = scanProject(dir, config);
    assert.equal(dynamic.coverage.complete, false);
    assert.ok(dynamic.coverage.gaps.some((gap) => gap.code === 'runtime.dynamic'));
    assert.ok(dynamic.coverage.gaps.some((gap) => gap.code === 'runtime.external-import'));
    assert.ok(dynamic.coverage.gaps.some((gap) => gap.code === 'runtime.import-unresolved'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('release subject contract rejects executable-location, syntax, root, and declaration bypasses', () => {
  const dir = mkdtempSync(join(tmpdir(), 'avpax-runtime-attacks-test-'));
  try {
    const env = candidateEnv(dir);
    const prepared = spawnSync(process.execPath, [join(root, 'scripts/prepare-release-subject.mjs'), '--output', join(dir, 'subject')], { cwd: root, encoding: 'utf8', env });
    assert.equal(prepared.status, 0, prepared.stderr || prepared.stdout);
    const base = join(dir, 'subject', 'package'); const config = loadJson(join(root, 'release/avpax-package.release.json'));
    const run = (name, mutate, scanConfig = config) => { const work = join(dir, name); cpSync(base, work, { recursive: true }); mutate(work); return scanProject(work, scanConfig); };
    const rogue = run('rogue', (work) => writeFileSync(join(work, 'rogue.js'), "require('node:child_process').spawn('x');\n"));
    assert.ok(rogue.coverage.gaps.some((x) => x.code === 'runtime.unrecognized-executable'));
    const syntax = run('syntax', (work) => writeFileSync(join(work, 'dist/invalid.js'), 'export const = ;\n'));
    assert.ok(syntax.coverage.gaps.some((x) => x.code === 'runtime.syntax'));
    const reduced = run('reduced', (work) => writeFileSync(join(work, 'dist/reduced-marker.js'), 'export {};\n'), { ...config, subject: { ...config.subject, runtimeRoots: ['dist'] } });
    assert.ok(reduced.coverage.gaps.some((x) => x.code === 'runtime.roots.incompatible'));
    const declarations = run('declarations', (work) => {
      const visit = (baseDir) => { for (const name of readdirSync(baseDir)) { const path = join(baseDir, name); const stat = lstatSync(path); if (stat.isDirectory()) visit(path); else if (/\.(?:js|mjs|cjs)$/.test(name)) writeFileSync(path, 'export {};\n'); } };
      visit(join(work, 'dist')); visit(join(work, '.github/actions/avpax-release-check'));
    });
    assert.ok(declarations.coverage.gaps.some((x) => x.code === 'runtime.declaration-unobserved'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('release candidate binds the packaged schema catalog and specific manifest schemas', () => {
  const dir = mkdtempSync(join(tmpdir(), 'avpax-catalog-binding-test-'));
  try {
    const env = candidateEnv(dir);
    const result = spawnSync(process.execPath, [join(root, 'scripts/generate-release-candidate.mjs'), join(dir, 'candidate')], { cwd: root, encoding: 'utf8', env });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const candidate = join(dir, 'candidate'); const packageCatalog = readFileSync(join(candidate, 'subject/package/spec/schema-catalog.v1.json')); const evidenceCatalog = readFileSync(join(candidate, 'evidence/catalogs/schemas.json'));
    assert.equal(createHash('sha256').update(packageCatalog).digest('hex'), createHash('sha256').update(evidenceCatalog).digest('hex'));
    assert.equal(JSON.parse(readFileSync(join(candidate, 'evidence/catalogs/detectors.json'), 'utf8')).detectorVersion, 'node-runtime-contract-v1');
    const manifest = JSON.parse(readFileSync(join(candidate, 'evidence/evidence-manifest.json'), 'utf8')); const decision = manifest.files.find((x) => x.path === 'decision.json');
    assert.equal(decision.schemaId, 'https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/schemas/decision.v1.schema.json');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('node runtime contract rejects computed privileged access and semantic declaration weakening', () => {
  const dir = mkdtempSync(join(tmpdir(), 'avpax-computed-runtime-test-'));
  try {
    const env = candidateEnv(dir);
    const prepared = spawnSync(process.execPath, [join(root, 'scripts/prepare-release-subject.mjs'), '--output', join(dir, 'subject')], { cwd: root, encoding: 'utf8', env });
    assert.equal(prepared.status, 0, prepared.stderr || prepared.stdout);
    const base = join(dir, 'subject', 'package'); const config = loadJson(join(root, 'release/avpax-package.release.json'));
    const work = join(dir, 'computed'); cpSync(base, work, { recursive: true });
    writeFileSync(join(work, 'dist/src/bin.js'), `${readFileSync(join(work, 'dist/src/bin.js'), 'utf8')}\nconst g = globalThis; g[['fe','tch'].join('')]('https://example.invalid'); const e = g[['ev','al'].join('')]; e('1'); const f = g[['Func','tion'].join('')]; f('return 1')(); const p = process.getBuiltinModule(['child','_process'].join('')); p[['sp','awn'].join('')]('id'); const regex = /child_process/; Reflect.get(globalThis, ['fe','tch'].join(''))('https://example.invalid'); void regex;`);
    const computed = scanProject(work, config);
    assert.equal(computed.coverage.complete, false);
    assert.ok(computed.coverage.gaps.some((x) => ['runtime.ambiguous-privileged-property', 'runtime.ambiguous-privileged-call', 'runtime.dynamic', 'runtime.process', 'runtime.network'].includes(x.code)));
    const weakened = structuredClone(config); const write = weakened.authorities.find((x) => x.action === 'file.write'); write.resource = '*'; write.scope = 'unrestricted'; write.constraints = []; write.trustBoundary = 'application-to-external';
    const weakenedResult = scanProject(base, weakened);
    assert.equal(weakenedResult.coverage.complete, false);
    assert.ok(weakenedResult.coverage.gaps.some((x) => x.code === 'runtime.declaration-contract-mismatch'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('Acorn parser bytes are inside the runtime roots and parser mutation/removal fails closed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'avpax-parser-boundary-test-'));
  try {
    const env = candidateEnv(dir);
    const prepared = spawnSync(process.execPath, [join(root, 'scripts/prepare-release-subject.mjs'), '--output', join(dir, 'subject')], { cwd: root, encoding: 'utf8', env });
    assert.equal(prepared.status, 0, prepared.stderr || prepared.stdout);
    const base = join(dir, 'subject', 'package'); const config = loadJson(join(root, 'release/avpax-package.release.json'));
    const parser = join(base, 'dist/packages/release-core/src/acorn-parser.js'); assert.ok(existsSync(parser)); assert.equal(existsSync(join(base, 'vendor/typescript.cjs')), false);
    const mutated = join(dir, 'mutated'); cpSync(base, mutated, { recursive: true }); writeFileSync(parser.replace(base, mutated), `${readFileSync(parser, 'utf8')}\nimport 'node:child_process';\n`); const mutatedResult = scanProject(mutated, config); assert.equal(mutatedResult.coverage.complete, false); assert.ok(mutatedResult.coverage.gaps.some((x) => x.code === 'runtime.process' || x.code === 'runtime.external-import'));
    const removed = join(dir, 'removed'); cpSync(base, removed, { recursive: true }); rmSync(join(removed, 'dist/packages/release-core/src/acorn-parser.js')); const removedResult = scanProject(removed, config); assert.equal(removedResult.coverage.complete, false); assert.ok(removedResult.coverage.gaps.some((x) => x.code === 'runtime.import-unresolved' || x.code === 'runtime.untraced-executable'));
    const outside = join(dir, 'outside'); cpSync(base, outside, { recursive: true }); writeFileSync(join(outside, 'parser.js'), 'export {};'); const outsideResult = scanProject(outside, config); assert.equal(outsideResult.coverage.complete, false); assert.ok(outsideResult.coverage.gaps.some((x) => x.code === 'runtime.unrecognized-executable'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('Acorn parse failures cannot recover to complete coverage', () => {
  const dir = mkdtempSync(join(tmpdir(), 'avpax-parser-error-test-'));
  try {
    mkdirSync(join(dir, 'dist'), { recursive: true });
    const config = { version: 1, subject: { kind: 'npm-package', packageName: '@oakinwusi/avpax', discoveryMode: 'node-runtime-contract-v1', runtimeRoots: ['dist'] }, authorities: [
      { action: 'file.read' }, { action: 'file.write' }, { action: 'crypto.key.generate' }, { action: 'crypto.sign' },
    ] };
    writeFileSync(join(dir, 'dist', 'broken.js'), 'export const = ;\n');
    const result = scanProject(dir, config);
    assert.equal(result.coverage.complete, false);
    assert.ok(result.coverage.gaps.some((x) => x.code === 'runtime.syntax'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('scope-aware abstract bindings isolate destructuring and alias regressions', () => {
  const dir = mkdtempSync(join(tmpdir(), 'avpax-scope-binding-test-'));
  try {
    const env = candidateEnv(dir);
    const prepared = spawnSync(process.execPath, [join(root, 'scripts/prepare-release-subject.mjs'), '--output', join(dir, 'subject')], { cwd: root, encoding: 'utf8', env });
    assert.equal(prepared.status, 0, prepared.stderr || prepared.stdout);
    const base = join(dir, 'subject', 'package'); const config = loadJson(join(root, 'release/avpax-package.release.json'));
    const run = (name, source) => { const work = join(dir, name); cpSync(base, work, { recursive: true }); const bin = join(work, 'dist/src/bin.js'); writeFileSync(bin, `${readFileSync(bin, 'utf8')}\n${source}\n`); return scanProject(work, config); };
    const cases = [
      ['computed-object', "const {[['fe','tch'].join('')]: hiddenNet}=globalThis; hiddenNet('https://example.invalid');"],
      ['reflect-alias', "const {get:hiddenGet}=Reflect; const hiddenFn=hiddenGet(globalThis,['fe','tch'].join('')); hiddenFn('https://example.invalid');"],
      ['array-alias', "const [hiddenNet]=[globalThis.fetch]; hiddenNet('https://example.invalid');"],
      ['nested-pattern', "const {x:{fetch:hiddenNet}}={x:globalThis}; hiddenNet('https://example.invalid');"],
      ['default-pattern', "const {[['fe','tch'].join('')]: hiddenNet=()=>{}}=globalThis; hiddenNet('https://example.invalid');"],
      ['rest-pattern', "const {fetch:hiddenNet,...rest}=globalThis; hiddenNet('https://example.invalid');"],
      ['reassignment', "let hiddenNet=()=>{}; hiddenNet=globalThis.fetch; hiddenNet('https://example.invalid');"],
    ];
    for (const [name, source] of cases) {
      const result = run(name, source);
      assert.equal(result.coverage.complete, false, `${name} unexpectedly complete`);
      assert.ok(result.coverage.gaps.some((gap) => ['runtime.network', 'runtime.ambiguous-privileged-call'].includes(gap.code)), `${name} lacked a privileged gap`);
    }
    const shadowed = run('scope-shadowing', 'const hiddenNet=()=>{}; { const hiddenNet={safe:true}; hiddenNet.value=1; }');
    assert.equal(shadowed.coverage.complete, true, 'ordinary shadowing should remain safe');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('interprocedural bindings fail closed without treating shadowed parameters as globals', () => {
  const dir = mkdtempSync(join(tmpdir(), 'avpax-interprocedural-binding-test-'));
  try {
    const env = candidateEnv(dir);
    const prepared = spawnSync(process.execPath, [join(root, 'scripts/prepare-release-subject.mjs'), '--output', join(dir, 'subject')], { cwd: root, encoding: 'utf8', env });
    assert.equal(prepared.status, 0, prepared.stderr || prepared.stdout);
    const base = join(dir, 'subject', 'package'); const config = loadJson(join(root, 'release/avpax-package.release.json'));
    const run = (name, source) => { const work = join(dir, name); cpSync(base, work, { recursive: true }); const bin = join(work, 'dist/src/bin.js'); writeFileSync(bin, `${readFileSync(bin, 'utf8')}\n${source}\n`); return scanProject(work, config); };
    const reviewCases = [
      ['function-declaration-parameter', `function invoke({ fetch: hiddenNet }) { hiddenNet('https://example.invalid'); } invoke(globalThis);`],
      ['function-expression-parameter', `const invoke = function ({ fetch: hiddenNet }) { hiddenNet('https://example.invalid'); }; invoke(globalThis);`],
      ['arrow-parameter', `const invoke = ({ fetch: hiddenNet }) => hiddenNet('https://example.invalid'); invoke(globalThis);`],
      ['closure-capture', `const outer = globalThis; function invoke() { outer.fetch('https://example.invalid'); } invoke();`],
      ['destructuring-assignment', `let hiddenNet = () => {}; ({ fetch: hiddenNet } = globalThis); hiddenNet('https://example.invalid');`],
      ['for-of-binding', `for (const [hiddenNet] of [[globalThis.fetch]]) { hiddenNet('https://example.invalid'); }`],
      ['for-in-binding', `let hiddenNet; for (hiddenNet in globalThis) { hiddenNet('https://example.invalid'); }`],
      ['sequence-alias', `const hiddenNet = (0, globalThis.fetch); hiddenNet('https://example.invalid');`],
      ['call-alias', `function invoke(hiddenNet) { hiddenNet('https://example.invalid'); } invoke.call(null, globalThis.fetch);`],
      ['apply-alias', `function invoke(hiddenNet) { hiddenNet('https://example.invalid'); } invoke.apply(null, [globalThis.fetch]);`],
      ['bind-alias', `function invoke(hiddenNet) { hiddenNet('https://example.invalid'); } const bound = invoke.bind(null, globalThis.fetch); bound();`],
      ['recursive-call', `function recurse(value) { return recurse(value); } recurse(globalThis.fetch);`],
      ['unresolved-callable', `const hiddenNet = unknownFactory(); hiddenNet('https://example.invalid');`],
      ['default-parameter-privileged', `function invoke(f = globalThis.fetch) { f('https://example.invalid'); } invoke();`],
      ['default-parameter-earlier-privileged', `function invoke(value, f = value.fetch) { f('https://example.invalid'); } invoke(globalThis);`],
      ['default-parameter-unresolved', `function invoke(f = unknownFactory()) { f('https://example.invalid'); } invoke();`],
      ['catch-object-pattern', `try {} catch ({ fetch: hiddenNet }) { hiddenNet('https://example.invalid'); }`],
      ['catch-array-pattern', `try {} catch ([hiddenNet]) { hiddenNet('https://example.invalid'); }`],
      ['catch-nested-rest-default', `try {} catch ({ x: { fetch: hiddenNet } = {}, ...rest }) { hiddenNet('https://example.invalid'); }`],
    ];
    for (const [name, source] of reviewCases) {
      const result = run(name, source);
      assert.equal(result.coverage.complete, false, `${name} unexpectedly complete`);
      assert.ok(result.coverage.gaps.length > 0, `${name} did not expose a coverage gap`);
    }
    const safeParameter = run('safe-invoked-parameter', `function invoke(fetch) { return fetch('local-value'); } invoke((value) => value);`);
    assert.equal(safeParameter.coverage.complete, true, 'invoked local parameter named fetch should remain ordinary');
    const safeDefault = run('safe-default-argument', `function invoke(fetch = (value) => value) { return fetch('local-value'); } invoke();`);
    assert.equal(safeDefault.coverage.complete, true, 'safe default callable should remain ordinary');
    const safeEarlierDefault = run('safe-earlier-default', `function invoke(value, fetch = value.safe) { return fetch('local-value'); } invoke({ safe: (value) => value });`);
    assert.equal(safeEarlierDefault.coverage.complete, true, 'safe earlier-parameter default should remain ordinary');
    const safeShadow = run('safe-block-shadow', `const fetch = () => 'local'; { const fetch = () => 'local'; fetch(); }`);
    assert.equal(safeShadow.coverage.complete, true, 'block shadowing should remain ordinary');
    const safeCatch = run('safe-catch-local', `try {} catch (error) { const fetch = (value) => value; fetch('local-value'); }`);
    assert.equal(safeCatch.coverage.complete, true, 'safe catch-local callable should remain ordinary');
    const finallyDirect = run('finally-direct-primitive', `try {} finally { fetch('https://example.invalid'); }`);
    assert.equal(finallyDirect.coverage.complete, false, 'finally primitive must remain visible');
    assert.ok(finallyDirect.coverage.gaps.length > 0, 'finally primitive lacked a coverage gap');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
