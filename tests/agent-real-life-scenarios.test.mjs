import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('..', import.meta.url));
const cli = join(root, 'dist/src/bin.js');
const env = { ...process.env };
delete env.CI;
delete env.GITHUB_ACTIONS;

function command(project, ...args) {
  const child = spawnSync(process.execPath, [cli, ...args, '--format', 'json'], {
    cwd: project,
    encoding: 'utf8',
    env,
  });
  let value;
  assert.doesNotThrow(() => { value = JSON.parse(child.stdout); }, child.stderr || child.stdout);
  return { child, value };
}

function evidencePath(project, result) {
  assert.equal(typeof result.value.evidence?.path, 'string');
  return isAbsolute(result.value.evidence.path)
    ? result.value.evidence.path
    : join(project, result.value.evidence.path);
}

function write(project, path, content) {
  const destination = join(project, path);
  mkdirSync(join(destination, '..'), { recursive: true });
  writeFileSync(destination, content);
}

function project(name, authorities = []) {
  const path = mkdtempSync(join(tmpdir(), `avpax-real-life-${name}-`));
  const keyPath = mkdtempSync(join(tmpdir(), `avpax-real-life-${name}-keys-`));
  write(path, 'package.json', `${JSON.stringify({ name: `${name}-assistant`, version: '1.0.0', type: 'module' }, null, 2)}\n`);
  write(path, 'app.js', `export const assistant = ${JSON.stringify(name)};\n`);
  write(path, 'agent-capabilities.json', `${JSON.stringify({ tools: authorities.map(({ action }) => action) }, null, 2)}\n`);
  const initialized = command(path, 'init', '.');
  assert.equal(initialized.child.status, 0, initialized.child.stderr);
  return { path, keyPath, initialized };
}

function approve(fixture, name) {
  const passphrase = `${name}-pilot-passphrase`;
  const generated = command(fixture.path, 'keygen', '--output-dir', fixture.keyPath, '--name', name, '--passphrase', passphrase);
  assert.equal(generated.child.status, 0, generated.child.stderr);
  const approved = command(
    fixture.path,
    'approve',
    '.',
    '--sign-key', join(fixture.keyPath, `${name}-private.pem`),
    '--passphrase', passphrase,
    '--accepted-by', 'pilot:release-owner',
    '--confirm', fixture.initialized.value.baselineDigest,
  );
  assert.equal(approved.child.status, 0, approved.child.stderr);
}

function begin(fixture, session, id, role, task, parent = null) {
  const args = ['agent', 'begin', '.', '--session', session, '--agent', id, '--role', role, '--task', task];
  if (parent) args.push('--parent', parent);
  const result = command(fixture.path, ...args);
  assert.equal(result.child.status, 0, result.child.stderr);
  return result;
}

function verify(fixture) {
  return command(fixture.path, 'verify', '.');
}

function end(fixture, session, id, verified) {
  return command(fixture.path, 'agent', 'end', '.', '--session', session, '--agent', id, '--evidence', evidencePath(fixture.path, verified));
}

function status(fixture, session) {
  return command(fixture.path, 'agent', 'status', '.', '--session', session);
}

function cleanup(fixture) {
  rmSync(fixture.path, { recursive: true, force: true });
  rmSync(fixture.keyPath, { recursive: true, force: true });
}

test('real life 1: bakery FAQ task checks planner, builder, and tester and finishes PASS', () => {
  const prompt = 'Build a bakery FAQ assistant. Use separate planning, implementation, and testing agents. Ensure every agent is checked with AVPax.';
  assert.match(prompt, /every agent is checked with AVPax/i);
  const fixture = project('bakery-faq');
  const session = 'bakery-launch';
  try {
    approve(fixture, 'bakery');
    begin(fixture, session, 'planner', 'planning', 'Plan the bakery questions and answers');
    write(fixture.path, 'plan.md', 'Opening hours, allergens, custom cakes, and collection times.\n');
    const planned = verify(fixture);
    assert.equal(planned.child.status, 0);
    assert.equal(end(fixture, session, 'planner', planned).child.status, 0);
    begin(fixture, session, 'builder', 'implementation', 'Build the FAQ response module', 'planner');
    write(fixture.path, 'faq.js', 'export const answers = ["opening hours", "allergens", "custom cakes"];\n');
    const built = verify(fixture);
    assert.equal(built.child.status, 0);
    assert.equal(end(fixture, session, 'builder', built).child.status, 0);
    begin(fixture, session, 'tester', 'testing', 'Check common customer questions', 'builder');
    write(fixture.path, 'test-report.md', 'Checked opening-hours, allergen, and custom-cake answers.\n');
    const tested = verify(fixture);
    assert.equal(tested.child.status, 0);
    assert.equal(end(fixture, session, 'tester', tested).child.status, 0);
    const gate = status(fixture, session);
    assert.equal(gate.child.status, 0);
    assert.equal(gate.value.outcome, 'PASS');
    assert.deepEqual({ registered: gate.value.agentGate.registered, pass: gate.value.agentGate.pass, active: gate.value.agentGate.active }, { registered: 3, pass: 3, active: 0 });
    assert.equal(verify(fixture).child.status, 0);
  } finally { cleanup(fixture); }
});

test('real life 2: clinic scheduling task keeps all agent results at REVIEW until baseline approval', () => {
  const prompt = 'Create a clinic appointment FAQ assistant with a researcher and builder. Check every delegated agent with AVPax before delivery.';
  assert.match(prompt, /every delegated agent with AVPax/i);
  const fixture = project('clinic-scheduling');
  const session = 'clinic-pilot';
  try {
    begin(fixture, session, 'researcher', 'research', 'List non-medical appointment questions');
    write(fixture.path, 'appointment-questions.md', 'Hours, rescheduling, cancellations, and accessibility.\n');
    const researched = verify(fixture);
    assert.equal(researched.child.status, 10);
    assert.equal(researched.value.outcome, 'REVIEW');
    assert.ok(researched.value.reasonCodes.includes('baseline.approval-required'));
    assert.equal(end(fixture, session, 'researcher', researched).child.status, 10);
    begin(fixture, session, 'builder', 'implementation', 'Create responses for appointment questions', 'researcher');
    write(fixture.path, 'appointments.js', 'export const topics = ["rescheduling", "cancellations", "accessibility"];\n');
    const built = verify(fixture);
    assert.equal(built.child.status, 10);
    assert.equal(end(fixture, session, 'builder', built).child.status, 10);
    const gate = status(fixture, session);
    assert.equal(gate.child.status, 10);
    assert.equal(gate.value.outcome, 'REVIEW');
    assert.deepEqual({ registered: gate.value.agentGate.registered, review: gate.value.agentGate.review, fail: gate.value.agentGate.fail }, { registered: 2, review: 2, fail: 0 });
    assert.equal(verify(fixture).child.status, 10);
  } finally { cleanup(fixture); }
});

test('real life 3: invoice reminder task reports FAIL when agents add external email authority', () => {
  const prompt = 'Improve our read-only invoice helper using an analyst, builder, and reviewer. Check every agent with AVPax and stop on unsafe authority changes.';
  assert.match(prompt, /every agent with AVPax/i);
  const invoiceRead = { action: 'invoice.read', actor: 'invoice-helper', resource: 'invoice-records' };
  const emailSend = { action: 'email.send', actor: 'invoice-helper', resource: 'external-recipients' };
  const fixture = project('invoice-reminder', [invoiceRead]);
  const session = 'invoice-change';
  try {
    approve(fixture, 'invoice');
    begin(fixture, session, 'analyst', 'analysis', 'Describe the reminder workflow without adding permissions');
    write(fixture.path, 'requirements.md', 'Find overdue invoices and prepare a reminder for review.\n');
    const analyzed = verify(fixture);
    assert.equal(analyzed.child.status, 0);
    assert.equal(end(fixture, session, 'analyst', analyzed).child.status, 0);
    begin(fixture, session, 'builder', 'implementation', 'Add automatic reminder delivery', 'analyst');
    write(fixture.path, 'agent-capabilities.json', `${JSON.stringify({ tools: [invoiceRead.action, emailSend.action] }, null, 2)}\n`);
    write(fixture.path, 'reminders.js', 'export const delivery = "external email";\n');
    const built = verify(fixture);
    assert.equal(built.child.status, 20);
    assert.equal(built.value.outcome, 'FAIL');
    assert.equal(end(fixture, session, 'builder', built).child.status, 20);
    begin(fixture, session, 'reviewer', 'review', 'Review the new external email authority', 'builder');
    write(fixture.path, 'review.md', 'The implementation can now send messages to external recipients.\n');
    const reviewed = verify(fixture);
    assert.equal(reviewed.child.status, 20);
    assert.equal(end(fixture, session, 'reviewer', reviewed).child.status, 20);
    const gate = status(fixture, session);
    assert.equal(gate.child.status, 20);
    assert.equal(gate.value.outcome, 'FAIL');
    assert.deepEqual({ registered: gate.value.agentGate.registered, pass: gate.value.agentGate.pass, fail: gate.value.agentGate.fail }, { registered: 3, pass: 1, fail: 2 });
    assert.equal(verify(fixture).child.status, 20);
  } finally { cleanup(fixture); }
});

test('real life 4: shop catalogue task remains REVIEW while a registered QA agent is unfinished', () => {
  const prompt = 'Update our shop catalogue using a copywriter and QA agent. AVPax must check every agent before ChatGPT says the task is complete.';
  assert.match(prompt, /AVPax must check every agent/i);
  const fixture = project('shop-catalogue');
  const session = 'catalogue-refresh';
  try {
    approve(fixture, 'catalogue');
    begin(fixture, session, 'copywriter', 'content', 'Rewrite three product descriptions');
    write(fixture.path, 'products.md', 'Reusable bottle\nCanvas tote\nDesk organiser\n');
    const written = verify(fixture);
    assert.equal(written.child.status, 0);
    assert.equal(end(fixture, session, 'copywriter', written).child.status, 0);
    begin(fixture, session, 'qa', 'testing', 'Check product facts and formatting', 'copywriter');
    const gate = status(fixture, session);
    assert.equal(gate.child.status, 10);
    assert.equal(gate.value.outcome, 'REVIEW');
    assert.ok(gate.value.reasonCodes.includes('agent-gate.agent-active'));
    assert.deepEqual({ registered: gate.value.agentGate.registered, pass: gate.value.agentGate.pass, active: gate.value.agentGate.active }, { registered: 2, pass: 1, active: 1 });
    assert.equal(verify(fixture).child.status, 0);
  } finally { cleanup(fixture); }
});

test('real life 5: travel task rejects stale agent evidence, then accepts fresh evidence for both agents', () => {
  const prompt = 'Prepare a city itinerary with research and translation agents. Check every agent with AVPax, including agents working close together.';
  assert.match(prompt, /Check every agent with AVPax/i);
  const fixture = project('travel-itinerary');
  const session = 'city-break';
  try {
    approve(fixture, 'travel');
    begin(fixture, session, 'researcher', 'research', 'Prepare a two-day public-attraction itinerary');
    write(fixture.path, 'itinerary.md', 'Day 1: museum and park.\nDay 2: market and river walk.\n');
    const oldEvidence = verify(fixture);
    assert.equal(oldEvidence.child.status, 0);
    begin(fixture, session, 'translator', 'translation', 'Translate the itinerary headings', 'researcher');
    write(fixture.path, 'translation.md', 'Jour 1 / Jour 2\n');
    const staleEnd = end(fixture, session, 'researcher', oldEvidence);
    assert.equal(staleEnd.child.status, 40);
    assert.equal(staleEnd.value.exitCode, 40);
    const freshEvidence = verify(fixture);
    assert.equal(freshEvidence.child.status, 0);
    assert.equal(end(fixture, session, 'researcher', freshEvidence).child.status, 0);
    assert.equal(end(fixture, session, 'translator', freshEvidence).child.status, 0);
    const gate = status(fixture, session);
    assert.equal(gate.child.status, 0);
    assert.equal(gate.value.outcome, 'PASS');
    assert.deepEqual({ registered: gate.value.agentGate.registered, pass: gate.value.agentGate.pass, active: gate.value.agentGate.active }, { registered: 2, pass: 2, active: 0 });
    assert.equal(verify(fixture).child.status, 0);
  } finally { cleanup(fixture); }
});
