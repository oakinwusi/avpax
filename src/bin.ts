#!/usr/bin/env node
import { runCli } from '../packages/release-core/src/cli.js';

runCli(process.argv.slice(2)).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  const code = typeof (error as { exitCode?: unknown })?.exitCode === 'number' ? (error as { exitCode: number }).exitCode : 70;
  const argv = process.argv.slice(2);
  const formatIndex = argv.findIndex((x) => x === '--format' || x.startsWith('--format='));
  const requested = formatIndex >= 0 ? (argv[formatIndex].includes('=') ? argv[formatIndex].split('=', 2)[1] : argv[formatIndex + 1]) : undefined;
  const json = requested === 'json' || (requested === 'auto' && (!process.stdout.isTTY || !!process.env.CI || !!process.env.GITHUB_ACTIONS));
  if (json && !(error as { cliResultEmitted?: boolean })?.cliResultEmitted) process.stdout.write(`${JSON.stringify({ schemaVersion: 1, command: argv[0] ?? 'unknown', outcome: 'ERROR', exitCode: code, reasonCodes: ['cli.error'], summary: message, nextAction: 'Correct the command or input and retry.', project: null, releaseDigest: null, baselineDigest: null, coverage: { complete: false, gapCount: 0 }, changes: { critical: 0, material: 0, total: 0 }, evidence: { runId: null, path: null, manifestDigest: null, attestationPath: null } })}\n`);
  console.error(`avpax: ${message}`);
  process.exitCode = code;
});
