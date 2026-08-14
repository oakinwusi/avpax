import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { rewriteFixtureArgs } from './fixture-sandbox.mjs';
import { fileURLToPath } from 'node:url';
import { validateCliResult } from '../dist/packages/release-core/src/cli.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const cli = join(root, 'dist/src/bin.js');
const localProcessEnv = { ...process.env };
delete localProcessEnv.CI;
delete localProcessEnv.GITHUB_ACTIONS;
const run = (cwd, ...args) => spawnSync(process.execPath, [cli, ...rewriteFixtureArgs(args)], { cwd, encoding: 'utf8', env: localProcessEnv });
const result = (cwd, ...args) => { const r = run(cwd, ...args, '--format', 'json'); assert.doesNotThrow(() => JSON.parse(r.stdout || '{}')); return { process: r, value: JSON.parse(r.stdout) }; };

test('launch UX init establishes one auditable baseline and bare verify is repeatable', () => {
  const project = mkdtempSync(join(tmpdir(), 'avpax-launch-init-'));
  const first = result(project, 'init');
  assert.equal(first.process.status, 0); assert.equal(first.value.command, 'init'); assert.equal(first.value.outcome, 'PASS');
  const baseline = readFileSync(join(project, '.avpax/release-check/baseline.json'), 'utf8');
  const one = result(project, 'verify'); const two = result(project, 'verify', '.');
  assert.equal(one.process.status, 0); assert.equal(two.process.status, 0);
  assert.notEqual(one.value.evidence.path, two.value.evidence.path);
  assert.equal(readFileSync(join(project, '.avpax/release-check/baseline.json'), 'utf8'), baseline);
  assert.ok(existsSync(join(project, '.avpax/release-check/latest-successful.json')));
});

test('launch UX incomplete init is REVIEW/10 and never marks successful', () => {
  const project = mkdtempSync(join(tmpdir(), 'avpax-launch-review-'));
  const marker = join(project, 'unsafe.js');
  writeFileSync(marker, "Function('return 1')()\n");
  const r = result(project, 'init');
  assert.equal(r.process.status, 10); assert.equal(r.value.outcome, 'REVIEW'); assert.equal(r.value.exitCode, 10);
  assert.equal(existsSync(join(project, '.avpax/release-check/latest-successful.json')), false);
  assert.ok(existsSync(join(project, '.avpax/release-check/latest-attempt.json')));
});

test('launch UX CI init requires the explicit override and accepting assertion', () => {
  const blocked = mkdtempSync(join(tmpdir(), 'avpax-launch-ci-blocked-'));
  const blockedRun = spawnSync(process.execPath, [cli, 'init', '--format', 'json'], { cwd: blocked, encoding: 'utf8', env: { ...localProcessEnv, CI: '1' } });
  assert.equal(blockedRun.status, 30);
  assert.match(blockedRun.stderr, /init is disabled in CI/);

  const missingActor = mkdtempSync(join(tmpdir(), 'avpax-launch-ci-missing-actor-'));
  const missingActorRun = spawnSync(process.execPath, [cli, 'init', '--allow-ci-init', '--format', 'json'], { cwd: missingActor, encoding: 'utf8', env: { ...localProcessEnv, CI: '1' } });
  assert.equal(missingActorRun.status, 30);

  const allowed = mkdtempSync(join(tmpdir(), 'avpax-launch-ci-allowed-'));
  const allowedRun = spawnSync(process.execPath, [cli, 'init', '--allow-ci-init', '--accepted-by', 'test:explicit-ci-operator', '--format', 'json'], { cwd: allowed, encoding: 'utf8', env: { ...localProcessEnv, CI: '1' } });
  assert.equal(allowedRun.status, 0, allowedRun.stderr);
  assert.equal(JSON.parse(allowedRun.stdout).outcome, 'PASS');
});

test('launch UX JSON errors are closed, single-object results', () => {
  const project = mkdtempSync(join(tmpdir(), 'avpax-launch-json-'));
  const r = result(project, 'verify', '--unknown-option', 'x');
  assert.equal(r.process.status, 30); assert.equal(r.value.command, 'verify'); assert.equal(r.value.exitCode, 30);
  assert.equal(Object.keys(r.value).includes('unexpected'), false);
});

test('packed Action bundle is self-contained and copied projects use it', () => {
  const action = join(root, '.github/actions/avpax-release-check');
  const bundle = readFileSync(join(action, 'bundle/cli.js'), 'utf8');
  assert.match(bundle, /latest-successful|coverage\.incomplete/);
  assert.ok(existsSync(join(action, 'bundle/core.js')));
  assert.ok(readdirSync(action).includes('package.json'));
});

test('initialized external project runs the copied self-contained Action', () => {
  const project = mkdtempSync(join(tmpdir(), 'avpax-launch-action-'));
  const init = run(root, 'init', project, '--format', 'json');
  assert.equal(init.status, 0, init.stderr);
  const output = join(project, 'github-output');
  const action = join(project, '.github/actions/avpax-release-check/index.js');
  const actionRun = spawnSync(process.execPath, [action], { cwd: project, encoding: 'utf8', env: { ...process.env, INPUT_TARGET: '.', INPUT_BASELINE: '.avpax/release-check/baseline.json', INPUT_POLICY: '.avpax/release-check/policy.json', INPUT_OUTPUT: 'release-evidence', GITHUB_OUTPUT: output } });
  assert.equal(actionRun.status, 0, actionRun.stderr);
  assert.match(readFileSync(output, 'utf8'), /verdict=PASS/);
});

test('default auto emits one validated JSON object for early errors in non-TTY and CI', () => {
  const project = mkdtempSync(join(tmpdir(), 'avpax-launch-auto-error-'));
  const local = run(project, 'verify', '--unknown-option', 'x');
  assert.equal(local.status, 30); assert.equal(local.stderr.includes('avpax: unknown option'), true);
  const localValue = JSON.parse(local.stdout); validateCliResult(localValue); assert.equal(localValue.exitCode, 30);
  const ci = spawnSync(process.execPath, [cli, 'verify', '--unknown-option', 'x'], { cwd: project, encoding: 'utf8', env: { ...localProcessEnv, CI: '1' } });
  assert.equal(ci.status, 30); const ciValue = JSON.parse(ci.stdout); validateCliResult(ciValue); assert.equal(ciValue.exitCode, 30);
});

test('CLI result runtime validator rejects unknown top-level and nested fields', () => {
  const project = mkdtempSync(join(tmpdir(), 'avpax-launch-schema-'));
  const pass = result(project, 'init').value;
  assert.doesNotThrow(() => validateCliResult(pass));
  assert.throws(() => validateCliResult({ ...pass, unexpected: true }), /unrecognized CLI result field/);
  const nested = JSON.parse(JSON.stringify(pass)); nested.evidence.unexpected = true;
  assert.throws(() => validateCliResult(nested), /unrecognized evidence field/);
});

test('diff is PASS/0 informational while Invoice v2 verify remains FAIL/20', () => {
  const dir = mkdtempSync(join(tmpdir(), 'avpax-launch-diff-')); const scan1 = join(dir, 'scan-v1'); const scan2 = join(dir, 'scan-v2'); const baseline = join(dir, 'baseline.json');
  assert.equal(run(root, 'scan', 'fixtures/invoice-agent/v1', '--output', scan1).status, 0);
  assert.equal(run(root, 'baseline', '--from', scan1, '--output', baseline, '--accept', 'invoice-v1', '--accepted-by', 'launch-test').status, 0);
  assert.equal(run(root, 'scan', 'fixtures/invoice-agent/v2', '--output', scan2).status, 0);
  const diff = run(root, 'diff', '--baseline', baseline, '--candidate', scan2, '--format', 'json'); assert.equal(diff.status, 0);
  const diffValue = JSON.parse(diff.stdout); validateCliResult(diffValue); assert.equal(diffValue.outcome, 'PASS'); assert.equal(diffValue.exitCode, 0); assert.ok(diffValue.reasonCodes.includes('authority.critical-expansion')); assert.equal(diffValue.data.informational, true); assert.ok(diffValue.data.authoritySummary.critical > 0);
  const verify = run(root, 'verify', 'fixtures/invoice-agent/v2', '--baseline', baseline, '--output', join(dir, 'verify-v2'), '--format', 'json'); const verifyValue = JSON.parse(verify.stdout); validateCliResult(verifyValue); assert.equal(verify.status, 20); assert.equal(verifyValue.outcome, 'FAIL'); assert.equal(verifyValue.exitCode, 20);
});
