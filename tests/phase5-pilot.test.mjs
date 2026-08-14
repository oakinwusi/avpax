import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixturePath } from './fixture-sandbox.mjs';
import { cleanupOwnedWorkspace, createOwnedWorkspace } from '../scripts/pilot-workspace.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const temp = () => mkdtempSync(join(tmpdir(), 'avpax-phase5-'));

async function interruptPilot(signal, { repeated = false, secondSignal = signal, gapMs = 10, late = false } = {}) {
  const dir = temp(); const packDir = join(dir, 'pack'); const pilotTemp = join(dir, 'tmp'); mkdirSync(packDir); mkdirSync(pilotTemp);
  const unrelated = join(pilotTemp, 'avpax-pilot-unrelated'); mkdirSync(unrelated); writeFileSync(join(unrelated, 'sentinel'), 'unrelated');
  const env = { ...process.env, TMPDIR: pilotTemp, npm_config_cache: join(dir, 'npm-cache'), npm_config_registry: 'http://127.0.0.1:9', npm_config_offline: 'true' };
  const report = JSON.parse(execFileSync('npm', ['pack', '--ignore-scripts', '--pack-destination', packDir, '--json'], { cwd: root, encoding: 'utf8', env }))[0];
  const before = new Set(readdirSync(pilotTemp).filter((name) => name.startsWith('avpax-pilot-')));
  const child = spawn(process.execPath, [join(root, 'scripts/rehearse-pilot.mjs'), join(packDir, report.filename)], { cwd: root, detached: true, stdio: 'ignore', env });
  let workspace;
  for (let attempt = 0; attempt < 400; attempt += 1) {
    const names = readdirSync(pilotTemp).filter((name) => name.startsWith('avpax-pilot-') && !before.has(name));
    if (names.length) { workspace = join(pilotTemp, names[0]); break; }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.ok(workspace, `${signal}: rehearsal workspace was not observed`);
  if (late) for (let attempt = 0; attempt < 400 && !existsSync(join(workspace, 'consumer/.avpax/pilot-signed-evidence')) && child.exitCode === null; attempt += 1) await new Promise((resolve) => setTimeout(resolve, 5));
  const closePromise = new Promise((resolve) => child.once('close', (code, terminatedBy) => resolve({ code, terminatedBy })));
  child.kill(signal);
  if (repeated) { await new Promise((resolve) => setTimeout(resolve, gapMs)); try { child.kill(secondSignal); } catch {} }
  const result = await closePromise;
  assert.equal(result.code, signal === 'SIGINT' ? 130 : 143, `${signal}/${secondSignal}/${gapMs}: unexpected process result ${JSON.stringify(result)}`);
  for (let attempt = 0; attempt < 200 && existsSync(workspace); attempt += 1) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(existsSync(workspace), false, `${signal}: owned workspace remained`);
  assert.throws(() => process.kill(child.pid, 0), `${signal}: supervisor process remained`);
  assert.equal(readFileSync(join(unrelated, 'sentinel'), 'utf8'), 'unrelated');
  rmSync(dir, { recursive: true, force: true });
}

async function postCleanupSignal(signal) {
  const dir = temp(); const packDir = join(dir, 'pack'); const pilotTemp = join(dir, 'tmp'); mkdirSync(packDir); mkdirSync(pilotTemp);
  const latch = join(dir, 'cleanup-ready');
  const unrelated = join(pilotTemp, 'avpax-pilot-unrelated'); mkdirSync(unrelated); writeFileSync(join(unrelated, 'sentinel'), 'unrelated');
  const env = { ...process.env, TMPDIR: pilotTemp, npm_config_cache: join(dir, 'npm-cache'), npm_config_registry: 'http://127.0.0.1:9', npm_config_offline: 'true', AVPAX_TEST_SIGNAL_AFTER_CLEANUP: '1', AVPAX_TEST_SIGNAL_LATCH: latch };
  const report = JSON.parse(execFileSync('npm', ['pack', '--ignore-scripts', '--pack-destination', packDir, '--json'], { cwd: root, encoding: 'utf8', env }))[0];
  const child = spawn(process.execPath, [join(root, 'scripts/rehearse-pilot.mjs'), join(packDir, report.filename)], { cwd: root, detached: true, stdio: 'ignore', env });
  let workspace;
  for (let attempt = 0; attempt < 400 && !workspace; attempt += 1) {
    const names = readdirSync(pilotTemp).filter((name) => name.startsWith('avpax-pilot-') && name !== 'avpax-pilot-unrelated');
    if (names.length) workspace = join(pilotTemp, names[0]);
    else await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.ok(workspace, `${signal}: workspace was not observed`);
  const closePromise = new Promise((resolve) => child.once('close', (code, terminatedBy) => resolve({ code, terminatedBy })));
  for (let attempt = 0; attempt < 1000 && !existsSync(latch) && child.exitCode === null; attempt += 1) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(existsSync(latch), true, `${signal}: cleanup latch was not reached`);
  assert.equal(existsSync(workspace), false, `${signal}: cleanup had not completed`);
  child.kill(signal);
  const result = await closePromise;
  assert.equal(result.code, signal === 'SIGINT' ? 130 : 143, `${signal}: post-cleanup signal was lost: ${JSON.stringify(result)}`);
  assert.throws(() => process.kill(child.pid, 0), `${signal}: supervisor process remained`);
  assert.equal(readFileSync(join(unrelated, 'sentinel'), 'utf8'), 'unrelated');
  rmSync(dir, { recursive: true, force: true });
}

test('Phase 5 pilot documents, claims, and package boundary validate', () => {
  const cache = temp();
  try {
    const env = { ...process.env, npm_config_cache: cache };
    assert.equal(spawnSync(process.execPath, [join(root, 'scripts/validate-pilot-kit.mjs')], { cwd: root, encoding: 'utf8', env }).status, 0);
    assert.equal(spawnSync(process.execPath, [join(root, 'scripts/validate-docs.mjs')], { cwd: root, encoding: 'utf8', env }).status, 0);
    assert.match(readFileSync(join(root, 'SECURITY.md'), 'utf8'), /private reporting\s+channel is not configured/i);
    assert.match(readFileSync(join(root, 'PRIVACY.md'), 'utf8'), /no telemetry/i);
  } finally { rmSync(cache, { recursive: true, force: true }); }
});

test('uncertain-agent produces conservative REVIEW/10', () => {
  const dir = temp();
  try {
    const scan = join(dir, 'scan'); const baseline = join(dir, 'baseline.json'); const evidence = join(dir, 'evidence');
    const cli = join(root, 'dist/src/bin.js');
    const uncertain = fixturePath('fixtures/uncertain-agent');
    const run = (...args) => spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8' });
    assert.equal(run('scan', uncertain, '--output', scan).status, 0);
    assert.equal(run('baseline', '--from', scan, '--output', baseline, '--accept', 'phase5-uncertain', '--accepted-by', 'phase5:test-only').status, 0);
    assert.equal(run('verify', uncertain, '--baseline', baseline, '--output', evidence).status, 10);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('packed pilot rehearsal proves tri-state, signing, and tamper exits', () => {
  const dir = temp(); const packDir = join(dir, 'pack'); mkdirSync(packDir);
  try {
    const env = { ...process.env, npm_config_cache: join(dir, 'npm-cache'), npm_config_registry: 'http://127.0.0.1:9', npm_config_offline: 'true' };
    const report = JSON.parse(execFileSync('npm', ['pack', '--ignore-scripts', '--pack-destination', packDir, '--json'], { cwd: root, encoding: 'utf8', env }))[0];
    const rehearsal = spawnSync(process.execPath, [join(root, 'scripts/rehearse-pilot.mjs'), join(packDir, report.filename)], { cwd: root, encoding: 'utf8', env });
    assert.equal(rehearsal.status, 0, rehearsal.stderr || rehearsal.stdout);
    const result = JSON.parse(rehearsal.stdout);
    assert.deepEqual({ pass: result.pass, review: result.review, fail: result.fail, attestation: result.attestation, tamperedAttestationExit: result.tamperedAttestationExit, invalidInputExit: result.invalidInputExit }, { pass: 'PASS', review: 'REVIEW', fail: 'FAIL', attestation: 'PASS', tamperedAttestationExit: 40, invalidInputExit: 30 });
    assert.equal(result.evidenceRunsDistinct, true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('pilot rehearsal removes its owned workspace on SIGINT and SIGTERM', async () => {
  await interruptPilot('SIGINT');
  await interruptPilot('SIGTERM', { repeated: true });
  await interruptPilot('SIGINT', { late: true });
});

test('pilot rehearsal preserves the first signal across rapid same and mixed signals', async () => {
  for (const gapMs of [0, 1, 2, 5, 10]) {
    await interruptPilot('SIGINT', { repeated: true, gapMs });
    await interruptPilot('SIGTERM', { repeated: true, gapMs });
    await interruptPilot('SIGINT', { repeated: true, secondSignal: 'SIGTERM', gapMs });
    await interruptPilot('SIGTERM', { repeated: true, secondSignal: 'SIGINT', gapMs });
  }
});

test('pilot rehearsal preserves a first signal delivered after cleanup', async () => {
  await postCleanupSignal('SIGINT');
  await postCleanupSignal('SIGTERM');
});

test('pilot package includes uncertain fixture and excludes rehearsal internals', () => {
  const dir = temp(); mkdirSync(join(dir, 'pack'));
  try {
    const env = { ...process.env, npm_config_cache: join(dir, 'npm-cache') };
    const report = JSON.parse(execFileSync('npm', ['pack', '--ignore-scripts', '--pack-destination', join(dir, 'pack'), '--json'], { cwd: root, encoding: 'utf8', env }))[0];
    const files = report.files.map(({ path }) => path);
    for (const required of ['SECURITY.md', 'SUPPORT.md', 'PRIVACY.md', 'docs/pilot/RELEASE_CHECKLIST.md', 'fixtures/uncertain-agent/agent.js']) assert.ok(files.includes(required), required);
    assert.equal(files.some((file) => /^(?:scripts|tests|examples|artifacts|launch)\//.test(file)), false);
    assert.equal(files.some((file) => /^docs\/PHASE.*\.md$/i.test(file)), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('pilot cleanup refuses replacement, symlink, marker, and missing-path substitutions', () => {
  const dir = temp(); const parent = join(dir, 'parent'); mkdirSync(parent);
  try {
    const sibling = join(parent, 'avpax-pilot-sibling'); mkdirSync(sibling); writeFileSync(join(sibling, 'sentinel'), 'sibling');

    const replaced = createOwnedWorkspace(parent); const displaced = `${replaced.path}-displaced`;
    renameSync(replaced.path, displaced); mkdirSync(replaced.path); writeFileSync(join(replaced.path, 'sentinel'), 'replacement');
    const replacedResult = cleanupOwnedWorkspace(replaced);
    assert.equal(replacedResult.removed, false);
    assert.ok(replacedResult.retainedPath && existsSync(replacedResult.retainedPath));
    assert.equal(readFileSync(join(replacedResult.retainedPath, 'sentinel'), 'utf8'), 'replacement');
    assert.equal(existsSync(join(displaced, '.avpax-pilot-owner')), true);

    const linked = createOwnedWorkspace(parent); const linkedDisplaced = `${linked.path}-displaced`;
    const outside = join(dir, 'outside'); mkdirSync(outside); writeFileSync(join(outside, 'sentinel'), 'outside');
    renameSync(linked.path, linkedDisplaced); symlinkSync(outside, linked.path);
    const linkedResult = cleanupOwnedWorkspace(linked);
    assert.equal(linkedResult.removed, false);
    assert.equal(readFileSync(join(outside, 'sentinel'), 'utf8'), 'outside');
    assert.equal(existsSync(linked.path), true); assert.equal(existsSync(join(linkedDisplaced, '.avpax-pilot-owner')), true);

    const mismatched = createOwnedWorkspace(parent); writeFileSync(join(mismatched.path, '.avpax-pilot-owner'), 'wrong-marker');
    const mismatchedResult = cleanupOwnedWorkspace(mismatched);
    assert.equal(mismatchedResult.removed, false); assert.equal(existsSync(mismatched.path), true);

    const missing = createOwnedWorkspace(parent); const missingDisplaced = `${missing.path}-displaced`;
    renameSync(missing.path, missingDisplaced);
    const missingResult = cleanupOwnedWorkspace(missing);
    assert.equal(missingResult.removed, false); assert.equal(existsSync(missingDisplaced), true);

    const normal = createOwnedWorkspace(parent); const normalPath = normal.path;
    const normalResult = cleanupOwnedWorkspace(normal);
    assert.equal(normalResult.removed, true); assert.equal(existsSync(normalPath), false);
    assert.equal(readFileSync(join(sibling, 'sentinel'), 'utf8'), 'sibling');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
