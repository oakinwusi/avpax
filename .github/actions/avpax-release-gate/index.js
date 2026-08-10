import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Clean checkouts use the built core; copied Actions fall back to the
// dependency-free committed bundle. Both paths expose the same CLI contract.
const here = dirname(fileURLToPath(import.meta.url));
const corePath = resolve(here, '../../../dist/packages/release-core/src/cli.js');
const { runCli } = await import(existsSync(corePath) ? pathToFileURL(corePath).href : './bundle/cli.js');

const input = (name, fallback = '') => { const key = name.toUpperCase(); return process.env[`INPUT_${key}`] ?? process.env[`INPUT_${key.replace(/-/g, '_')}`] ?? fallback; };
const output = input('output', 'release-evidence');
const selfRepository = existsSync(resolve(here, '../../../packages/release-core/src/index.ts')) && existsSync(resolve(here, '../../../fixtures/invoice-agent/v1'));
const requestedTarget = input('target', 'fixtures/invoice-agent/v1');
const requestedBaseline = input('baseline', '.avpax/release-assurance/invoice-agent-v1-baseline.json');
// The checked-in demonstration must exercise an intentional fixture, never the gate's own source.
const target = selfRepository && requestedTarget === '.' ? 'fixtures/invoice-agent/v1' : requestedTarget;
const baseline = selfRepository && requestedBaseline === '.avpax/release-assurance/baseline.json' ? '.avpax/release-assurance/invoice-agent-v1-baseline.json' : requestedBaseline;
const args = ['verify', target, '--baseline', baseline, ...(input('policy') ? ['--policy', input('policy')] : []), ...(input('signing-key') ? ['--sign-key', input('signing-key'), '--passphrase', input('passphrase')] : []), '--output', output];
runCli(args).then(() => emit('PASS')).catch((error) => {
  const code = error?.exitCode ?? 70; const verdict = code === 10 ? 'REVIEW' : code === 20 ? 'FAIL' : 'ERROR';
  if (verdict === 'REVIEW' && input('review-behavior', 'fail') === 'warn') { emit(verdict); return; }
  emit(verdict); console.error(error?.message ?? error); process.exitCode = code;
});
function emit(verdict) {
  let release = ''; let evidence = ''; const attestation = existsSync(`${output}/attestation.dsse.json`) ? `${output}/attestation.dsse.json` : '';
  try { if (existsSync(`${output}/release-index.json`)) release = JSON.parse(readFileSync(`${output}/release-index.json`, 'utf8')).releaseDigest ?? ''; if (existsSync(`${output}/evidence-manifest.json`)) evidence = JSON.parse(readFileSync(`${output}/evidence-manifest.json`, 'utf8')).manifestDigest ?? ''; } catch { /* best-effort output only */ }
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `verdict=${verdict}\nrelease-digest=${release}\nevidence-digest=${evidence}\nattestation-path=${attestation}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## AVPax release gate\n\n- Verdict: **${verdict}**\n- Release digest: \`${release}\`\n- Evidence manifest: \`${evidence}\`\n`);
}
