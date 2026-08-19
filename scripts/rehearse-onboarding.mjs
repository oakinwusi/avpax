import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { assertContained, validateActionBindings, validateMachineResult } from './rehearse-onboarding-lib.mjs';

async function main() {
  const tarballArg = process.argv.find((value, index) => index > 1 && value !== '--' && !value.startsWith('--'));
  if (!tarballArg) {
    console.error('usage: npm run rehearse:onboarding -- <exact-tarball>');
    process.exitCode = 30;
    return;
  }
  const tarball = resolve(tarballArg);
  if (!existsSync(tarball) || !tarball.endsWith('.tgz')) {
    console.error('rehearsal input must be an existing .tgz tarball');
    process.exitCode = 30;
    return;
  }
  const temp = mkdtempSync(join(tmpdir(), 'avpax-onboarding-'));
  const actionOutputDir = mkdtempSync(join(tmpdir(), 'avpax-action-output-'));
  const keep = process.env.AVPAX_KEEP_REHEARSAL === '1';
  const packageRoot = join(temp, 'node_modules', '@oakinwusi', 'avpax');
  const cli = join(packageRoot, 'dist', 'src', 'bin.js');
  try {
    writeFileSync(join(temp, 'package.json'), JSON.stringify({ name: 'avpax-onboarding-consumer', version: '1.0.0', provider: 'openai', model: 'gpt-5.6', tools: ['invoice.read'] }, null, 2) + '\n');
    const npmEnv = { ...process.env, npm_config_registry: 'http://127.0.0.1:9', npm_config_offline: 'true', npm_config_cache: join(temp, 'npm-cache') };
    const install = spawnSync('npm', ['install', '--ignore-scripts', '--no-save', '--no-package-lock', '--offline', tarball], { cwd: temp, encoding: 'utf8', env: npmEnv });
    if (install.status !== 0) throw new Error(`offline local tarball install failed: ${install.stderr || install.stdout}`);
    if (!existsSync(cli)) throw new Error('packed CLI was not installed');
    const production = await import(pathToFileURL(join(packageRoot, 'dist/packages/release-core/src/cli.js')).href);
    const run = (args, options = {}) => {
      const result = spawnSync(process.execPath, [cli, ...args], { cwd: temp, encoding: 'utf8', ...options });
      if (result.error) throw result.error;
      return result;
    };
    const json = (args, options = {}) => {
      const result = run([...args, '--format', 'json'], options);
      if (result.status !== 0) throw new Error(`unexpected onboarding exit ${result.status}: ${result.stderr}`);
      let value;
      try { value = JSON.parse(result.stdout); } catch { throw new Error(`malformed JSON result for ${args[0]}`); }
      return validateMachineResult(value, { command: args[0], project: temp, productionValidate: production.validateCliResult });
    };
    const init = json(['init', '.']);
    const baselinePath = join(temp, '.avpax', 'release-check', 'baseline.json');
    const baselineDigest = init.baselineDigest;
    const baselineBytes = readFileSync(baselinePath);
    const approvalKeys = join(actionOutputDir, 'approval-keys');
    json(['keygen', '--output-dir', approvalKeys, '--name', 'approval', '--passphrase', 'rehearsal:test-only']);
    const humanEnv = { ...process.env, CI: '', GITHUB_ACTIONS: '' };
    const approval = json(['approve', '--sign-key', join(approvalKeys, 'approval-private.pem'), '--passphrase', 'rehearsal:test-only', '--accepted-by', 'human:rehearsal-owner', '--confirm', baselineDigest], { env: humanEnv });
    if (approval.baselineTrust !== 'APPROVED') throw new Error('signed approval did not bind the initialized baseline');
    const first = json(['verify']);
    const second = json(['verify', '.']);
    const human = run(['verify', '.', '--format', 'human']);
    if (human.status !== 0 || !human.stderr.includes('Release check PASS')) throw new Error(`human verification failed: ${human.stderr || human.stdout}`);
    if (!first.evidence?.path || first.evidence.path === second.evidence?.path) throw new Error('verification runs were not distinct');
    if (!readFileSync(baselinePath).equals(baselineBytes)) throw new Error('baseline changed during verification');
    const action = join(temp, '.github', 'actions', 'avpax-release-check', 'index.js');
    if (!existsSync(action)) throw new Error('init did not copy the self-contained Action');
    const output = join(actionOutputDir, 'github-output.txt');
    const actionResult = spawnSync(process.execPath, [action], { cwd: temp, encoding: 'utf8', env: { ...process.env, INPUT_TARGET: '.', INPUT_BASELINE: '.avpax/release-check/baseline.json', INPUT_POLICY: '.avpax/release-check/policy.json', INPUT_OUTPUT: 'release-evidence', GITHUB_OUTPUT: output } });
    if (actionResult.status !== 0) throw new Error(`copied Action failed: ${actionResult.stderr || actionResult.stdout}`);
    validateActionBindings(readFileSync(output, 'utf8'), join(temp, 'release-evidence'), temp);
    const actionOutput = readFileSync(output, 'utf8');
    if (!actionOutput.includes('verdict=PASS')) throw new Error('copied Action did not produce PASS');
    const workflow = join(temp, '.github', 'workflows', 'avpax-release-check.yml');
    if (!existsSync(workflow)) throw new Error('init did not copy the self-contained workflow');
    if (baselineDigest !== init.baselineDigest || !readFileSync(baselinePath).equals(baselineBytes)) throw new Error('accepted baseline changed during rehearsal');
    assertContained(temp, first.evidence.path, 'first evidence path');
    assertContained(temp, second.evidence.path, 'second evidence path');
    console.log(JSON.stringify({ package: basename(tarball), project: 'temporary', init: init.outcome, verify: first.outcome, verifyDot: second.outcome, humanVerify: 'PASS', action: 'PASS', baselineDigest, evidenceRunsDistinct: true }, null, 2));
  } finally {
    rmSync(actionOutputDir, { recursive: true, force: true });
    if (!keep) rmSync(temp, { recursive: true, force: true });
    else console.error(`rehearsal retained at ${temp}`);
  }
}

main().catch((error) => {
  console.error(`onboarding rehearsal failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 70;
});
