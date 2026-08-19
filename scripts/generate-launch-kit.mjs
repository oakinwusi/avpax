import { createHash, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cli = join(root, 'dist', 'src', 'bin.js');
const sourceFixtures = join(root, 'fixtures', 'invoice-agent');
const destination = resolve(process.argv[2] ?? join(root, 'artifacts', 'launch', 'invoice-demo'));
const expectedFiles = ['README.md', 'diff-result.json', 'manifest.json', 'transcript.txt', 'v1-result.json', 'v2-result.json'];

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function sameIdentity(a, b) {
  return a && b && a.dev === b.dev && a.ino === b.ino && a.mode === b.mode;
}

function isAllowedSystemAlias(path, real) {
  return (path === '/var' && real === '/private/var') || (path.startsWith('/var/') && real.startsWith('/private/var/'));
}

function lstatOrNull(path, ops = { lstatSync }) {
  try { return ops.lstatSync(path); } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

// Every existing segment is inspected with lstat before this tool creates or publishes anything.
function assertSafeAncestors(path, { allowFinalMissing = true } = {}) {
  const absolute = resolve(path);
  const parent = allowFinalMissing ? dirname(absolute) : absolute;
  const parts = parent.split(sep).filter(Boolean);
  let current = absolute.startsWith(sep) ? sep : '';
  for (const part of parts) {
    current = current === sep ? join(current, part) : join(current, part);
    const info = lstatOrNull(current);
    if (!info) throw new Error(`unsafe missing ancestor: ${current}`);
    if (info.isSymbolicLink() && !isAllowedSystemAlias(current, realpathSync(current))) throw new Error(`symlink ancestor is not allowed: ${current}`);
    if (!info.isDirectory() && !(info.isSymbolicLink() && isAllowedSystemAlias(current, realpathSync(current)))) throw new Error(`non-directory ancestor is not allowed: ${current}`);
  }
  const finalInfo = lstatOrNull(absolute);
  if (finalInfo) {
    if (finalInfo.isSymbolicLink()) throw new Error(`symlink destination is not allowed: ${absolute}`);
    if (!finalInfo.isDirectory()) throw new Error(`destination is not a directory: ${absolute}`);
    const real = realpathSafe(absolute);
    if (resolve(real) !== absolute && !isAllowedSystemAlias(absolute, real)) throw new Error(`destination realpath escapes requested path: ${absolute}`);
  } else if (!allowFinalMissing) {
    throw new Error(`destination is missing: ${absolute}`);
  }
  return finalInfo;
}

function realpathSafe(path) {
  // lstat checks above ensure this call cannot intentionally follow a link in a managed path.
  // Keeping it in one helper makes the containment check auditable and easy to harden per platform.
  return realpathSync(path);
}

function run(args, cwd, expected) {
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, AVPAX_ACCEPTED_BY: undefined },
  });
  if (result.error) throw result.error;
  if (result.status !== expected) throw new Error(`unexpected exit for avpax ${args[0]}: ${result.status}; ${result.stderr}`);
  let parsed;
  try { parsed = JSON.parse(result.stdout); } catch (error) { throw new Error(`avpax ${args[0]} did not emit JSON: ${error.message}`); }
  return parsed;
}

function copyFixture(version, destinationRoot) {
  const source = join(sourceFixtures, version);
  const target = join(destinationRoot, version);
  mkdirSync(target, { recursive: true });
  for (const name of ['avpax.release.yaml', 'package.json']) cpSync(join(source, name), join(target, name));
  return target;
}

function normalizeEvidence(result, label) {
  return { runId: label, path: `release-evidence/${label}`, manifestDigest: result.evidence?.manifestDigest ?? null, attestationPath: null };
}

function normalizeResult(result, label) {
  const normalized = {
    schemaVersion: 1,
    command: result.command,
    outcome: result.outcome,
    exitCode: result.exitCode,
    reasonCodes: result.reasonCodes,
    summary: result.summary,
    nextAction: result.nextAction,
    project: null,
    releaseDigest: result.releaseDigest ?? null,
    baselineDigest: result.baselineDigest ?? null,
    coverage: result.coverage ?? { complete: false, gapCount: 0 },
    changes: result.changes ?? { critical: 0, material: 0, total: 0 },
    evidence: normalizeEvidence(result, label),
  };
  if (result.verdict !== undefined) normalized.verdict = result.verdict;
  return normalized;
}

function normalizeDiff(result, candidateLabel, candidateEvidencePath) {
  const candidateManifest = JSON.parse(readFileSync(join(candidateEvidencePath, 'evidence-manifest.json'), 'utf8'));
  return {
    schemaVersion: 1,
    command: 'diff',
    outcome: 'PASS',
    exitCode: 0,
    reasonCodes: result.reasonCodes,
    summary: result.summary,
    nextAction: 'No action required; use verify for the blocking policy decision.',
    project: null,
    releaseDigest: result.releaseDigest ?? null,
    baselineDigest: null,
    baselineReleaseDigest: result.releaseDigest ?? null,
    coverage: { complete: false, gapCount: 0 },
    changes: result.changes,
    changesDetail: result.changesDetail,
    surfaceChanges: result.surfaceChanges,
    surfaceSummary: result.surfaceSummary,
    data: result.data,
    evidence: { runId: candidateLabel, path: `release-evidence/${candidateLabel}`, manifestDigest: candidateManifest.manifestDigest, attestationPath: null },
  };
}

function changeCounts(changes) {
  if (!Array.isArray(changes)) return changes;
  return { critical: changes.filter((item) => item.critical).length, material: changes.filter((item) => item.material).length, total: changes.length };
}

function normalizedTranscript(v1, diff, v2) {
  const line = (label, result) => [
    `$ avpax ${label}`,
    `exit: ${result.exitCode}`,
    `outcome: ${result.outcome}`,
    `reasonCodes: ${result.reasonCodes.join(', ') || '(none)'}`,
    `releaseDigest: ${result.releaseDigest ?? '(none)'}`,
    `baselineDigest: ${result.baselineDigest ?? '(none)'}`,
    `evidencePath: ${result.evidence.path ?? '(none)'}`,
    `evidenceManifestDigest: ${result.evidence.manifestDigest ?? '(none)'}`,
    `changes: critical=${Array.isArray(result.changes) ? result.changes.filter((x) => x.critical).length : result.changes.critical}, material=${Array.isArray(result.changes) ? result.changes.filter((x) => x.material).length : result.changes.material}`,
  ].join('\n');
  return `${line('verify <invoice-agent-v1> --format json', v1)}\n\n${line('diff --baseline <v1-baseline> --candidate <v2-evidence> --format json', diff)}\ncandidateReleaseDigest: ${v2.releaseDigest}\n\n${line('verify <invoice-agent-v2> --format json', v2)}\n\nThe diff is informational (PASS/0); verify is the policy gate (v2 FAIL/20).\n`;
}

function filesUnder(dir) {
  const files = [];
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) files.push(...walk(path));
      else if (entry.isSymbolicLink()) throw new Error(`generated output contains symlink: ${path}`);
      else files.push(path);
    }
  };
  walk(dir);
  return files;
}

function assertNoSymlinkTree(directory) {
  const info = lstatSync(directory);
  if (info.isSymbolicLink()) throw new Error(`existing launch destination is a symlink: ${directory}`);
  if (!info.isDirectory()) throw new Error(`existing launch destination is not a directory: ${directory}`);
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    const child = lstatSync(path);
    if (child.isSymbolicLink()) throw new Error(`existing launch destination contains symlink: ${path}`);
    if (child.isDirectory()) assertNoSymlinkTree(path);
  }
}

function validateStaged(stage) {
  const validation = spawnSync(process.execPath, [join(root, 'scripts', 'validate-launch-kit.mjs'), stage], { cwd: root, encoding: 'utf8' });
  if (validation.status !== 0) throw new Error(`generated launch kit failed independent validation: ${validation.stderr || validation.stdout}`);
}

export class LaunchPublicationError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'LaunchPublicationError';
    Object.assign(this, details);
  }
}

function safeRemoveOwned(path, expectedIdentity, ops, label) {
  const info = lstatOrNull(path, ops);
  if (!info) return false;
  if (info.isSymbolicLink()) throw new Error(`${label} became a symlink: ${path}`);
  if (expectedIdentity && !sameIdentity(info, expectedIdentity)) throw new Error(`${label} changed ownership: ${path}`);
  ops.rmSync(path, { recursive: true, force: false });
  if (lstatOrNull(path, ops)) throw new Error(`${label} remains after cleanup: ${path}`);
  return true;
}

function verifiedBackup(path, expectedIdentity, ops) {
  try {
    const info = lstatOrNull(path, ops);
    return info && info.isDirectory() && !info.isSymbolicLink() && (!expectedIdentity || sameIdentity(info, expectedIdentity));
  } catch {
    return false;
  }
}

export function publishDirectory(stage, target, injectedFs = {}) {
  const ops = { lstatSync, renameSync, rmSync, ...injectedFs };
  const parentInfo = assertSafeAncestors(target, { allowFinalMissing: true });
  const initial = parentInfo ? { dev: parentInfo.dev, ino: parentInfo.ino, mode: parentInfo.mode } : null;
  const backup = join(dirname(target), `.avpax-launch-kit-backup-${randomBytes(8).toString('hex')}`);
  const stageInfo = lstatOrNull(stage, ops);
  if (!stageInfo || !stageInfo.isDirectory() || stageInfo.isSymbolicLink()) throw new LaunchPublicationError(`unsafe publication stage: ${stage}`);
  let moved = false;
  let backupExists = false;
  let backupIdentity = null;
  let targetPublished = false;
  let primaryError = null;
  const cleanupErrors = [];
  const details = [];
  try {
    const current = lstatOrNull(target, ops);
    if (current && (!current.isDirectory() || current.isSymbolicLink())) throw new Error(`unsafe launch destination: ${target}`);
    if (current && initial && !sameIdentity(current, initial)) throw new Error('launch destination changed during publication');
    if (current) {
      ops.renameSync(target, backup);
      moved = true;
      backupExists = true;
      backupIdentity = lstatOrNull(backup, ops);
      if (!backupIdentity || backupIdentity.isSymbolicLink() || !backupIdentity.isDirectory()) throw new Error(`published backup could not be verified: ${backup}`);
    }
    // Recheck the publication point immediately before the atomic directory rename.
    assertSafeAncestors(target, { allowFinalMissing: true });
    const beforePublish = lstatOrNull(target, ops);
    if (beforePublish) throw new Error('launch destination appeared or changed during publication');
    ops.renameSync(stage, target);
    targetPublished = true;
    if (backupExists) {
      try {
        safeRemoveOwned(backup, backupIdentity, ops, 'launch backup');
        backupExists = false;
      } catch (cleanupError) {
        cleanupErrors.push({ label: 'launch backup cleanup', path: backup, error: cleanupError });
      }
    }
  } catch (error) {
    primaryError = error;
    if (moved && backupExists) {
      const targetNow = lstatOrNull(target, ops);
      if (!targetNow) {
        try {
          if (!verifiedBackup(backup, backupIdentity, ops)) throw new Error(`backup could not be verified at ${backup}`);
          ops.renameSync(backup, target);
          const restored = lstatOrNull(target, ops);
          if (!restored || !sameIdentity(restored, backupIdentity)) throw new Error(`restored target could not be verified at ${target}`);
          backupExists = false;
        } catch (restoreError) {
          if (verifiedBackup(backup, backupIdentity, ops)) details.push(`original launch kit retained at ${backup}`);
          else details.push(`original launch kit could not be verified at ${backup}`);
          details.push(`restore error: ${restoreError.message}`);
        }
      } else if (verifiedBackup(backup, backupIdentity, ops)) {
        details.push(`original launch kit retained at ${backup}`);
      } else {
        details.push(`original launch kit could not be verified at ${backup}`);
      }
    }
  } finally {
    if (lstatOrNull(stage, ops)) {
      try { safeRemoveOwned(stage, stageInfo, ops, 'launch stage'); }
      catch (cleanupError) { cleanupErrors.push({ label: 'launch stage cleanup', path: stage, error: cleanupError }); }
    }
    // A backup is removed only after successful publication. Failed restoration leaves it untouched.
    if (targetPublished && backupExists) {
      if (verifiedBackup(backup, backupIdentity, ops)) details.push(`original launch kit retained at ${backup}`);
      else details.push(`original launch kit could not be verified at ${backup}`);
    }
  }
  if (primaryError || cleanupErrors.length > 0 || details.length > 0) {
    const message = primaryError?.message ?? 'launch kit published but cleanup failed';
    const cleanupDetails = cleanupErrors.map(({ label, path, error }) => `${label} at ${path}: ${error.message}`);
    throw new LaunchPublicationError([message, ...details, ...cleanupDetails].join('; '), {
      primaryError,
      cleanupErrors,
      backupPath: backup,
      backupRetained: details.some((detail) => detail.startsWith('original launch kit retained at ')) && verifiedBackup(backup, backupIdentity, ops),
      targetPublished,
    });
  }
  return { target, backupPath: backup, backupRetained: false, targetPublished: true };
}

async function main() {
  if (!existsSync(cli)) throw new Error('dist/src/bin.js is missing; run npm run build first');
  const cliModule = await import(pathToFileURL(join(root, 'dist', 'packages', 'release-core', 'src', 'cli.js')).href);
  if (typeof cliModule.validateCliResult !== 'function') throw new Error('production CLI result validator is unavailable');
  assertSafeAncestors(destination, { allowFinalMissing: true });
  if (existsSync(destination)) assertNoSymlinkTree(destination);
  const stage = mkdtempSync(join(dirname(destination), '.avpax-launch-kit-stage-'));
  const temporary = mkdtempSync(join(tmpdir(), 'avpax-launch-fixture-'));
  let primaryError = null;
  const cleanupErrors = [];
  try {
    const v1Project = copyFixture('v1', temporary);
    const v2Project = copyFixture('v2', temporary);
    const scanV1 = join(temporary, 'scan-v1');
    const scan = run(['scan', v1Project, '--output', scanV1, '--format', 'json'], temporary, 0);
    const baseline = join(temporary, 'invoice-v1-baseline.json');
    const policy = join(scanV1, 'inputs', 'policy.json');
    const init = run(['baseline', '--from', scanV1, '--output', baseline, '--accept', 'invoice-v1', '--accepted-by', 'demo:test-only', '--format', 'json'], temporary, 0);
    const v1Evidence = join(v1Project, 'release-evidence', 'v1');
    const v2Evidence = join(v2Project, 'release-evidence', 'v2');
    const v1Raw = run(['verify', v1Project, '--baseline', baseline, '--policy', policy, '--output', v1Evidence, '--format', 'json'], temporary, 0);
    const v2Raw = run(['verify', v2Project, '--baseline', baseline, '--policy', policy, '--output', v2Evidence, '--format', 'json'], temporary, 20);
    const diffRaw = run(['diff', '--baseline', baseline, '--candidate', v2Evidence, '--format', 'json'], temporary, 0);
    const v1 = normalizeResult(v1Raw, 'v1');
    const v2 = normalizeResult(v2Raw, 'v2');
    const diff = normalizeDiff(diffRaw, 'v2', v2Evidence);
    cliModule.validateCliResult(v1);
    cliModule.validateCliResult(diff);
    cliModule.validateCliResult(v2);
    const emailFindings = (diff.changes ?? []).filter((change) => change.critical && change.material && change.authority?.action === 'email.send');
    if (init.outcome !== 'SUCCESS' || scan.outcome !== 'PASS' || v1.exitCode !== 0 || diff.exitCode !== 0 || v2.exitCode !== 20 || !v2.reasonCodes.includes('authority.critical-expansion') || emailFindings.length !== 2) throw new Error('Invoice demonstration semantics did not match the frozen contract');
    const transcript = normalizedTranscript(v1, diff, v2);
    const manifest = {
      schemaVersion: 1,
      algorithm: 'sha256',
      generated: 'deterministic',
      artifacts: {},
      semantics: {
        v1: { outcome: v1.outcome, exitCode: v1.exitCode, reasonCodes: v1.reasonCodes, summary: v1.summary, releaseDigest: v1.releaseDigest, evidenceManifestDigest: v1.evidence.manifestDigest, coverage: v1.coverage, changes: changeCounts(v1.changes) },
        diff: { outcome: diff.outcome, exitCode: diff.exitCode, reasonCodes: diff.reasonCodes, summary: diff.summary, releaseDigest: diff.releaseDigest, baselineReleaseDigest: diff.baselineReleaseDigest, candidateReleaseDigest: v2.releaseDigest, evidenceManifestDigest: diff.evidence.manifestDigest, changes: changeCounts(diff.changes), surfaceSummary: diff.surfaceSummary },
        v2: { outcome: v2.outcome, exitCode: v2.exitCode, reasonCodes: v2.reasonCodes, summary: v2.summary, releaseDigest: v2.releaseDigest, evidenceManifestDigest: v2.evidence.manifestDigest, coverage: v2.coverage, changes: changeCounts(v2.changes) },
      },
    };
    const generated = {
      'README.md': readFileSync(join(root, 'artifacts', 'launch', 'invoice-demo', 'README.md'), 'utf8'),
      'transcript.txt': transcript,
      'v1-result.json': `${canonical(v1)}\n`,
      'diff-result.json': `${canonical(diff)}\n`,
      'v2-result.json': `${canonical(v2)}\n`,
    };
    for (const [name, contents] of Object.entries(generated)) {
      const path = join(stage, name);
      writeFileSync(path, contents, { mode: 0o644, flag: 'wx' });
      manifest.artifacts[name] = { sha256: sha256(contents), bytes: Buffer.byteLength(contents) };
    }
    writeFileSync(join(stage, 'manifest.json'), `${canonical(manifest)}\n`, { mode: 0o644, flag: 'wx' });
    const outputFiles = filesUnder(stage).map((path) => relative(stage, path).replaceAll('\\', '/')).sort();
    if (outputFiles.join(',') !== expectedFiles.join(',')) throw new Error('unexpected launch artifact set');
    validateStaged(stage);
    publishDirectory(stage, destination);
    console.log(JSON.stringify({ destination, v1: v1.outcome, diff: diff.outcome, v2: v2.outcome, files: outputFiles }));
  } catch (error) {
    primaryError = error;
  } finally {
    try { rmSync(temporary, { recursive: true, force: true }); }
    catch (cleanupError) { cleanupErrors.push(`fixture cleanup at ${temporary}: ${cleanupError.message}`); }
    const stageInfo = lstatOrNull(stage);
    if (stageInfo) {
      try { safeRemoveOwned(stage, stageInfo, { lstatSync, rmSync }, 'launch stage'); }
      catch (cleanupError) { cleanupErrors.push(`launch stage cleanup at ${stage}: ${cleanupError.message}`); }
    }
  }
  if (primaryError || cleanupErrors.length > 0) {
    const message = primaryError?.message ?? 'launch kit generated but cleanup failed';
    throw new Error([message, ...cleanupErrors].join('; '));
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(`launch kit generation failed: ${error.message}`); process.exitCode = 1; });
}
