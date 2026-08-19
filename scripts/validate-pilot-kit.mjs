import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { assertClaimsBounded } from './validate-docs-lib.mjs';

const root = process.cwd();
const required = [
  'SECURITY.md', 'SUPPORT.md', 'PRIVACY.md',
  'docs/PILOT_GUIDE.md', 'docs/OPERATOR_GUIDE.md', 'docs/EVIDENCE_HANDLING.md',
  'docs/pilot/AGENT_ORCHESTRATION_SCENARIOS.md',
  'docs/pilot/SUCCESS_CRITERIA.md', 'docs/pilot/FEEDBACK_TEMPLATE.md',
  'docs/pilot/INCIDENT_CHECKLIST.md', 'docs/pilot/RELEASE_CHECKLIST.md',
  'fixtures/uncertain-agent/agent.js', 'fixtures/uncertain-agent/package.json', 'fixtures/uncertain-agent/avpax.release.yaml',
];
for (const file of required) if (!existsSync(join(root, file))) throw new Error(`required pilot file missing: ${file}`);

const textFiles = [...required, 'README.md'].filter((file) => /\.(md|yml|yaml|json|js)$/.test(file));
for (const file of textFiles) {
  const text = readFileSync(join(root, file), 'utf8');
  assertClaimsBounded(text, file);
  if (/private\s+(?:reporting|security)\s+(?:channel|intake)\s+is\s+(?:configured|available)/i.test(text)) throw new Error(`unconfigured private intake claimed in ${file}`);
  if (/support\s+sla|response[- ]time\s+promise/i.test(text) && !/no\s+(?:support\s+sla|response[- ]time\s+promise)/i.test(text)) throw new Error(`support promise in ${file}`);
}

const security = readFileSync(join(root, 'SECURITY.md'), 'utf8');
const privacy = readFileSync(join(root, 'PRIVACY.md'), 'utf8');
for (const [label, text, needles] of [
  ['security', security, ['no telemetry', 'sensitive', 'public issues', 'private reporting channel is not configured']],
  ['privacy', privacy, ['no telemetry', 'generated evidence remains', 'does not upload evidence']],
]) {
  const normalized = text.toLowerCase().replace(/\s+/g, ' ');
  for (const needle of needles) if (!normalized.includes(needle.toLowerCase())) throw new Error(`${label} contract missing: ${needle}`);
}

const report = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--ignore-scripts', '--json'], { cwd: root, encoding: 'utf8' }))[0];
const files = report.files.map(({ path }) => path);
const packaged = [
  'SECURITY.md', 'SUPPORT.md', 'PRIVACY.md', 'docs/PILOT_GUIDE.md', 'docs/OPERATOR_GUIDE.md',
  'docs/EVIDENCE_HANDLING.md', 'docs/pilot/SUCCESS_CRITERIA.md', 'docs/pilot/FEEDBACK_TEMPLATE.md',
  'docs/pilot/AGENT_ORCHESTRATION_SCENARIOS.md',
  'docs/pilot/INCIDENT_CHECKLIST.md', 'docs/pilot/RELEASE_CHECKLIST.md', 'fixtures/uncertain-agent/agent.js',
  'fixtures/uncertain-agent/package.json', 'fixtures/uncertain-agent/avpax.release.yaml',
];
for (const file of packaged) if (!files.includes(file)) throw new Error(`pilot consumer file missing from package: ${file}`);
for (const file of files) {
  if (/^(?:scripts|tests|examples|artifacts|launch)\//i.test(file) || /^docs\/PHASE.*\.md$/i.test(file) || /(?:QA_REPORT|MODEL_EXECUTION_LOG)/i.test(file)) throw new Error(`pilot internal file leaked into package: ${file}`);
}
const fixture = JSON.parse(readFileSync(join(root, 'fixtures/uncertain-agent/package.json'), 'utf8'));
if (fixture.name !== 'uncertain-agent') throw new Error('uncertain fixture metadata changed');
console.log(`validated ${required.length} pilot files and package boundary`);
