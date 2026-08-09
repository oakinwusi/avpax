import { runCli } from '../../release-core/src/cli.js';
import { readFileSync, appendFileSync, existsSync } from 'node:fs';

const input = (name: string, fallback = '') => process.env[`INPUT_${name.toUpperCase()}`] ?? process.env[`INPUT_${name.toUpperCase().replace(/_/g, '-')}`] ?? fallback;
const output = input('output', 'release-evidence');
const target = input('target', 'fixtures/invoice-agent/v1');
const baseline = input('baseline', '.avpax/release-assurance/invoice-agent-v1-baseline.json');
runCli(['verify', target, '--baseline', baseline, ...(input('policy') ? ['--policy', input('policy')] : []), ...(input('signing-key') ? ['--sign-key', input('signing-key'), '--passphrase', input('passphrase')] : []), '--output', output])
  .then(() => emit('PASS'))
  .catch((error: any) => {
    const code = error?.exitCode ?? 70; const verdict = code === 10 ? 'REVIEW' : code === 20 ? 'FAIL' : 'ERROR';
    if (verdict === 'REVIEW' && input('review-behavior', 'fail') === 'warn') { emit(verdict); return; }
    emit(verdict); console.error(error?.message ?? error); process.exitCode = code;
  });
function emit(verdict: string): void {
  let release = ''; let evidence = ''; const attestation = existsSync(`${output}/attestation.dsse.json`) ? `${output}/attestation.dsse.json` : '';
  try { if (existsSync(`${output}/release-index.json`)) release = JSON.parse(readFileSync(`${output}/release-index.json`, 'utf8')).releaseDigest ?? ''; if (existsSync(`${output}/evidence-manifest.json`)) evidence = JSON.parse(readFileSync(`${output}/evidence-manifest.json`, 'utf8')).manifestDigest ?? ''; } catch { /* output is best effort */ }
  const outputFile = process.env.GITHUB_OUTPUT; if (outputFile) appendFileSync(outputFile, `verdict=${verdict}\nrelease-digest=${release}\nevidence-digest=${evidence}\nattestation-path=${attestation}\n`);
  const summary = process.env.GITHUB_STEP_SUMMARY; if (summary) appendFileSync(summary, `## AVPax release gate\n\n- Verdict: **${verdict}**\n- Release digest: \`${release}\`\n- Evidence manifest: \`${evidence}\`\n`);
}
