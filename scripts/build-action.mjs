import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

// The Action is intentionally committed as a dependency-free Node 20 bundle.
// The entrypoint always executes this bundle, so clean builds cannot silently
// drift from copied-project behavior.
const action = '.github/actions/avpax-release-gate/index.js';
const bundle = '.github/actions/avpax-release-gate/bundle/cli.js';
if (!existsSync(action)) throw new Error('self-contained Action bundle is missing');
if (!readFileSync(action, 'utf8').includes('./bundle/cli.js')) throw new Error('Action entrypoint is not self-contained');
const compiledCore = 'dist/packages/release-core/src/index.js';
const compiledCli = 'dist/packages/release-core/src/cli.js';
if (!existsSync(compiledCore) || !existsSync(compiledCli)) throw new Error('compiled release core is missing');
const core = readFileSync(compiledCore, 'utf8');
const cli = readFileSync(compiledCli, 'utf8').replaceAll("'./index.js'", "'./core.js'").replaceAll('"./index.js"', '"./core.js"');
writeFileSync('.github/actions/avpax-release-gate/bundle/core.js', core);
writeFileSync(bundle, cli);
if (!readFileSync('.github/actions/avpax-release-gate/bundle/core.js', 'utf8').includes('DSSEv1')) throw new Error('Action bundle failed integrity check');
// Keep the alternate bundle entrypoint byte-for-byte deterministic.
copyFileSync(bundle, '.github/actions/avpax-release-gate/bundle/index.js');
