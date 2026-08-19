import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, existsSync, lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { verifyEvidenceManifest } from '../dist/packages/release-core/src/index.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const cli = join(root, 'dist/src/bin.js');
const localEnv = { ...process.env };
delete localEnv.CI;
delete localEnv.GITHUB_ACTIONS;
const run = (cwd, ...args) => spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', env: localEnv });
const json = (cwd, ...args) => {
  const process = run(cwd, ...args, '--format', 'json');
  assert.doesNotThrow(() => JSON.parse(process.stdout || '{}'), process.stderr);
  return { process, value: JSON.parse(process.stdout) };
};
const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const evidencePath = (project, path) => isAbsolute(path) ? path : join(project, path);
const approvalPaths = (project) => ({
  baseline: join(project, '.avpax/release-check/baseline.json'),
  requirement: join(project, '.avpax/release-check/baseline-approval-required.json'),
  approval: join(project, '.avpax/release-check/baseline.approval.dsse.json'),
  trusted: join(project, '.avpax/release-check/trusted-approver.pem'),
});

function initialize(name = 'approval') {
  const project = mkdtempSync(join(tmpdir(), `avpax-${name}-project-`));
  writeFileSync(join(project, 'agent.json'), '{"provider":"openai","tools":["invoice.read"]}\n');
  const initialized = json(project, 'init');
  assert.equal(initialized.process.status, 0, initialized.process.stderr);
  return { project, initialized: initialized.value, ...approvalPaths(project) };
}

function createApprover(project, name = 'human') {
  const keyDir = join(mkdtempSync(join(tmpdir(), `avpax-${name}-keys-`)), 'keys');
  const passphrase = `${name}-test-passphrase`;
  const keygen = json(project, 'keygen', '--output-dir', keyDir, '--name', name, '--passphrase', passphrase);
  assert.equal(keygen.process.status, 0, keygen.process.stderr);
  const privateKey = join(keyDir, `${name}-private.pem`);
  const publicKey = join(keyDir, `${name}-public.pem`);
  assert.equal(lstatSync(privateKey).mode & 0o777, 0o600);
  return { keyDir, privateKey, publicKey, passphrase };
}

function approve(fixture, approver, extra = []) {
  return json(fixture.project, 'approve', '--sign-key', approver.privateKey, '--passphrase', approver.passphrase, '--accepted-by', 'human:release-owner', '--confirm', sha256(fixture.baseline), ...extra);
}

test('init is provisional and idempotent; exact trusted-key approval opens PASS', () => {
  const fixture = initialize('approval-lifecycle');
  const baseline = JSON.parse(readFileSync(fixture.baseline, 'utf8'));
  assert.equal(fixture.initialized.outcome, 'SUCCESS');
  assert.equal(fixture.initialized.baselineTrust, 'PROVISIONAL');
  assert.equal(baseline.trustMode, 'signed-approval-v1');
  assert.equal(existsSync(fixture.requirement), true);
  assert.equal(existsSync(fixture.approval), false);
  assert.equal(existsSync(fixture.trusted), false);

  const tracked = [
    'avpax.release.yaml', '.gitignore',
    '.avpax/release-check/policy.json', '.avpax/release-check/baseline.json',
    '.avpax/release-check/baseline-approval-required.json',
    '.github/actions/avpax-release-check/index.js', '.github/workflows/avpax-release-check.yml',
  ];
  const before = new Map(tracked.map((path) => [path, readFileSync(join(fixture.project, path))]));
  const repeated = json(fixture.project, 'init');
  assert.equal(repeated.process.status, 0, repeated.process.stderr);
  assert.ok(repeated.value.reasonCodes.includes('init.already-initialized'));
  for (const [path, bytes] of before) assert.equal(readFileSync(join(fixture.project, path)).equals(bytes), true, path);

  const provisional = json(fixture.project, 'verify');
  assert.equal(provisional.process.status, 10);
  assert.equal(provisional.value.outcome, 'REVIEW');
  assert.equal(provisional.value.baselineTrust, 'PROVISIONAL');
  assert.equal(provisional.value.approvalMode, null);
  assert.equal(provisional.value.identityProof, null);
  assert.equal(provisional.value.humanPresenceVerified, null);
  assert.ok(provisional.value.reasonCodes.includes('baseline.approval-required'));
  const provisionalEvidence = evidencePath(fixture.project, provisional.value.evidence.path);
  const provisionalDecision = JSON.parse(readFileSync(join(provisionalEvidence, 'decision.json'), 'utf8'));
  assert.equal(provisionalDecision.baselineTrust, 'PROVISIONAL');
  assert.equal(provisionalDecision.baselineApprovalDigest, null);
  assert.equal(provisionalDecision.baselineApprovalMode, null);
  assert.equal(provisionalDecision.baselineApprovalIdentityProof, null);
  assert.equal(provisionalDecision.baselineApprovalHumanPresenceVerified, null);
  assert.equal(existsSync(join(provisionalEvidence, 'inputs/baseline-approval.dsse.json')), false);
  assert.equal(existsSync(join(fixture.project, '.avpax/release-check/latest-successful.json')), false);

  const approver = createApprover(fixture.project);
  const wrongDigest = json(fixture.project, 'approve', '--sign-key', approver.privateKey, '--passphrase', approver.passphrase, '--accepted-by', 'human:release-owner', '--confirm', '0'.repeat(64));
  assert.equal(wrongDigest.process.status, 40);
  assert.equal(existsSync(fixture.approval), false);
  const approved = approve(fixture, approver);
  assert.equal(approved.process.status, 0, approved.process.stderr);
  assert.equal(approved.value.baselineTrust, 'APPROVED');
  assert.equal(approved.value.acceptedBy, 'human:release-owner');
  assert.equal(approved.value.approvalMode, 'noninteractive-explicit');
  assert.equal(approved.value.identityProof, 'key-possession-only');
  assert.equal(approved.value.humanPresenceVerified, false);
  assert.equal(existsSync(fixture.approval), true);
  assert.equal(existsSync(fixture.trusted), true);

  const approvalEnvelope = JSON.parse(readFileSync(fixture.approval, 'utf8'));
  const approvalPayload = JSON.parse(Buffer.from(approvalEnvelope.payload, 'base64').toString('utf8'));
  assert.equal(approvalPayload.acceptedBy, 'human:release-owner');
  assert.equal(approvalPayload.approvalMode, 'noninteractive-explicit');
  assert.equal(approvalPayload.identityProof, 'key-possession-only');
  assert.equal(approvalPayload.humanPresenceVerified, false);

  const approvalBytes = readFileSync(fixture.approval);
  const repeatApproval = json(fixture.project, 'approve');
  assert.equal(repeatApproval.process.status, 0, repeatApproval.process.stderr);
  assert.ok(repeatApproval.value.reasonCodes.includes('baseline.already-approved'));
  assert.equal(readFileSync(fixture.approval).equals(approvalBytes), true);

  const verified = json(fixture.project, 'verify');
  assert.equal(verified.process.status, 0, verified.process.stderr);
  assert.equal(verified.value.outcome, 'PASS');
  assert.equal(verified.value.baselineTrust, 'APPROVED');
  assert.equal(verified.value.approvalDigest, sha256(fixture.approval));
  assert.equal(verified.value.approvalMode, 'noninteractive-explicit');
  assert.equal(verified.value.identityProof, 'key-possession-only');
  assert.equal(verified.value.humanPresenceVerified, false);
  const verifiedEvidence = evidencePath(fixture.project, verified.value.evidence.path);
  const evidenceApproval = join(verifiedEvidence, 'inputs/baseline-approval.dsse.json');
  assert.equal(readFileSync(evidenceApproval).equals(readFileSync(fixture.approval)), true);
  const decision = JSON.parse(readFileSync(join(verifiedEvidence, 'decision.json'), 'utf8'));
  assert.equal(decision.baselineTrust, 'APPROVED');
  assert.equal(decision.baselineApprovalDigest, sha256(evidenceApproval));
  assert.equal(decision.baselineApprovalKeyId, approved.value.approverKeyId);
  assert.equal(decision.baselineApprovalAcceptedBy, 'human:release-owner');
  assert.equal(decision.baselineApprovalMode, 'noninteractive-explicit');
  assert.equal(decision.baselineApprovalIdentityProof, 'key-possession-only');
  assert.equal(decision.baselineApprovalHumanPresenceVerified, false);
  assert.doesNotThrow(() => verifyEvidenceManifest(verifiedEvidence, true));
  assert.equal(existsSync(join(fixture.project, '.avpax/release-check/latest-successful.json')), true);
});

test('approval and trust tampering fail closed, including attempted supersession', () => {
  const tampered = initialize('approval-tamper');
  const approver = createApprover(tampered.project, 'primary');
  assert.equal(approve(tampered, approver).process.status, 0);
  const envelope = JSON.parse(readFileSync(tampered.approval, 'utf8'));
  envelope.signatures[0].sig = `${envelope.signatures[0].sig[0] === 'A' ? 'B' : 'A'}${envelope.signatures[0].sig.slice(1)}`;
  writeFileSync(tampered.approval, `${JSON.stringify(envelope)}\n`);
  assert.equal(json(tampered.project, 'verify').process.status, 40);
  const supersedeTamper = approve(tampered, approver, ['--supersede', sha256(tampered.approval)]);
  assert.equal(supersedeTamper.process.status, 40);

  const replacedTrust = initialize('approval-key-replacement');
  const trustedApprover = createApprover(replacedTrust.project, 'trusted');
  assert.equal(approve(replacedTrust, trustedApprover).process.status, 0);
  const other = createApprover(replacedTrust.project, 'other');
  writeFileSync(replacedTrust.trusted, readFileSync(other.publicKey));
  chmodSync(replacedTrust.trusted, 0o644);
  assert.equal(json(replacedTrust.project, 'verify').process.status, 40);

  const missingRequirement = initialize('approval-marker-removal');
  const originalBaselineDigest = sha256(missingRequirement.baseline);
  rmSync(missingRequirement.requirement);
  const downgraded = json(missingRequirement.project, 'verify');
  assert.equal(downgraded.process.status, 10);
  assert.equal(downgraded.value.baselineTrust, 'PROVISIONAL');
  assert.ok(downgraded.value.reasonCodes.includes('baseline.approval-required'));
  const replacementScan = join(mkdtempSync(join(tmpdir(), 'avpax-marker-removal-scan-')), 'evidence');
  assert.equal(json(missingRequirement.project, 'scan', '.', '--output', replacementScan).process.status, 0);
  const replacement = json(missingRequirement.project, 'baseline', '--from', replacementScan, '--output', missingRequirement.baseline, '--accept', 'replacement-after-marker-removal', '--accepted-by', 'agent:proposer', '--supersede', originalBaselineDigest);
  assert.equal(replacement.process.status, 0, replacement.process.stderr);
  assert.equal(replacement.value.baselineTrust, 'PROVISIONAL');
  assert.equal(JSON.parse(readFileSync(missingRequirement.baseline, 'utf8')).trustMode, 'signed-approval-v1');
});

test('a replacement baseline makes approval stale until explicitly chained reapproval', () => {
  const fixture = initialize('approval-supersede');
  const approver = createApprover(fixture.project, 'supersede');
  const firstApproval = approve(fixture, approver);
  assert.equal(firstApproval.process.status, 0, firstApproval.process.stderr);
  const oldBaselineDigest = sha256(fixture.baseline);
  const oldApprovalDigest = sha256(fixture.approval);

  const scan = join(mkdtempSync(join(tmpdir(), 'avpax-rebaseline-scan-')), 'evidence');
  assert.equal(json(fixture.project, 'scan', '.', '--output', scan).process.status, 0);
  const replacement = json(fixture.project, 'baseline', '--from', scan, '--output', fixture.baseline, '--accept', 'reviewed-replacement', '--accepted-by', 'human:baseline-proposer', '--supersede', oldBaselineDigest);
  assert.equal(replacement.process.status, 0, replacement.process.stderr);
  assert.equal(replacement.value.baselineTrust, 'PROVISIONAL');
  assert.notEqual(replacement.value.baselineDigest, oldBaselineDigest);
  assert.equal(JSON.parse(readFileSync(fixture.baseline, 'utf8')).trustMode, 'signed-approval-v1');

  const stale = json(fixture.project, 'verify');
  assert.equal(stale.process.status, 10);
  assert.equal(stale.value.baselineTrust, 'PROVISIONAL');
  assert.ok(stale.value.reasonCodes.includes('baseline.approval-stale'));
  const implicitReplacement = approve(fixture, approver);
  assert.equal(implicitReplacement.process.status, 30);
  const wrongChain = approve(fixture, approver, ['--supersede', '0'.repeat(64)]);
  assert.equal(wrongChain.process.status, 40);
  const chained = approve(fixture, approver, ['--supersede', oldApprovalDigest]);
  assert.equal(chained.process.status, 0, chained.process.stderr);
  const payload = JSON.parse(Buffer.from(JSON.parse(readFileSync(fixture.approval, 'utf8')).payload, 'base64').toString('utf8'));
  assert.equal(payload.supersedesApprovalDigest, oldApprovalDigest);
  assert.equal(json(fixture.project, 'verify').process.status, 0);
});

test('legacy baselines remain compatible but are clearly identified as legacy asserted', () => {
  const legacyProject = join(mkdtempSync(join(tmpdir(), 'avpax-legacy-project-')), 'project');
  cpSync(join(root, 'fixtures/invoice-agent/v1'), legacyProject, { recursive: true });
  const legacy = json(legacyProject, 'verify', '.', '--baseline', join(root, '.avpax/release-check/invoice-agent-v1-baseline.json'), '--policy', join(root, '.avpax/release-check/policy.json'), '--output', join(mkdtempSync(join(tmpdir(), 'avpax-legacy-evidence-')), 'evidence'));
  assert.equal(legacy.process.status, 0, legacy.process.stderr);
  assert.equal(legacy.value.outcome, 'PASS');
  assert.equal(legacy.value.baselineTrust, 'LEGACY_ASSERTED');
  assert.equal(legacy.value.approvalDigest, null);
});

test('init cannot claim approval and CI cannot use the approval command', () => {
  const project = mkdtempSync(join(tmpdir(), 'avpax-agent-init-'));
  assert.equal(json(project, 'init', '--accepted-by', 'human:pretend').process.status, 30);
  const initialized = json(project, 'init');
  assert.equal(initialized.process.status, 0, initialized.process.stderr);
  const ci = spawnSync(process.execPath, [cli, 'approve', '--accepted-by', 'agent:ci', '--confirm', initialized.value.baselineDigest, '--passphrase', 'unavailable', '--format', 'json'], { cwd: project, encoding: 'utf8', env: { ...localEnv, CI: '1' } });
  assert.equal(ci.status, 30);
  assert.equal(existsSync(approvalPaths(project).approval), false);
});
