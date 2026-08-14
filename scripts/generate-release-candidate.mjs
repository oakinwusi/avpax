import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { verifyEvidenceManifest } from '../dist/packages/release-core/src/index.js';
import { spawnFileSync } from './release-subject-util.mjs';
import { assertExactCanonicalSubject } from './release-candidate-lib.mjs';

const temporaryRoot = resolve(tmpdir());
const requested = process.argv[2] ? resolve(process.argv[2]) : null;
const defaultParent = requested ? null : mkdtempSync(join(temporaryRoot, 'avpax-release-candidate-parent-'));
let finalPath = requested ?? join(defaultParent, 'candidate');
let stagePath;
let stageIdentity;
let lockPath;
let lockIdentity;
let packDir;
let scanDir;
let promoted = false;
let signalHandled = false;

function identity(path) {
  const stat = lstatSync(path);
  return { dev: stat.dev, ino: stat.ino, type: stat.isDirectory() ? 'directory' : stat.isFile() ? 'file' : stat.isSymbolicLink() ? 'symlink' : 'other', parent: realpathSync(dirname(path)) };
}

function sameIdentity(left, right) {
  return left && right && left.dev === right.dev && left.ino === right.ino && left.type === right.type && left.parent === right.parent;
}

function assertAbsent(path, label) {
  try { lstatSync(path); throw Object.assign(new Error(`${label} already exists: ${path}`), { exitCode: 30 }); }
  catch (error) { if (error?.code !== 'ENOENT') throw error; }
}

function canonicalParent(path) {
  const parent = dirname(path);
  const segments = [];
  let cursor = resolve(parent);
  while (true) { segments.push(cursor); const next = dirname(cursor); if (next === cursor) break; cursor = next; }
  for (const segment of segments.reverse()) {
    try {
      const segmentStat = lstatSync(segment);
      if (segmentStat.isSymbolicLink() && !['/var', '/private/tmp', '/tmp'].includes(segment)) throw Object.assign(new Error(`candidate path contains unsafe symlink ancestor: ${segment}`), { exitCode: 30 });
    } catch (error) { if (error?.code !== 'ENOENT') throw error; }
  }
  const stat = lstatSync(parent);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw Object.assign(new Error(`candidate parent must be a real directory: ${parent}`), { exitCode: 30 });
  const canonical = realpathSync(parent);
  const canonicalStat = lstatSync(canonical);
  if (!canonicalStat.isDirectory() || canonicalStat.isSymbolicLink()) throw Object.assign(new Error(`candidate parent resolves to an unsafe path: ${canonical}`), { exitCode: 30 });
  return canonical;
}

function reserveFinal(path) {
  path = join(canonicalParent(path), basename(path));
  assertAbsent(path, 'candidate output');
  lockPath = `${path}.avpax-lock`;
  assertAbsent(lockPath, 'candidate reservation');
  mkdirSync(lockPath, { mode: 0o700 });
  lockIdentity = identity(lockPath);
  assertAbsent(path, 'candidate output');
  return path;
}

function safeCleanupOwned(path, owned) {
  if (!path || !owned) return 'not attempted';
  try {
    const current = identity(path);
    if (!sameIdentity(current, owned)) return `refused cleanup of replaced path ${path}`;
    rmSync(path, { recursive: true, force: false });
    return `removed ${path}`;
  } catch (error) {
    if (error?.code === 'ENOENT') return 'already absent';
    return `retained ${path}: ${error instanceof Error ? error.message : String(error)}`;
  }
}

function injectCanonicalMutation(subject) {
  const mutation = process.env.AVPAX_TEST_INJECT_CANONICAL_MUTATION;
  if (!mutation) return;
  const target = join(subject, 'README.md');
  if (mutation === 'extra') {
    mkdirSync(join(subject, '.avpax', 'release-check'), { recursive: true });
    writeFileSync(join(subject, '.avpax', 'release-check', 'injected-extra.txt'), 'injected\n', { mode: 0o600 });
  } else if (mutation === 'ordinary-extra') writeFileSync(join(subject, 'injected-extra.txt'), 'injected\n', { mode: 0o600 });
  else if (mutation === 'missing') unlinkSync(target);
  else if (mutation === 'byte') writeFileSync(target, `${readFileSync(target, 'utf8')}\ninjected\n`);
  else if (mutation === 'mode') chmodSync(target, 0o600);
  else if (mutation === 'symlink') { unlinkSync(target); symlinkSync('package.json', target); }
  else throw new Error(`unknown test-only canonical mutation: ${mutation}`);
}

function replaceStageForTest() {
  if (process.env.AVPAX_TEST_REPLACE_STAGE !== '1' || !stagePath) return;
  const displaced = `${stagePath}.displaced`;
  renameSync(stagePath, displaced);
  mkdirSync(stagePath, { mode: 0o700 });
  writeFileSync(join(stagePath, 'unrelated-sentinel.txt'), 'do not delete\n');
  throw new Error(`test replacement created at staging path; owned copy retained at ${displaced}`);
}

async function pauseForTest() {
  const ms = Number(process.env.AVPAX_TEST_HOLD_BEFORE_PROMOTION_MS || 0);
  if (Number.isFinite(ms) && ms > 0) await new Promise((resolveWait) => setTimeout(resolveWait, Math.min(ms, 5000)));
}

function promote() {
  if (!sameIdentity(identity(lockPath), lockIdentity)) throw new Error(`candidate reservation was replaced: ${lockPath}`);
  if (process.env.AVPAX_TEST_PROMOTION_RACE === '1') {
    try { writeFileSync(finalPath, 'unrelated replacement\n', { flag: 'wx' }); } catch {}
  }
  assertAbsent(finalPath, 'candidate output');
  // Directory rename is atomic. The same-parent exclusive reservation makes
  // cooperating publishers serialize; Node has no portable rename-no-replace
  // primitive, so a hostile non-cooperating creator in the final micro-window
  // remains a documented local-filesystem limitation.
  renameSync(stagePath, finalPath);
  const finalIdentity = identity(finalPath);
  if (!sameIdentity(finalIdentity, stageIdentity)) throw new Error('promoted candidate identity mismatch');
  promoted = true;
}

function handleSignal(signal) {
  if (signalHandled) return;
  signalHandled = true;
  const code = signal === 'SIGTERM' ? 143 : 130;
  safeCleanupOwned(stagePath, stageIdentity);
  safeCleanupOwned(lockPath, lockIdentity);
  if (scanDir) { try { rmSync(scanDir, { recursive: true, force: true }); } catch {} }
  if (packDir) { try { rmSync(packDir, { recursive: true, force: true }); } catch {} }
  process.exit(code);
}

process.on('SIGINT', () => handleSignal('SIGINT'));
process.on('SIGTERM', () => handleSignal('SIGTERM'));

try {
  finalPath = reserveFinal(finalPath);
  stagePath = mkdtempSync(join(dirname(finalPath), `.${basename(finalPath)}.avpax-stage-`), { encoding: 'utf8' });
  stageIdentity = identity(stagePath);

  packDir = mkdtempSync(join(temporaryRoot, 'avpax-release-pack-'));
  const packed = JSON.parse(spawnFileSync('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', packDir], {
    env: { ...process.env, npm_config_cache: join(packDir, 'npm-cache') },
  }))[0];
  const tarball = join(packDir, packed.filename);
  const subject = spawnFileSync(process.execPath, ['scripts/prepare-release-subject.mjs', '--tarball', tarball, '--output', join(stagePath, 'subject')]).trim();
  const metadata = JSON.parse(readFileSync(join(stagePath, 'subject', 'release-subject.json'), 'utf8'));
  const canonical = assertExactCanonicalSubject(subject, metadata, packed.files);

  scanDir = mkdtempSync(join(temporaryRoot, 'avpax-release-scan-'));
  const scanSubject = join(scanDir, 'package');
  spawnFileSync(process.execPath, ['-e', `import { cpSync, mkdirSync } from 'node:fs'; mkdirSync(process.argv[2], { recursive: true }); cpSync(process.argv[1], process.argv[2], { recursive: true, dereference: false, errorOnExist: true });`, subject, scanSubject]);
  mkdirSync(join(stagePath, 'evidence'), { recursive: true, mode: 0o700 });
  const run = spawnSync(process.execPath, ['dist/src/bin.js', 'verify', scanSubject, '--config', 'release/avpax-package.release.json', '--policy', 'release/avpax-package.policy.json', '--output', join(stagePath, 'evidence'), '--format', 'json'], { encoding: 'utf8' });
  if (run.status !== 10) throw new Error(String(run.stderr || run.stdout || `release verification failed with ${run.status}`));
  const evidence = JSON.parse(readFileSync(join(stagePath, 'evidence', 'release-index.json'), 'utf8'));
  if (evidence.releaseDigest !== canonical.release.releaseDigest) throw new Error('scan-copy release digest differs from canonical package subject');
  verifyEvidenceManifest(join(stagePath, 'evidence'), true);

  injectCanonicalMutation(subject);
  assertExactCanonicalSubject(subject, metadata, packed.files);
  replaceStageForTest();
  const review = spawnFileSync(process.execPath, ['scripts/validate-release-subject.mjs', subject]).trim();
  writeFileSync(join(stagePath, 'review.json'), `${review}\n`, { mode: 0o600 });
  writeFileSync(join(stagePath, 'README.txt'), 'Pending human acceptance; no acceptedBy is present.\n');
  assertExactCanonicalSubject(subject, metadata, packed.files);
  if (process.env.AVPAX_TEST_PROMOTION_LATCH) writeFileSync(process.env.AVPAX_TEST_PROMOTION_LATCH, 'before-promotion\n', { flag: 'wx' });
  await pauseForTest();
  promote();
  try { rmSync(lockPath, { recursive: true, force: false }); } catch (error) { console.error(`candidate published; reservation cleanup retained at ${lockPath}: ${error.message}`); }
  console.log(finalPath);
} catch (error) {
  const cleanup = promoted ? 'not needed (candidate already promoted)' : safeCleanupOwned(stagePath, stageIdentity);
  if (lockPath) {
    const lockCleanup = safeCleanupOwned(lockPath, lockIdentity);
    if (lockCleanup.startsWith('retained') || lockCleanup.startsWith('refused')) console.error(lockCleanup);
  }
  const message = error instanceof Error ? error.message : String(error);
  const code = error && typeof error === 'object' && 'exitCode' in error ? Number(error.exitCode) : 70;
  console.error(`release candidate failed: ${message}; staging ${cleanup}`);
  process.exitCode = code || 70;
} finally {
  if (scanDir) { try { rmSync(scanDir, { recursive: true, force: true }); } catch {} }
  if (packDir) { try { rmSync(packDir, { recursive: true, force: true }); } catch {} }
}
