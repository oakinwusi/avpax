import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, lstatSync, mkdirSync, realpathSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { assertContained, validateMachineResult, validateActionBindings } from './rehearse-onboarding-lib.mjs';
import { assertOwnedWorkspace, cleanupDiagnostic, cleanupOwnedWorkspace, createOwnedWorkspace } from './pilot-workspace.mjs';

const EXIT = { PASS: 0, REVIEW: 10, FAIL: 20, INVALID: 30, INTEGRITY: 40 };
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

function writeOutput(stream, bytes) {
  return new Promise((resolveOutput, rejectOutput) => {
    if (!bytes.length) { resolveOutput(); return; }
    stream.write(bytes, (error) => error ? rejectOutput(error) : resolveOutput());
  });
}

function fail(message, code = 70) {
  const error = new Error(message);
  error.exitCode = code;
  throw error;
}

function command(cli, cwd, args, expected = undefined, env = {}) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', env: { ...process.env, ...env } });
  if (result.error) throw result.error;
  if (expected !== undefined && result.status !== expected) fail(`${args[0]} expected ${expected}, got ${result.status}: ${result.stderr || result.stdout}`);
  return result;
}

function jsonCommand(cli, cwd, args, expected, productionValidate, project = cwd, env = {}) {
  const result = command(cli, cwd, [...args, '--format', 'json'], expected, env);
  let value;
  try { value = JSON.parse(result.stdout); } catch { fail(`${args[0]} did not emit one JSON result`); }
  try {
    return validateMachineResult(value, { command: args[0], project, productionValidate });
  } catch (error) {
    fail(`${args[0]} JSON binding failed (${args.join(' ')}): ${error instanceof Error ? error.message : String(error)}`);
  }
}

function actionRun(action, cwd, target, baseline, policy, output, expected, outputFile) {
  const result = command(action, cwd, [], expected, {
    INPUT_TARGET: target,
    INPUT_BASELINE: baseline,
    INPUT_POLICY: policy,
    INPUT_OUTPUT: output,
    INPUT_REVIEW_BEHAVIOR: 'fail',
    GITHUB_OUTPUT: outputFile,
  });
  const text = readFileSync(outputFile, 'utf8');
  return { result, text };
}

function tamperSignature(source, target) {
  const envelope = JSON.parse(readFileSync(source, 'utf8'));
  const signature = envelope.signatures?.[0]?.sig;
  if (typeof signature !== 'string' || signature.length < 2) fail('signed envelope has no usable signature');
  envelope.signatures[0].sig = `${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}`;
  writeFileSync(target, `${JSON.stringify(envelope)}\n`, { flag: 'wx' });
}

async function main() {
  const tarballArg = process.argv.find((value, index) => index > 1 && value !== '--' && !value.startsWith('--'));
  if (!tarballArg) fail('usage: npm run rehearse:pilot -- <exact-tarball>', EXIT.INVALID);
  const tarball = resolve(tarballArg);
  if (!tarball.endsWith('.tgz') || !existsSync(tarball) || !lstatSync(tarball).isFile()) fail('pilot input must be an existing regular .tgz tarball', EXIT.INVALID);

  const workspaceRecord = process.env.AVPAX_PILOT_WORKSPACE
    ? assertOwnedWorkspace(process.env.AVPAX_PILOT_WORKSPACE, process.env.AVPAX_PILOT_OWNER_MARKER)
    : createOwnedWorkspace();
  const workspace = workspaceRecord.path;
  const supervised = process.env.AVPAX_PILOT_SUPERVISED === '1';
  const keep = process.env.AVPAX_KEEP_REHEARSAL === '1';
  const npmCache = join(workspace, 'empty-npm-cache');
  const projectPath = join(workspace, 'consumer');
  const installEnv = { npm_config_registry: 'http://127.0.0.1:9', npm_config_offline: 'true', npm_config_cache: npmCache };
  mkdirSync(projectPath, { recursive: true });
  // macOS commonly exposes the temporary directory through /var while a
  // child process resolves its cwd through /private/var.  Bind every later
  // path to the same real project root so evidence containment is canonical.
  const project = realpathSync(projectPath);
  writeFileSync(join(project, 'package.json'), '{"name":"avpax-pilot-consumer","version":"1.0.0"}\n');

  let primaryFailed = false;
  try {
    const install = spawnSync('npm', ['install', '--ignore-scripts', '--no-save', '--no-package-lock', '--offline', tarball], { cwd: project, encoding: 'utf8', env: { ...process.env, ...installEnv } });
    if (install.status !== 0) fail(`offline local tarball install failed: ${install.stderr || install.stdout}`);
    const packageRoot = join(project, 'node_modules', '@oakinwusi', 'avpax');
    const cli = join(packageRoot, 'dist', 'src', 'bin.js');
    const action = join(packageRoot, '.github', 'actions', 'avpax-release-check', 'index.js');
    const production = await import(pathToFileURL(join(packageRoot, 'dist/packages/release-core/src/cli.js')).href);
    if (!existsSync(cli) || !existsSync(action)) fail('packed CLI or Action is missing');

    const init = jsonCommand(cli, project, ['init', '.'], 0, production.validateCliResult);
    const baselinePath = join(project, '.avpax', 'release-check', 'baseline.json');
    const baselineBytes = readFileSync(baselinePath);
    const baselineDigest = digest(baselineBytes);
    const policyPath = join(project, '.avpax', 'release-check', 'policy.json');
    const keys = join(workspace, 'keys');
    command(cli, project, ['keygen', '--output-dir', keys, '--name', 'pilot', '--passphrase', 'pilot:test-only', '--format', 'json'], 0);
    const privateKey = join(keys, 'pilot-private.pem');
    if ((lstatSync(privateKey).mode & 0o077) !== 0) fail('private signing key is not owner-only');
    const humanEnv = { CI: '', GITHUB_ACTIONS: '' };
    const approved = jsonCommand(cli, project, ['approve', '--sign-key', privateKey, '--passphrase', 'pilot:test-only', '--accepted-by', 'human:pilot-owner', '--confirm', baselineDigest], 0, production.validateCliResult, project, humanEnv);
    if (approved.baselineTrust !== 'APPROVED') fail('pilot approval did not bind the initialized baseline');
    const first = jsonCommand(cli, project, ['verify'], 0, production.validateCliResult);
    const second = jsonCommand(cli, project, ['verify', '.'], 0, production.validateCliResult);
    if (first.evidence.path === second.evidence.path) fail('repeated verification reused an evidence path');
    const human = command(cli, project, ['verify', '.', '--format', 'human'], 0);
    if (!human.stderr.includes('Release check PASS')) fail('human PASS output was not observed');

    const actionOutput = join(workspace, 'action-pass.txt');
    const actionPass = actionRun(action, project, '.', '.avpax/release-check/baseline.json', '.avpax/release-check/policy.json', '.avpax/pilot-action-pass', 0, actionOutput);
    validateActionBindings(actionPass.text, join(project, '.avpax/pilot-action-pass'), project);

    // Establish the signed offline-verification path before adding the deliberately
    // uncertain and Invoice v2 fixtures.  The signed release must represent the
    // unchanged initialized consumer project and therefore must not include those
    // later pilot scenarios in its bound scan.
    const signedEvidence = join(project, '.avpax/pilot-signed-evidence');
    const signed = jsonCommand(cli, project, ['verify', '.', '--baseline', baselinePath, '--policy', policyPath, '--output', signedEvidence, '--sign-key', privateKey, '--passphrase', 'pilot:test-only'], 0, production.validateCliResult, project);
    const envelope = join(signedEvidence, 'attestation.dsse.json');
    command(cli, project, ['verify-attestation', envelope, '--public-key', join(keys, 'pilot-public.pem'), '--evidence', signedEvidence, '--subject', project, '--format', 'json'], 0);
    const tampered = join(workspace, 'tampered.dsse.json');
    tamperSignature(envelope, tampered);
    command(cli, project, ['verify-attestation', tampered, '--public-key', join(keys, 'pilot-public.pem'), '--evidence', signedEvidence, '--format', 'json'], EXIT.INTEGRITY);
    command(cli, project, ['verify', '.', '--unknown-option'], EXIT.INVALID);

    const uncertain = join(project, 'uncertain-agent');
    cpSync(join(packageRoot, 'fixtures', 'uncertain-agent'), uncertain, { recursive: true });
    const uncertainScan = join(workspace, 'uncertain-scan');
    command(cli, project, ['scan', uncertain, '--output', uncertainScan, '--format', 'json'], 0);
    const uncertainBaseline = join(workspace, 'uncertain-baseline.json');
    command(cli, project, ['baseline', '--from', uncertainScan, '--output', uncertainBaseline, '--accept', 'pilot-uncertain', '--accepted-by', 'rehearsal:test-only', '--format', 'json'], 0);
    const uncertainResult = jsonCommand(cli, project, ['verify', uncertain, '--baseline', uncertainBaseline, '--policy', policyPath, '--output', join(uncertain, '.avpax/pilot-uncertain-evidence')], EXIT.REVIEW, production.validateCliResult, uncertain);
    const actionReviewOutput = join(workspace, 'action-review.txt');
    const actionReview = actionRun(action, project, uncertain, uncertainBaseline, policyPath, join(uncertain, '.avpax/pilot-action-review'), EXIT.REVIEW, actionReviewOutput);
    if (!actionReview.text.includes('verdict=REVIEW')) fail('Action did not preserve REVIEW');
    validateActionBindings(actionReview.text, join(uncertain, '.avpax/pilot-action-review'), uncertain);

    const invoiceV1 = join(project, 'invoice-v1');
    const invoiceV2 = join(project, 'invoice-v2');
    cpSync(join(packageRoot, 'fixtures', 'invoice-agent', 'v1'), invoiceV1, { recursive: true });
    cpSync(join(packageRoot, 'fixtures', 'invoice-agent', 'v2'), invoiceV2, { recursive: true });
    const invoiceScan = join(workspace, 'invoice-v1-scan');
    command(cli, project, ['scan', invoiceV1, '--output', invoiceScan, '--format', 'json'], 0);
    const invoiceBaseline = join(workspace, 'invoice-v1-baseline.json');
    command(cli, project, ['baseline', '--from', invoiceScan, '--output', invoiceBaseline, '--accept', 'pilot-invoice-v1', '--accepted-by', 'rehearsal:test-only', '--format', 'json'], 0);
    const invoiceResult = jsonCommand(cli, project, ['verify', invoiceV2, '--baseline', invoiceBaseline, '--policy', policyPath, '--output', join(invoiceV2, '.avpax/pilot-invoice-v2-evidence')], EXIT.FAIL, production.validateCliResult, invoiceV2);
    const actionFailOutput = join(workspace, 'action-fail.txt');
    const actionFail = actionRun(action, project, invoiceV2, invoiceBaseline, policyPath, join(invoiceV2, '.avpax/pilot-action-fail'), EXIT.FAIL, actionFailOutput);
    if (!actionFail.text.includes('verdict=FAIL')) fail('Action did not preserve FAIL');
    validateActionBindings(actionFail.text, join(invoiceV2, '.avpax/pilot-action-fail'), invoiceV2);

    if (!readFileSync(baselinePath).equals(baselineBytes) || digest(readFileSync(baselinePath)) !== baselineDigest || init.baselineDigest !== baselineDigest) fail('accepted baseline changed during pilot rehearsal');
    assertContained(project, first.evidence.path, 'first evidence path');
    assertContained(project, second.evidence.path, 'second evidence path');
    console.log(JSON.stringify({ package: basename(tarball), install: 'offline-local-tarball', init: init.outcome, pass: first.outcome, review: uncertainResult.outcome, fail: invoiceResult.outcome, action: { pass: 'PASS', review: 'REVIEW', fail: 'FAIL' }, attestation: 'PASS', tamperedAttestationExit: EXIT.INTEGRITY, invalidInputExit: EXIT.INVALID, evidenceRunsDistinct: true, baselineDigest }, null, 2));
  } catch (error) {
    primaryFailed = true;
    throw error;
  } finally {
    if (!keep && !supervised) {
      const cleanup = cleanupOwnedWorkspace(workspaceRecord);
      if (!cleanup.removed) {
        console.error(cleanupDiagnostic(cleanup));
        if (!primaryFailed) process.exitCode = EXIT.INTEGRITY;
      }
    }
    else if (keep) console.error(`pilot rehearsal retained at ${workspace}`);
  }
}

function signalNumber(signal) {
  return { SIGINT: 2, SIGTERM: 15 }[signal] ?? 1;
}

async function supervise(tarball) {
  let workspaceRecord;
  let workspace;
  let worker;
  let stopping = null;
  let killTimer;
  let finalExitCode = 70;
  const terminateWorker = (signal) => {
    if (!worker) return;
    try { process.kill(-worker.pid, signal); } catch { try { worker.kill(signal); } catch {} }
  };
  const forward = (signal) => {
    if (stopping) return;
    stopping = signal;
    terminateWorker(signal);
    killTimer = setTimeout(() => {
      terminateWorker('SIGKILL');
    }, 1000);
    killTimer.unref();
  };
  const onSigint = () => forward('SIGINT');
  const onSigterm = () => forward('SIGTERM');
  process.on('SIGINT', onSigint);
  process.on('SIGTERM', onSigterm);
  try {
    workspaceRecord = createOwnedWorkspace();
    workspace = workspaceRecord.path;
    worker = spawn(process.execPath, [fileURLToPath(import.meta.url), '--worker', tarball], {
      cwd: root,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, AVPAX_PILOT_WORKER: '1', AVPAX_PILOT_SUPERVISED: '1', AVPAX_PILOT_WORKSPACE: workspace, AVPAX_PILOT_OWNER_MARKER: workspaceRecord.marker },
    });
    worker.once('spawn', () => {
      if (stopping) terminateWorker(stopping);
    });
    if (stopping) terminateWorker(stopping);
    const output = [];
    const errors = [];
    worker.stdout.on('data', (chunk) => output.push(chunk));
    worker.stderr.on('data', (chunk) => errors.push(chunk));
    const result = await new Promise((resolveResult) => {
      worker.once('close', (code, signal) => resolveResult({ code, signal }));
    });
    if (killTimer) clearTimeout(killTimer);
    await writeOutput(process.stdout, Buffer.concat(output));
    await writeOutput(process.stderr, Buffer.concat(errors));
    let cleanup = { removed: true };
    if (!process.env.AVPAX_KEEP_REHEARSAL) cleanup = cleanupOwnedWorkspace(workspaceRecord);
    else process.stderr.write(`pilot rehearsal retained at ${workspace}\n`);
    if (!cleanup.removed) process.stderr.write(`${cleanupDiagnostic(cleanup)}\n`);
    finalExitCode = stopping ? 128 + signalNumber(stopping) : (cleanup.removed ? (typeof result.code === 'number' ? result.code : 70) : EXIT.INTEGRITY);
  } catch (error) {
    if (killTimer) clearTimeout(killTimer);
    if (worker && !worker.killed) terminateWorker(stopping ?? 'SIGTERM');
    if (workspaceRecord && !process.env.AVPAX_KEEP_REHEARSAL) {
      const cleanup = cleanupOwnedWorkspace(workspaceRecord);
      if (!cleanup.removed) console.error(cleanupDiagnostic(cleanup));
    }
    console.error(`pilot rehearsal failed: ${error instanceof Error ? error.message : String(error)}`);
    finalExitCode = stopping ? 128 + signalNumber(stopping) : (error?.exitCode ?? 70);
  }
  // This hook is repository-test-only; scripts are excluded from the package.
  // It yields immediately after cleanup so a test can deliver a first signal
  // in that exact phase while the active handlers remain installed.
  if (process.env.AVPAX_TEST_SIGNAL_AFTER_CLEANUP === '1') {
    const latchPath = process.env.AVPAX_TEST_SIGNAL_LATCH;
    if (!latchPath) throw new Error('test signal latch path is required');
    writeFileSync(latchPath, 'cleanup-ready\n', { flag: 'wx', mode: 0o600 });
    const deadline = Date.now() + 3000;
    while (!stopping && Date.now() < deadline) await new Promise((resolveWait) => setTimeout(resolveWait, 5));
    if (!stopping) finalExitCode = 70;
  }
  if (killTimer) clearTimeout(killTimer);
  finalExitCode = stopping ? 128 + signalNumber(stopping) : finalExitCode;
  process.exit(finalExitCode);
}

function resolveTarballArgument() {
  const tarballArg = process.argv.find((value, index) => index > 1 && value !== '--' && !value.startsWith('--'));
  if (!tarballArg) fail('usage: npm run rehearse:pilot -- <exact-tarball>', EXIT.INVALID);
  const tarball = resolve(tarballArg);
  if (!tarball.endsWith('.tgz') || !existsSync(tarball) || !lstatSync(tarball).isFile()) fail('pilot input must be an existing regular .tgz tarball', EXIT.INVALID);
  return tarball;
}

if (process.env.AVPAX_PILOT_WORKER === '1') {
  main().catch((error) => {
    console.error(`pilot rehearsal failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = error?.exitCode ?? 70;
  });
} else {
  try { await supervise(resolveTarballArgument()); }
  catch (error) {
    console.error(`pilot rehearsal failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = error?.exitCode ?? 70;
  }
}
