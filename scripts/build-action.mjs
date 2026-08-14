import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

// The Action is intentionally committed as a dependency-free Node 20 bundle.
// The entrypoint always executes this bundle, so clean builds cannot silently
// drift from copied-project behavior.
const action = '.github/actions/avpax-release-check/index.js';
const bundle = '.github/actions/avpax-release-check/bundle/cli.js';
if (!existsSync(action)) throw new Error('self-contained Action bundle is missing');
if (!readFileSync(action, 'utf8').includes('./bundle/cli.js')) throw new Error('Action entrypoint is not self-contained');
const compiledCore = 'dist/packages/release-core/src/index.js';
const compiledCli = 'dist/packages/release-core/src/cli.js';
const compiledParser = 'dist/packages/release-core/src/acorn-parser.js';
if (!existsSync(compiledCore) || !existsSync(compiledCli) || !existsSync(compiledParser)) throw new Error('compiled release core is missing');
const core = readFileSync(compiledCore, 'utf8');
const cli = readFileSync(compiledCli, 'utf8').replaceAll("'./index.js'", "'./core.js'").replaceAll('"./index.js"', '"./core.js"');
writeFileSync('.github/actions/avpax-release-check/bundle/core.js', core);
writeFileSync(bundle, cli);
if (!readFileSync('.github/actions/avpax-release-check/bundle/core.js', 'utf8').includes('DSSEv1')) throw new Error('Action bundle failed integrity check');
const acorn = 'node_modules/acorn/dist/acorn.mjs';
const acornLicense = 'node_modules/acorn/LICENSE';
if (!existsSync(acorn) || !existsSync(acornLicense)) throw new Error('pinned Acorn runtime or license is missing');
copyFileSync(acorn, 'dist/packages/release-core/src/acorn.mjs');
copyFileSync(acornLicense, 'dist/packages/release-core/src/ACORN_LICENSE');
copyFileSync(acorn, '.github/actions/avpax-release-check/bundle/acorn.mjs');
copyFileSync(acornLicense, '.github/actions/avpax-release-check/bundle/ACORN_LICENSE');
for (const file of ['dist/packages/release-core/src/index.js', 'dist/packages/release-core/src/acorn-parser.js', 'dist/packages/release-core/src/index.js.map']) {
  if (existsSync(file)) { const text = readFileSync(file, 'utf8').replaceAll("'acorn'", "'./acorn.mjs'").replaceAll('"acorn"', '"./acorn.mjs"'); writeFileSync(file, text); }
}
const bundledCore = '.github/actions/avpax-release-check/bundle/core.js';
writeFileSync(bundledCore, readFileSync(bundledCore, 'utf8').replaceAll("'acorn'", "'./acorn.mjs'").replaceAll('"acorn"', '"./acorn.mjs"'));
writeFileSync('.github/actions/avpax-release-check/bundle/acorn-parser.js', readFileSync(compiledParser, 'utf8').replaceAll("'acorn'", "'./acorn.mjs'").replaceAll('"acorn"', '"./acorn.mjs"'));
