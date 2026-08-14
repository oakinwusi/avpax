import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { runCli } from './bundle/cli.js';

// Always execute the committed dependency-free bundle. This keeps a clean
// checkout, a copied Action, and the published package on one code path.
const input = (name, fallback = '') => { const key = name.toUpperCase(); return process.env[`INPUT_${key}`] ?? process.env[`INPUT_${key.replace(/-/g, '_')}`] ?? fallback; };
const output = input('output', 'release-evidence');
const requestedTarget = input('target', 'fixtures/invoice-agent/v1');
const requestedBaseline = input('baseline', '.avpax/release-check/invoice-agent-v1-baseline.json');
const config = input('config');
const target = requestedTarget;
const baseline = requestedTarget === 'fixtures/invoice-agent/v1' && requestedBaseline === '.avpax/release-check/baseline.json'
  ? '.avpax/release-check/invoice-agent-v1-baseline.json'
  : requestedBaseline;
const args = ['verify', target, '--baseline', baseline, ...(config ? ['--config', config] : []), ...(input('policy') ? ['--policy', input('policy')] : []), ...(input('signing-key') ? ['--sign-key', input('signing-key'), '--passphrase', input('passphrase')] : []), '--output', output];
runCli(args).then(() => emit('PASS')).catch((error) => {
  const code = error?.exitCode ?? 70; const verdict = code === 10 ? 'REVIEW' : code === 20 ? 'FAIL' : 'ERROR';
  if (verdict === 'REVIEW' && input('review-behavior', 'fail') === 'warn') { emit(verdict); return; }
  emit(verdict); console.error(error?.message ?? error); process.exitCode = code;
});
function emit(verdict) {
  let release = ''; let evidence = ''; const attestation = existsSync(`${output}/attestation.dsse.json`) ? `${output}/attestation.dsse.json` : '';
  try { if (existsSync(`${output}/release-index.json`)) release = JSON.parse(readFileSync(`${output}/release-index.json`, 'utf8')).releaseDigest ?? ''; if (existsSync(`${output}/evidence-manifest.json`)) evidence = JSON.parse(readFileSync(`${output}/evidence-manifest.json`, 'utf8')).manifestDigest ?? ''; } catch { /* best-effort output only */ }
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `verdict=${verdict}\nrelease-digest=${release}\nevidence-digest=${evidence}\nattestation-path=${attestation}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## AVPax release check\n\n- Verdict: **${verdict}**\n- Release digest: \`${release}\`\n- Evidence manifest: \`${evidence}\`\n`);
}
