import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { assertClaimsBounded } from './validate-docs-lib.mjs';

const root = process.cwd();
const required = [
  'docs/GETTING_STARTED.md',
  'docs/integrations/ai-coding-agents.md',
  'docs/integrations/agent-orchestration.md',
  'docs/integrations/github-actions.md',
  'docs/integrations/ci-shell.md',
  'docs/PUBLISHING.md',
  'docs/STANDARDS_BASELINE.md',
  'templates/integrations/generic-agent.md',
  'templates/integrations/github-actions-avpax.yml',
  'templates/integrations/ci-shell.md',
];
for (const file of required) if (!existsSync(join(root, file))) throw new Error(`required documentation missing: ${file}`);

const textFiles = [];
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (['.git', 'node_modules', 'dist', '.avpax'].includes(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path);
    else if (/\.(md|mdc|yml|yaml|json|mjs|ts)$/.test(entry.name)) textFiles.push(path);
  }
};
for (const dir of ['docs', 'templates']) walk(join(root, dir));
textFiles.push(join(root, 'README.md'));
const stale = new RegExp([['release-', 'assur', 'ance'].join(''), ['avpax-', 'release-', 'assur', 'ance'].join(''), ['release-', 'gate'].join('')].join('|'), 'i');
for (const file of textFiles) {
  const rel = relative(root, file).replaceAll('\\', '/');
  if (rel === 'QA_REPORT.md' || rel.startsWith('spec/vendor/') || /^docs\/PHASE.*\.md$/i.test(rel)) continue;
  const value = readFileSync(file, 'utf8');
  if (stale.test(value) || stale.test(rel)) throw new Error(`stale first-party term in ${rel}`);
  assertClaimsBounded(value, rel);
}
const docs = required.map((file) => readFileSync(join(root, file), 'utf8')).join('\n');
for (const needle of ['npm view @oakinwusi/avpax version', 'avpax-cli', 'approve', '--accepted-by', 'PROVISIONAL', 'APPROVED', 'baseline', '10', '20', '40']) if (!docs.includes(needle)) throw new Error(`documentation contract missing: ${needle}`);
const readme = readFileSync(join(root, 'README.md'), 'utf8');
for (const limitation of ['does not', 'guarantee safety', 'comprehensive', 'certif']) if (!readme.toLowerCase().includes(limitation.toLowerCase())) throw new Error(`README limitation missing: ${limitation}`);
const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
assertClaimsBounded(`${packageJson.description ?? ''}\n${(packageJson.keywords ?? []).join(' ')}`, 'package metadata');
console.log(`validated ${required.length} onboarding documents/templates`);
