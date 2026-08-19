import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('..', import.meta.url));
const cli = join(root, 'dist/src/bin.js');
const env = { ...process.env };
delete env.CI;
delete env.GITHUB_ACTIONS;
const run = (cwd, ...args) => spawnSync(process.execPath, [cli, ...args, '--format', 'json'], { cwd, encoding: 'utf8', env });
const json = (cwd, ...args) => { const process = run(cwd, ...args); let value; assert.doesNotThrow(() => { value = JSON.parse(process.stdout); }, process.stderr); return { process, value }; };
const absoluteEvidence = (project, value) => isAbsolute(value.evidence.path) ? value.evidence.path : join(project, value.evidence.path);

function project(name) {
  const path = mkdtempSync(join(tmpdir(), `avpax-agent-gate-${name}-`));
  const initialized = json(path, 'init');
  assert.equal(initialized.process.status, 0, initialized.process.stderr);
  return { path, initialized: initialized.value };
}

function approve(fixture, name = 'agent-gate') {
  const keyDir = mkdtempSync(join(tmpdir(), `avpax-agent-gate-keys-${name}-`));
  const passphrase = `${name}-passphrase`;
  assert.equal(json(fixture.path, 'keygen', '--output-dir', keyDir, '--name', name, '--passphrase', passphrase).process.status, 0);
  const result = json(fixture.path, 'approve', '--sign-key', join(keyDir, `${name}-private.pem`), '--passphrase', passphrase, '--accepted-by', 'test:release-owner', '--confirm', fixture.initialized.baselineDigest);
  assert.equal(result.process.status, 0, result.process.stderr);
}

const begin = (fixture, session, agent, role, task, extra = []) => json(fixture.path, 'agent', 'begin', '--session', session, '--agent', agent, '--role', role, '--task', task, ...extra);
const end = (fixture, session, agent, evidence) => json(fixture.path, 'agent', 'end', '--session', session, '--agent', agent, '--evidence', evidence);
const status = (fixture, session) => json(fixture.path, 'agent', 'status', '--session', session);

test('orchestrator-declared agents register, attach current AVPax evidence, and reach PASS', () => {
  const fixture = project('pass');
  approve(fixture, 'pass');
  const planner = begin(fixture, 'implementation-1', 'planner', 'planning', 'Plan the implementation');
  assert.equal(planner.process.status, 0, planner.process.stderr);
  assert.equal(planner.value.agentGate.registered, 1);
  assert.equal(planner.value.agentGate.omissionDetection, 'orchestrator-declared-only');
  const repeated = begin(fixture, 'implementation-1', 'planner', 'planning', 'Plan the implementation');
  assert.equal(repeated.process.status, 0, repeated.process.stderr);
  const coder = begin(fixture, 'implementation-1', 'coder', 'implementation', 'Implement the plan', ['--parent', 'planner']);
  assert.equal(coder.process.status, 0, coder.process.stderr);
  assert.equal(coder.value.agentGate.registered, 2);

  const verified = json(fixture.path, 'verify');
  assert.equal(verified.process.status, 0, verified.process.stderr);
  const evidence = absoluteEvidence(fixture.path, verified.value);
  assert.equal(end(fixture, 'implementation-1', 'coder', evidence).process.status, 0);
  assert.equal(end(fixture, 'implementation-1', 'planner', evidence).process.status, 0);
  const gate = status(fixture, 'implementation-1');
  assert.equal(gate.process.status, 0, gate.process.stderr);
  assert.equal(gate.value.outcome, 'PASS');
  assert.deepEqual({ registered: gate.value.agentGate.registered, active: gate.value.agentGate.active, pass: gate.value.agentGate.pass, review: gate.value.agentGate.review, fail: gate.value.agentGate.fail }, { registered: 2, active: 0, pass: 2, review: 0, fail: 0 });
});

test('agent gate preserves REVIEW and FAIL instead of collapsing outcomes', () => {
  const reviewFixture = project('review');
  assert.equal(begin(reviewFixture, 'review-session', 'reviewer', 'review', 'Review the provisional project').process.status, 0);
  const reviewed = json(reviewFixture.path, 'verify');
  assert.equal(reviewed.process.status, 10);
  const reviewedEnd = end(reviewFixture, 'review-session', 'reviewer', absoluteEvidence(reviewFixture.path, reviewed.value));
  assert.equal(reviewedEnd.process.status, 10);
  assert.equal(reviewedEnd.value.outcome, 'REVIEW');
  assert.equal(status(reviewFixture, 'review-session').process.status, 10);

  const failFixture = project('fail');
  approve(failFixture, 'fail');
  assert.equal(begin(failFixture, 'fail-session', 'coder', 'implementation', 'Add an email capability').process.status, 0);
  writeFileSync(join(failFixture.path, 'agent.json'), '{"provider":"example","tools":["email.send"]}\n');
  const failed = json(failFixture.path, 'verify');
  assert.equal(failed.process.status, 20);
  const failedEnd = end(failFixture, 'fail-session', 'coder', absoluteEvidence(failFixture.path, failed.value));
  assert.equal(failedEnd.process.status, 20);
  assert.equal(failedEnd.value.outcome, 'FAIL');
  const failedStatus = status(failFixture, 'fail-session');
  assert.equal(failedStatus.process.status, 20);
  assert.equal(failedStatus.value.agentGate.fail, 1);
});

test('active, stale, malformed, and parent-invalid agent records fail closed', () => {
  const fixture = project('closed');
  approve(fixture, 'closed');
  assert.equal(status(fixture, 'empty-session').process.status, 10);
  assert.equal(begin(fixture, 'closed-session', 'worker', 'implementation', 'Change the project').process.status, 0);
  assert.equal(status(fixture, 'closed-session').process.status, 10);
  const missingParent = begin(fixture, 'closed-session', 'child', 'testing', 'Test the change', ['--parent', 'missing']);
  assert.equal(missingParent.process.status, 30);

  const verified = json(fixture.path, 'verify');
  assert.equal(verified.process.status, 0, verified.process.stderr);
  const evidence = absoluteEvidence(fixture.path, verified.value);
  writeFileSync(join(fixture.path, 'changed-after-verify.txt'), 'changed\n');
  assert.equal(end(fixture, 'closed-session', 'worker', evidence).process.status, 40);
  const refreshed = json(fixture.path, 'verify');
  assert.equal(refreshed.process.status, 0, refreshed.process.stderr);
  assert.equal(end(fixture, 'closed-session', 'worker', absoluteEvidence(fixture.path, refreshed.value)).process.status, 0);

  const beginPath = join(fixture.path, '.avpax/release-check/runs/agent-gate/closed-session/worker.begin.json');
  const record = JSON.parse(readFileSync(beginPath, 'utf8'));
  record.taskDigest = '0'.repeat(64);
  writeFileSync(beginPath, `${JSON.stringify(record)}\n`);
  assert.equal(status(fixture, 'closed-session').process.status, 40);
});
