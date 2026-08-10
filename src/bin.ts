#!/usr/bin/env node
import { renderCliError, runCli } from '../packages/release-core/src/cli.js';

runCli(process.argv.slice(2)).catch((error: unknown) => {
  const code = typeof (error as { exitCode?: unknown })?.exitCode === 'number' ? (error as { exitCode: number }).exitCode : 70;
  if (!(error as { cliResultEmitted?: boolean })?.cliResultEmitted) renderCliError(process.argv.slice(2), error);
  else if (error instanceof Error && !(error as { cliResultEmitted?: boolean })?.cliResultEmitted) console.error(`avpax: ${error.message}`);
  process.exitCode = code;
});
