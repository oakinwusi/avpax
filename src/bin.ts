#!/usr/bin/env node
import { runCli } from '../packages/release-core/src/cli.js';

runCli(process.argv.slice(2)).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`avpax: ${message}`);
  process.exitCode = typeof (error as { exitCode?: unknown })?.exitCode === 'number'
    ? (error as { exitCode: number }).exitCode : 70;
});
