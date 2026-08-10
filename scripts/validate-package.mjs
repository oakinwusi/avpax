import { existsSync, readdirSync } from 'node:fs';
const forbidden = /(?:private|secret|\.pem$|\.key$|\.tgz$|node_modules|predecessor|sunset)/i;
const walk = (dir) => { for (const entry of readdirSync(dir, { withFileTypes: true })) { const path = `${dir}/${entry.name}`; if (forbidden.test(entry.name)) throw new Error(`forbidden package path: ${path}`); if (entry.isDirectory()) walk(path); } };
for (const required of ['dist/src/bin.js', '.github/actions/avpax-release-gate/action.yml', '.github/actions/avpax-release-gate/bundle/cli.js', 'README.md']) if (!existsSync(required)) throw new Error(`required package file missing: ${required}`);
walk('.github/actions/avpax-release-gate');
