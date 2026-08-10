import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const cli = join(root, 'dist/src/bin.js');
const run = (cwd, ...args) => spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' });
const result = (cwd, ...args) => { const r = run(cwd, ...args, '--format', 'json'); assert.doesNotThrow(() => JSON.parse(r.stdout || '{}')); return { process: r, value: JSON.parse(r.stdout) }; };

test('launch UX init establishes one auditable baseline and bare verify is repeatable', () => {
  const project = mkdtempSync(join(tmpdir(), 'avpax-launch-init-'));
  const first = result(project, 'init');
  assert.equal(first.process.status, 0); assert.equal(first.value.command, 'init'); assert.equal(first.value.outcome, 'PASS');
  const baseline = readFileSync(join(project, '.avpax/release-assurance/baseline.json'), 'utf8');
  const one = result(project, 'verify'); const two = result(project, 'verify', '.');
  assert.equal(one.process.status, 0); assert.equal(two.process.status, 0);
  assert.notEqual(one.value.evidence.path, two.value.evidence.path);
  assert.equal(readFileSync(join(project, '.avpax/release-assurance/baseline.json'), 'utf8'), baseline);
  assert.ok(existsSync(join(project, '.avpax/release-assurance/latest-successful.json')));
});

test('launch UX incomplete init is REVIEW/10 and never marks successful', () => {
  const project = mkdtempSync(join(tmpdir(), 'avpax-launch-review-'));
  const marker = join(project, 'unsafe.js');
  writeFileSync(marker, "Function('return 1')()\n");
  const r = result(project, 'init');
  assert.equal(r.process.status, 10); assert.equal(r.value.outcome, 'REVIEW'); assert.equal(r.value.exitCode, 10);
  assert.equal(existsSync(join(project, '.avpax/release-assurance/latest-successful.json')), false);
  assert.ok(existsSync(join(project, '.avpax/release-assurance/latest-attempt.json')));
});

test('launch UX JSON errors are closed, single-object results', () => {
  const project = mkdtempSync(join(tmpdir(), 'avpax-launch-json-'));
  const r = result(project, 'verify', '--unknown-option', 'x');
  assert.equal(r.process.status, 30); assert.equal(r.value.command, 'verify'); assert.equal(r.value.exitCode, 30);
  assert.equal(Object.keys(r.value).includes('unexpected'), false);
});

test('packed Action bundle is self-contained and copied projects use it', () => {
  const action = join(root, '.github/actions/avpax-release-gate');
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
  const action = join(project, '.github/actions/avpax-release-gate/index.js');
  const actionRun = spawnSync(process.execPath, [action], { cwd: project, encoding: 'utf8', env: { ...process.env, INPUT_TARGET: '.', INPUT_BASELINE: '.avpax/release-assurance/baseline.json', INPUT_POLICY: '.avpax/release-assurance/policy.json', INPUT_OUTPUT: 'release-evidence', GITHUB_OUTPUT: output } });
  assert.equal(actionRun.status, 0, actionRun.stderr);
  assert.match(readFileSync(output, 'utf8'), /verdict=PASS/);
});
