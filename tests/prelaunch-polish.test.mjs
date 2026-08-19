import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertSupportedNpm, assertTagMatchesVersion, assertVersionAvailable } from '../scripts/validate-publish.mjs';
import { validateCliResult } from '../dist/packages/release-core/src/cli.js';
import { safeWriteNoClobber, writeJsonNoClobber } from '../dist/packages/release-core/src/index.js';
import { fixturePath, rewriteFixtureArgs } from './fixture-sandbox.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const cli = join(root, 'dist/src/bin.js');
const localProcessEnv = { ...process.env };
delete localProcessEnv.CI;
delete localProcessEnv.GITHUB_ACTIONS;
const run = (cwd, ...args) => spawnSync(process.execPath, [cli, ...rewriteFixtureArgs(args)], { cwd, encoding: 'utf8', env: localProcessEnv });
const jsonRun = (cwd, ...args) => { const result = run(cwd, ...args, '--format', 'json'); assert.doesNotThrow(() => JSON.parse(result.stdout || '{}')); return { result, value: JSON.parse(result.stdout) }; };

test('init appends a bounded .gitignore block and keeps trust inputs visible', () => {
  const project = mkdtempSync(join(tmpdir(), 'avpax-gitignore-')); const original = Buffer.from('custom-rule\n'); writeFileSync(join(project, '.gitignore'), original); chmodSync(join(project, '.gitignore'), 0o640);
  const first = jsonRun(project, 'init'); assert.equal(first.result.status, 0, first.result.stderr);
  const managed = readFileSync(join(project, '.gitignore')); assert.ok(managed.subarray(0, original.length).equals(original)); assert.equal((managed.toString().match(/AVPax generated state v1/g) ?? []).length, 2); assert.equal(lstatSync(join(project, '.gitignore')).mode & 0o777, 0o640);
  execFileSync('git', ['init', '--quiet', project]);
  for (const ignored of ['.avpax/release-check/runs/x', '.avpax/release-check/latest.json', '.avpax/keys/private.pem', 'release-evidence/x']) assert.equal(spawnSync('git', ['-C', project, 'check-ignore', '-q', '--', ignored]).status, 0, ignored);
  for (const visible of ['avpax.release.yaml', '.avpax/release-check/policy.json', '.avpax/release-check/baseline.json', '.github/actions/avpax-release-check/index.js', '.github/workflows/avpax-release-check.yml']) assert.notEqual(spawnSync('git', ['-C', project, 'check-ignore', '-q', '--', visible]).status, 0, visible);
  const second = jsonRun(project, 'init'); assert.equal(second.result.status, 0); assert.ok(second.value.reasonCodes.includes('init.already-initialized')); assert.equal(readFileSync(join(project, '.gitignore')).toString(), managed.toString());
  const premanaged = mkdtempSync(join(tmpdir(), 'avpax-gitignore-premanaged-')); writeFileSync(join(premanaged, '.gitignore'), managed); const idempotent = jsonRun(premanaged, 'init'); assert.equal(idempotent.result.status, 0); assert.equal(readFileSync(join(premanaged, '.gitignore')).toString(), managed.toString());
});

test('init preserves a no-final-newline .gitignore and rejects malformed or symlink targets', () => {
  const project = mkdtempSync(join(tmpdir(), 'avpax-gitignore-noeof-')); const path = join(project, '.gitignore'); writeFileSync(path, 'custom-rule'); const result = jsonRun(project, 'init'); assert.equal(result.result.status, 0); assert.match(readFileSync(path, 'utf8'), /^custom-rule\n# >>> AVPax/);
  const malformed = mkdtempSync(join(tmpdir(), 'avpax-gitignore-malformed-')); writeFileSync(join(malformed, '.gitignore'), '# >>> AVPax generated state v1 (managed by avpax init) >>>\n'); const malformedResult = jsonRun(malformed, 'init'); assert.equal(malformedResult.result.status, 30); assert.equal(existsSync(join(malformed, 'avpax.release.yaml')), false);
  const target = mkdtempSync(join(tmpdir(), 'avpax-gitignore-target-')); const linkProject = mkdtempSync(join(tmpdir(), 'avpax-gitignore-link-')); symlinkSync(join(target, 'outside.gitignore'), join(linkProject, '.gitignore')); writeFileSync(join(target, 'outside.gitignore'), 'untouched\n'); const linkResult = jsonRun(linkProject, 'init'); assert.equal(linkResult.result.status, 30); assert.equal(readFileSync(join(target, 'outside.gitignore'), 'utf8'), 'untouched\n'); assert.equal(existsSync(join(linkProject, 'avpax.release.yaml')), false);
});

test('init rolls back managed files and .gitignore after a scan failure', () => {
  const project = mkdtempSync(join(tmpdir(), 'avpax-gitignore-rollback-')); writeFileSync(join(project, '.gitignore'), 'keep-me\n'); const fifo = join(project, 'unsupported.pipe'); execFileSync('mkfifo', [fifo]); const result = jsonRun(project, 'init'); assert.equal(result.result.status, 70); assert.equal(readFileSync(join(project, '.gitignore'), 'utf8'), 'keep-me\n'); for (const path of ['avpax.release.yaml', '.avpax/release-check/policy.json', '.avpax/release-check/baseline.json', '.github/actions/avpax-release-check', '.github/workflows/avpax-release-check.yml']) assert.equal(existsSync(join(project, path)), false, path); assert.equal(existsSync(fifo), true);
});

test('human renderer is multiline and JSON remains one validated object', () => {
  const project = mkdtempSync(join(tmpdir(), 'avpax-human-')); const init = run(project, 'init', '--format', 'human'); assert.equal(init.status, 0, init.stderr); assert.equal(init.stdout, ''); assert.match(init.stderr, /AVPax init — SUCCESS \(exit 0\)/); assert.match(init.stderr, /✓ Configuration/); assert.match(init.stderr, /Baseline trust: PROVISIONAL/); assert.match(init.stderr, /Evidence:/);
  const machine = jsonRun(project, 'verify'); assert.equal(machine.result.status, 10); validateCliResult(machine.value); assert.equal(machine.value.baselineTrust, 'PROVISIONAL'); assert.equal(machine.result.stdout.trim().split('\n').filter(Boolean).length > 1, true); assert.equal(machine.result.stderr, '');
});

test('human verify summaries distinguish PASS and FAIL without changing exits', () => {
  const pass = run(root, 'verify', 'fixtures/invoice-agent/v1', '--baseline', '.avpax/release-check/invoice-agent-v1-baseline.json', '--policy', '.avpax/release-check/policy.json', '--format', 'human'); assert.equal(pass.status, 0, pass.stderr); assert.match(pass.stderr, /AVPax verify — PASS/); assert.match(pass.stderr, /✓ Release check PASS; baseline and policy checks passed/);
  const fail = run(root, 'verify', 'fixtures/invoice-agent/v2', '--baseline', '.avpax/release-check/invoice-agent-v1-baseline.json', '--policy', '.avpax/release-check/policy.json', '--format', 'human'); assert.equal(fail.status, 20); assert.match(fail.stderr, /AVPax verify — FAIL/); assert.match(fail.stderr, /✗ Release check FAIL; policy gate blocked/); assert.equal((fail.stderr.match(/avpax: release check/g) ?? []).length, 0);
});

test('copied Action preserves PASS, REVIEW, and FAIL verdicts', () => {
  const invoiceV1 = fixturePath('fixtures/invoice-agent/v1');
  const invoiceV2 = fixturePath('fixtures/invoice-agent/v2');
  const passDir = mkdtempSync(join(tmpdir(), 'avpax-action-pass-')); const passOut = join(passDir, 'github-output'); const pass = spawnSync(process.execPath, [join(root, '.github/actions/avpax-release-check/index.js')], { cwd: root, encoding: 'utf8', env: { ...process.env, INPUT_TARGET: invoiceV1, INPUT_BASELINE: '.avpax/release-check/invoice-agent-v1-baseline.json', INPUT_POLICY: '.avpax/release-check/policy.json', INPUT_OUTPUT: join(passDir, 'evidence'), GITHUB_OUTPUT: passOut } }); assert.equal(pass.status, 0, pass.stderr); assert.match(readFileSync(passOut, 'utf8'), /verdict=PASS/);
  const reviewDir = mkdtempSync(join(tmpdir(), 'avpax-action-review-')); const reviewOut = join(reviewDir, 'github-output'); const review = spawnSync(process.execPath, [join(root, '.github/actions/avpax-release-check/index.js')], { cwd: reviewDir, encoding: 'utf8', env: { ...process.env, INPUT_TARGET: '.', INPUT_BASELINE: join(reviewDir, 'missing.json'), INPUT_OUTPUT: join(reviewDir, 'evidence'), GITHUB_OUTPUT: reviewOut } }); assert.equal(review.status, 10); assert.match(readFileSync(reviewOut, 'utf8'), /verdict=REVIEW/);
  const failDir = mkdtempSync(join(tmpdir(), 'avpax-action-fail-')); const failOut = join(failDir, 'github-output'); const fail = spawnSync(process.execPath, [join(root, '.github/actions/avpax-release-check/index.js')], { cwd: root, encoding: 'utf8', env: { ...process.env, INPUT_TARGET: invoiceV2, INPUT_BASELINE: '.avpax/release-check/invoice-agent-v1-baseline.json', INPUT_POLICY: '.avpax/release-check/policy.json', INPUT_OUTPUT: join(failDir, 'evidence'), GITHUB_OUTPUT: failOut } }); assert.equal(fail.status, 20); assert.match(readFileSync(failOut, 'utf8'), /verdict=FAIL/);
});

test('CI and publish workflows are bounded, pinned, and non-PR publishing', () => {
  const ci = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8'); const publish = readFileSync(join(root, '.github/workflows/publish.yml'), 'utf8');
  assert.match(ci, /pull_request:/); assert.match(ci, /branches: \[main\]/); assert.match(ci, /tags: \['v\*'\]/); assert.match(ci, /actions\/checkout@11bd71901bbe5b1630ceea73d27597364c9af683/); assert.match(ci, /actions\/setup-node@2028fbc5c25fe9cf00d9f06a71cc4710d4507903/); assert.match(ci, /npm ci --ignore-scripts/); assert.match(ci, /npm run package:validate/); assert.match(ci, /actions\/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02/);
  const setupNodeRefs = [...ci.matchAll(/actions\/setup-node@([0-9a-f]+)/g), ...publish.matchAll(/actions\/setup-node@([0-9a-f]+)/g)].map((match) => match[1]); assert.equal(setupNodeRefs.length, 2); setupNodeRefs.forEach((ref) => assert.match(ref, /^[0-9a-f]{40}$/));
  assert.match(publish, /workflow_dispatch:/); assert.doesNotMatch(publish, /pull_request:/); assert.match(publish, /id-token: write/); assert.match(publish, /environment: npm/); assert.match(publish, /node-version: '24'/); assert.match(publish, /npm publish --access public/); assert.doesNotMatch(publish, /NPM_TOKEN|NODE_AUTH_TOKEN/);
});

test('publish guards reject wrong tags, old npm, and existing versions', async () => {
  assert.throws(() => assertTagMatchesVersion('branch', 'main', '0.1.0'));
  for (const version of ['11.4.99', '11.5.0', '11.5.1-beta.1', 'not-a-version']) assert.throws(() => assertSupportedNpm(version));
  for (const version of ['11.5.1', '11.5.2', '12.0.0']) assert.doesNotThrow(() => assertSupportedNpm(version));
  await assert.doesNotReject(() => assertVersionAvailable('@oakinwusi/avpax', '0.1.0', async () => ({ status: 404 })));
  await assert.rejects(() => assertVersionAvailable('@oakinwusi/avpax', '0.1.0', async () => ({ status: 200 })));
  await assert.rejects(() => assertVersionAvailable('@oakinwusi/avpax', '0.1.0', async () => ({ status: 503 })));
});

test('packlist is stable across repeated dry runs and excludes workflows/secrets', () => {
  const env = { ...process.env, npm_config_cache: mkdtempSync(join(tmpdir(), 'avpax-pack-cache-')) }; const one = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--ignore-scripts', '--json'], { cwd: root, encoding: 'utf8', env }))[0]; const two = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--ignore-scripts', '--json'], { cwd: root, encoding: 'utf8', env }))[0];
  assert.deepEqual(one.files, two.files); assert.equal(one.files.some(file => /\.github\/workflows|\.pem$|\.key$|\.tgz$|node_modules/.test(file.path)), false);
});

test('init no-clobber publication preserves concurrent sentinels for every managed target class', () => {
  const rootDir = mkdtempSync(join(tmpdir(), 'avpax-no-clobber-'));
  const targets = [
    ['policy', join(rootDir, '.avpax/release-check/policy.json')],
    ['baseline', join(rootDir, '.avpax/release-check/baseline.json')],
    ['workflow', join(rootDir, '.github/workflows/avpax-release-check.yml')],
    ['action-file', join(rootDir, '.github/actions/avpax-release-check/index.js')],
    ['latest-pointer', join(rootDir, '.avpax/release-check/latest.json')],
    ['gitignore', join(rootDir, '.gitignore')],
  ];
  for (const [label, path] of targets) {
    mkdirSync(dirname(path), { recursive: true });
    const sentinel = `UNMANAGED-${label}\n`;
    writeFileSync(path, sentinel, { flag: 'wx' });
    assert.throws(() => safeWriteNoClobber(path, 'generated\n'), /managed target appeared|EEXIST/);
    assert.equal(readFileSync(path, 'utf8'), sentinel, label);
  }
  const jsonPath = join(rootDir, 'json-target.json'); writeFileSync(jsonPath, 'sentinel\n');
  assert.throws(() => writeJsonNoClobber(jsonPath, { generated: true }), /managed target appeared|EEXIST/);
  assert.equal(readFileSync(jsonPath, 'utf8'), 'sentinel\n');
});

test('existing .gitignore swap fails closed at both transaction boundaries', () => {
  const helper = join(root, 'tests/prelaunch-gitignore-race.cjs');
  const runRace = (mode) => {
    const project = mkdtempSync(join(tmpdir(), `avpax-gitignore-race-${mode}-`));
    const path = join(project, '.gitignore'); const original = Buffer.from('keep-this-rule\n'); const marker = Buffer.from(`CONCURRENT-${mode}\0\xff\n`, 'binary');
    writeFileSync(path, original, { mode: 0o640 }); chmodSync(path, 0o640); writeFileSync(join(project, 'agent.json'), '{"authorities":["invoice.read"]}\n');
    const result = spawnSync(process.execPath, [cli, 'init', '--format', 'json'], { cwd: project, encoding: 'utf8', env: { ...localProcessEnv, NODE_OPTIONS: `--require="${helper}"`, AVPAX_GITIGNORE_RACE_MODE: mode, AVPAX_GITIGNORE_RACE_MARKER_B64: marker.toString('base64') } });
    return { project, path, original, marker, result };
  };
  for (const mode of ['before-rename', 'after-move']) {
    const race = runRace(mode); assert.equal(race.result.status, 40, `${mode}: ${race.result.stderr}`); assert.equal(readFileSync(race.path).equals(race.marker), true, mode); assert.equal(lstatSync(race.path).mode & 0o777, 0o600, mode);
    assert.equal(existsSync(join(race.project, 'avpax.release.yaml')), false, mode);
    const residue = [];
    const visit = (dir) => { for (const name of readdirSync(dir)) { const p = join(dir, name); if (/\.avpax-(?:next|tmp)-/.test(name)) residue.push(p); if (lstatSync(p).isDirectory()) visit(p); } };
    visit(race.project); assert.equal(residue.length, 0, `${mode}: temporary residue`);
    if (mode === 'after-move') { const backups = readdirSync(race.project).filter((name) => name.includes('.avpax-backup-')); assert.equal(backups.length, 1, 'unsafe recovery retains the original rather than deleting it'); assert.equal(readFileSync(join(race.project, backups[0])).equals(race.original), true); }
    else { assert.equal(readdirSync(race.project).some((name) => name.includes('.avpax-backup-')), false); assert.doesNotMatch(race.result.stdout + race.result.stderr, /original \.gitignore retained at/); }
  }
});

test('retained .gitignore recovery path is surfaced in JSON and human errors', () => {
  const helper = join(root, 'tests/prelaunch-gitignore-race.cjs');
  const run = (format) => {
    const project = mkdtempSync(join(tmpdir(), `avpax-gitignore-recovery-${format}-`));
    const path = join(project, '.gitignore'); const original = Buffer.from('recover-this-rule\n'); const marker = Buffer.from('CONCURRENT-RECOVERY\0\xff\n', 'binary');
    writeFileSync(path, original, { mode: 0o640 }); chmodSync(path, 0o640); writeFileSync(join(project, 'unmanaged.txt'), 'keep-me\n');
    const result = spawnSync(process.execPath, [cli, 'init', '--format', format], { cwd: project, encoding: 'utf8', env: { ...localProcessEnv, NODE_OPTIONS: `--require="${helper}"`, AVPAX_GITIGNORE_RACE_MODE: 'after-move', AVPAX_GITIGNORE_RACE_MARKER_B64: marker.toString('base64') } });
    const backups = readdirSync(project).filter((name) => name.includes('.avpax-backup-')); assert.equal(backups.length, 1);
    const backupPath = join(project, backups[0]); assert.equal(readFileSync(path).equals(marker), true); assert.equal(lstatSync(path).mode & 0o777, 0o600); assert.equal(readFileSync(backupPath).equals(original), true); assert.equal(lstatSync(backupPath).mode & 0o777, 0o640); assert.equal(readFileSync(join(project, 'unmanaged.txt'), 'utf8'), 'keep-me\n');
    const output = result.stdout + result.stderr; assert.equal(result.status, 40, output); assert.match(output, new RegExp(backupPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))); assert.match(output, /original \.gitignore retained at/); assert.equal(readdirSync(project).some((name) => /\.avpax-(?:next|tmp)-/.test(name)), false);
    return { result, backupPath };
  };
  const json = run('json'); const parsed = JSON.parse(json.result.stdout); assert.match(parsed.summary, new RegExp(json.backupPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))); assert.match(parsed.nextAction, /Recover the original \.gitignore/);
  const human = run('human'); assert.match(human.result.stderr, /Recover the original \.gitignore|original \.gitignore retained at/);
});

test('subject-bound offline attestation uses the evidence scan scope and detects changes', () => {
  const project = mkdtempSync(join(tmpdir(), 'avpax-subject-attestation-')); writeFileSync(join(project, 'agent.json'), '{"authorities":["invoice.read"]}\n');
  const init = jsonRun(project, 'init'); assert.equal(init.result.status, 0, init.result.stderr);
  const keys = join(mkdtempSync(join(tmpdir(), 'avpax-subject-keys-')), 'keys'); const keygen = jsonRun(project, 'keygen', '--output-dir', keys, '--name', 'subject', '--passphrase', 'subject-pass'); assert.equal(keygen.result.status, 0, keygen.result.stderr);
  const approval = jsonRun(project, 'approve', '--sign-key', join(keys, 'subject-private.pem'), '--passphrase', 'subject-pass', '--accepted-by', 'human:subject-qa', '--confirm', init.value.baselineDigest); assert.equal(approval.result.status, 0, approval.result.stderr);
  const evidence = mkdtempSync(join(tmpdir(), 'avpax-subject-evidence-')); const signed = jsonRun(project, 'verify', '.', '--output', evidence, '--sign-key', join(keys, 'subject-private.pem'), '--passphrase', 'subject-pass'); assert.equal(signed.result.status, 0, signed.result.stderr);
  const envelope = join(evidence, 'attestation.dsse.json'); const pub = join(keys, 'subject-public.pem');
  const valid = jsonRun(project, 'verify-attestation', envelope, '--public-key', pub, '--evidence', evidence, '--subject', project); assert.equal(valid.result.status, 0, valid.result.stderr);
  writeFileSync(join(project, 'agent.json'), '{"authorities":["email.send"]}\n'); const changed = jsonRun(project, 'verify-attestation', envelope, '--public-key', pub, '--evidence', evidence, '--subject', project); assert.equal(changed.result.status, 40);
  const missingConfig = mkdtempSync(join(tmpdir(), 'avpax-subject-missing-config-')); cpSync(evidence, missingConfig, { recursive: true }); rmSync(join(missingConfig, 'inputs/config.json')); const missing = jsonRun(project, 'verify-attestation', join(missingConfig, 'attestation.dsse.json'), '--public-key', pub, '--evidence', missingConfig); assert.equal(missing.result.status, 40);
});
