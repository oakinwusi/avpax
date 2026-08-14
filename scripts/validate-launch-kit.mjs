import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertClaimsBounded } from './validate-docs-lib.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const kitArgument = process.argv[2] ?? join(root, 'artifacts', 'launch', 'invoice-demo');
const kit = resolve(kitArgument);
const expectedFiles = ['README.md', 'diff-result.json', 'manifest.json', 'transcript.txt', 'v1-result.json', 'v2-result.json'];
const digestPattern = /^[0-9a-f]{64}$/;

function fail(message) { throw new Error(`launch kit invalid: ${message}`); }
function exactKeys(value, allowed, label, required = allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${label} must be an object`);
  const keys = Object.keys(value).sort();
  if (keys.some((key) => !allowed.includes(key))) fail(`${label} has unknown fields`);
  for (const key of required) if (!Object.prototype.hasOwnProperty.call(value, key)) fail(`${label} is missing ${key}`);
  return value;
}
function string(value, label) { if (typeof value !== 'string') fail(`${label} must be a string`); }
function boolean(value, label) { if (typeof value !== 'boolean') fail(`${label} must be boolean`); }
function integer(value, label) { if (!Number.isInteger(value) || value < 0) fail(`${label} must be a non-negative integer`); }
function digest(value, label, nullable = false) { if (nullable && value === null) return; if (typeof value !== 'string' || !digestPattern.test(value)) fail(`${label} must be a sha256 digest`); }
function array(value, label) { if (!Array.isArray(value)) fail(`${label} must be an array`); }

// Small strict JSON parser: duplicate object keys are rejected before any JSON value is trusted.
class StrictJsonParser {
  constructor(text) { this.text = text; this.pos = 0; }
  whitespace() { while (/\s/.test(this.text[this.pos] ?? '')) this.pos += 1; }
  value() {
    this.whitespace();
    const char = this.text[this.pos];
    if (char === '{') return this.object();
    if (char === '[') return this.list();
    if (char === '"') return this.string();
    if (this.text.startsWith('true', this.pos)) { this.pos += 4; return true; }
    if (this.text.startsWith('false', this.pos)) { this.pos += 5; return false; }
    if (this.text.startsWith('null', this.pos)) { this.pos += 4; return null; }
    const match = this.text.slice(this.pos).match(/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/);
    if (!match) throw new Error(`invalid JSON at byte ${this.pos}`);
    this.pos += match[0].length;
    const number = Number(match[0]);
    if (!Number.isFinite(number)) throw new Error(`invalid number at byte ${this.pos}`);
    return number;
  }
  string() {
    const start = this.pos;
    this.pos += 1;
    for (;;) {
      const char = this.text[this.pos++];
      if (char === undefined) throw new Error('unterminated JSON string');
      if (char === '\\') { if (this.text[this.pos++] === undefined) throw new Error('unterminated JSON escape'); continue; }
      if (char === '"') return JSON.parse(this.text.slice(start, this.pos));
      if (char < ' ') throw new Error('control character in JSON string');
    }
  }
  object() {
    this.pos += 1;
    const result = {};
    const keys = new Set();
    this.whitespace();
    if (this.text[this.pos] === '}') { this.pos += 1; return result; }
    for (;;) {
      this.whitespace();
      if (this.text[this.pos] !== '"') throw new Error(`object key expected at byte ${this.pos}`);
      const key = this.string();
      if (keys.has(key)) throw new Error(`duplicate JSON key: ${key}`);
      keys.add(key);
      this.whitespace();
      if (this.text[this.pos++] !== ':') throw new Error(`colon expected at byte ${this.pos}`);
      result[key] = this.value();
      this.whitespace();
      const delimiter = this.text[this.pos++];
      if (delimiter === '}') return result;
      if (delimiter !== ',') throw new Error(`object delimiter expected at byte ${this.pos}`);
    }
  }
  list() {
    this.pos += 1;
    const result = [];
    this.whitespace();
    if (this.text[this.pos] === ']') { this.pos += 1; return result; }
    for (;;) {
      result.push(this.value());
      this.whitespace();
      const delimiter = this.text[this.pos++];
      if (delimiter === ']') return result;
      if (delimiter !== ',') throw new Error(`array delimiter expected at byte ${this.pos}`);
    }
  }
  parse() {
    const value = this.value();
    this.whitespace();
    if (this.pos !== this.text.length) throw new Error(`trailing JSON content at byte ${this.pos}`);
    return value;
  }
}

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
}

function ensureSafePath(path, kind) {
  const absolute = resolve(path);
  let current = absolute.startsWith(sep) ? sep : '';
  for (const part of absolute.split(sep).filter(Boolean)) {
    current = current === sep ? join(current, part) : join(current, part);
    let info;
    try { info = lstatSync(current); } catch (error) { fail(`${kind} path is missing: ${current}`); }
    if (info.isSymbolicLink() && !((current === '/var' && realpathSync(current) === '/private/var'))) fail(`${kind} path contains a symlink: ${current}`);
    if (current !== absolute && !info.isDirectory() && !(info.isSymbolicLink() && current === '/var')) fail(`${kind} ancestor is not a directory: ${current}`);
  }
  let real;
  try { real = realpathSync(absolute); } catch { fail(`${kind} path cannot be resolved`); }
  if (real !== absolute && !(absolute === '/var' || (absolute.startsWith('/var/') && real.startsWith('/private/var/')))) fail(`${kind} path realpath escapes requested path`);
  return lstatSync(absolute);
}

function contained(child, parent) {
  const rel = relative(parent, child);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !rel.startsWith('/') && !rel.includes(`..${sep}`));
}

function readRegular(name, label = name) {
  const path = join(kit, name);
  const before = ensureSafePath(path, label);
  if (!before.isFile()) fail(`${label} is not a regular file`);
  if (!contained(resolve(path), kit)) fail(`${label} escapes launch directory`);
  const bytes = readFileSync(path);
  const after = ensureSafePath(path, label);
  if (before.dev !== after.dev || before.ino !== after.ino || before.mode !== after.mode || before.size !== after.size) fail(`${label} changed while being read`);
  return bytes;
}

function parseCanonical(name) {
  const text = readRegular(name).toString('utf8');
  let value;
  try { value = new StrictJsonParser(text).parse(); } catch (error) { fail(`${name}: ${error.message}`); }
  if (`${canonical(value)}\n` !== text) fail(`${name} is not canonical JSON`);
  return value;
}

function walk() {
  const values = [];
  const visit = (directory) => {
    ensureSafePath(directory, 'launch directory');
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      const info = ensureSafePath(path, 'launch artifact');
      if (info.isDirectory()) visit(path);
      else if (info.isFile()) values.push(relative(kit, path).replaceAll('\\', '/'));
      else fail(`unsupported launch artifact type: ${path}`);
    }
  };
  visit(kit);
  return values.sort();
}

function validateLocation(value, label) {
  exactKeys(value, ['line', 'jsonPointer'], label, []);
  if (value.line !== undefined) { integer(value.line, `${label}.line`); if (value.line < 1) fail(`${label}.line must be positive`); }
  if (value.jsonPointer !== undefined) string(value.jsonPointer, `${label}.jsonPointer`);
}
function validateAuthority(value, label) {
  exactKeys(value, ['id', 'actor', 'action', 'resource', 'effect', 'scope', 'constraints', 'trustBoundary', 'severity', 'materiality', 'provenance', 'riskMappings'], label);
  for (const key of ['id', 'actor', 'action', 'resource', 'effect', 'scope', 'trustBoundary']) string(value[key], `${label}.${key}`);
  array(value.constraints, `${label}.constraints`); value.constraints.forEach((item, i) => string(item, `${label}.constraints[${i}]`));
  if (!['low', 'medium', 'high', 'critical'].includes(value.severity)) fail(`${label}.severity is invalid`);
  if (!['none', 'material', 'critical'].includes(value.materiality)) fail(`${label}.materiality is invalid`);
  exactKeys(value.provenance, ['detector', 'source', 'location', 'evidenceSha256', 'confidence'], `${label}.provenance`);
  string(value.provenance.detector, `${label}.provenance.detector`); string(value.provenance.source, `${label}.provenance.source`); string(value.provenance.confidence, `${label}.provenance.confidence`); digest(value.provenance.evidenceSha256, `${label}.provenance.evidenceSha256`); validateLocation(value.provenance.location, `${label}.provenance.location`);
  exactKeys(value.riskMappings, ['owasp', 'nist'], `${label}.riskMappings`); array(value.riskMappings.owasp, `${label}.riskMappings.owasp`); array(value.riskMappings.nist, `${label}.riskMappings.nist`); value.riskMappings.owasp.forEach((item, i) => string(item, `${label}.riskMappings.owasp[${i}]`)); value.riskMappings.nist.forEach((item, i) => string(item, `${label}.riskMappings.nist[${i}]`));
}
function validateSurface(value, label) {
  exactKeys(value, ['id', 'kind', 'name', 'source', 'location', 'evidence', 'confidence'], label);
  for (const key of ['id', 'kind', 'name', 'source', 'confidence']) string(value[key], `${label}.${key}`);
  validateLocation(value.location, `${label}.location`); exactKeys(value.evidence, ['sha256', 'method'], `${label}.evidence`); digest(value.evidence.sha256, `${label}.evidence.sha256`); string(value.evidence.method, `${label}.evidence.method`);
}
function validateChange(value, label) {
  exactKeys(value, ['type', 'critical', 'material', 'authority', 'before'], label, ['type', 'critical', 'material', 'authority']);
  if (!['added', 'removed', 'expanded', 'contracted', 'modified', 'unchanged', 'unknown'].includes(value.type)) fail(`${label}.type is invalid`);
  boolean(value.critical, `${label}.critical`); boolean(value.material, `${label}.material`); validateAuthority(value.authority, `${label}.authority`); if (value.before !== undefined) validateAuthority(value.before, `${label}.before`);
}
function validateSummary(value, label) { exactKeys(value, ['added', 'removed', 'expanded', 'contracted', 'modified', 'unchanged', 'unknown', 'critical', 'material'], label); for (const key of Object.keys(value)) integer(value[key], `${label}.${key}`); }
function validateSurfaceChange(value, label) {
  exactKeys(value, ['type', 'kind', 'before', 'after', 'material', 'critical'], label); if (!['added', 'removed', 'expanded', 'contracted', 'modified', 'unchanged', 'unknown'].includes(value.type)) fail(`${label}.type is invalid`); string(value.kind, `${label}.kind`); boolean(value.material, `${label}.material`); boolean(value.critical, `${label}.critical`); if (value.before !== null) validateSurface(value.before, `${label}.before`); if (value.after !== null) validateSurface(value.after, `${label}.after`);
}
function validateEvidence(value, label) { exactKeys(value, ['runId', 'path', 'manifestDigest', 'attestationPath'], label); if (value.runId !== null) string(value.runId, `${label}.runId`); if (value.path !== null) string(value.path, `${label}.path`); digest(value.manifestDigest, `${label}.manifestDigest`, true); if (value.attestationPath !== null) string(value.attestationPath, `${label}.attestationPath`); }
function validateCounts(value, label) { exactKeys(value, ['critical', 'material', 'total'], label); integer(value.critical, `${label}.critical`); integer(value.material, `${label}.material`); integer(value.total, `${label}.total`); }
function validateCoverage(value, label) { exactKeys(value, ['complete', 'gapCount'], label); boolean(value.complete, `${label}.complete`); integer(value.gapCount, `${label}.gapCount`); }

function validateResult(value, command, label) {
  const base = ['schemaVersion', 'command', 'outcome', 'exitCode', 'reasonCodes', 'summary', 'nextAction', 'project', 'releaseDigest', 'baselineDigest', 'coverage', 'changes', 'evidence', 'verdict'];
  const diffOnly = ['baselineReleaseDigest', 'changesDetail', 'surfaceChanges', 'surfaceSummary', 'data'];
  exactKeys(value, command === 'diff' ? [...base, ...diffOnly] : base, label, command === 'diff' ? base.filter((key) => key !== 'verdict') : base);
  if (value.schemaVersion !== 1 || value.command !== command) fail(`${label} command/schema mismatch`);
  if (!['PASS', 'FAIL'].includes(value.outcome)) fail(`${label}.outcome is invalid`);
  if (command === 'verify' && ![0, 20].includes(value.exitCode)) fail(`${label}.exitCode is invalid`);
  if (command === 'diff' && (value.outcome !== 'PASS' || value.exitCode !== 0)) fail(`${label} diff must be informational PASS/0`);
  array(value.reasonCodes, `${label}.reasonCodes`); value.reasonCodes.forEach((item, i) => string(item, `${label}.reasonCodes[${i}]`)); string(value.summary, `${label}.summary`); string(value.nextAction, `${label}.nextAction`); if (value.project !== null) string(value.project, `${label}.project`); digest(value.releaseDigest, `${label}.releaseDigest`, true); digest(value.baselineDigest, `${label}.baselineDigest`, true); validateCoverage(value.coverage, `${label}.coverage`); validateEvidence(value.evidence, `${label}.evidence`); if (command !== 'diff' && !['PASS', 'FAIL'].includes(value.verdict)) fail(`${label}.verdict is invalid`);
  if (Array.isArray(value.changes)) { value.changes.forEach((item, i) => validateChange(item, `${label}.changes[${i}]`)); } else validateCounts(value.changes, `${label}.changes`);
  if (command === 'diff') {
    digest(value.baselineReleaseDigest, `${label}.baselineReleaseDigest`, true); array(value.changesDetail, `${label}.changesDetail`); value.changesDetail.forEach((item, i) => validateChange(item, `${label}.changesDetail[${i}]`)); array(value.surfaceChanges, `${label}.surfaceChanges`); value.surfaceChanges.forEach((item, i) => validateSurfaceChange(item, `${label}.surfaceChanges[${i}]`)); validateSummary(value.surfaceSummary, `${label}.surfaceSummary`); exactKeys(value.data, ['authoritySummary', 'surfaceSummary', 'informational'], `${label}.data`); validateSummary(value.data.authoritySummary, `${label}.data.authoritySummary`); validateSummary(value.data.surfaceSummary, `${label}.data.surfaceSummary`); if (value.data.informational !== true) fail(`${label}.data.informational must be true`);
  }
}

function transcript(v1, diff, v2) {
  const line = (label, result) => [
    `$ avpax ${label}`,
    `exit: ${result.exitCode}`,
    `outcome: ${result.outcome}`,
    `reasonCodes: ${result.reasonCodes.join(', ') || '(none)'}`,
    `releaseDigest: ${result.releaseDigest ?? '(none)'}`,
    `baselineDigest: ${result.baselineDigest ?? '(none)'}`,
    `evidencePath: ${result.evidence.path ?? '(none)'}`,
    `evidenceManifestDigest: ${result.evidence.manifestDigest ?? '(none)'}`,
    `changes: critical=${Array.isArray(result.changes) ? result.changes.filter((x) => x.critical).length : result.changes.critical}, material=${Array.isArray(result.changes) ? result.changes.filter((x) => x.material).length : result.changes.material}`,
  ].join('\n');
  return `${line('verify <invoice-agent-v1> --format json', v1)}\n\n${line('diff --baseline <v1-baseline> --candidate <v2-evidence> --format json', diff)}\ncandidateReleaseDigest: ${v2.releaseDigest}\n\n${line('verify <invoice-agent-v2> --format json', v2)}\n\nThe diff is informational (PASS/0); verify is the policy gate (v2 FAIL/20).\n`;
}

if (!existsSync(kit)) fail('artifact directory is missing');
if (kitArgument.split(/[\\/]/).includes('..')) fail('path traversal is not allowed');
const kitInfo = ensureSafePath(kit, 'launch directory');
if (!kitInfo.isDirectory()) fail('artifact directory is not a directory');
const files = walk();
if (files.join(',') !== expectedFiles.join(',')) fail(`unexpected files: ${files.join(',')}`);
const manifest = parseCanonical('manifest.json');
exactKeys(manifest, ['schemaVersion', 'algorithm', 'generated', 'artifacts', 'semantics']);
if (manifest.schemaVersion !== 1 || manifest.algorithm !== 'sha256' || manifest.generated !== 'deterministic') fail('manifest header contract');
exactKeys(manifest.artifacts, expectedFiles.filter((name) => name !== 'manifest.json'), 'manifest.artifacts');
for (const name of expectedFiles.filter((entry) => entry !== 'manifest.json')) {
  exactKeys(manifest.artifacts[name], ['sha256', 'bytes'], `manifest.artifacts.${name}`); digest(manifest.artifacts[name].sha256, `manifest.artifacts.${name}.sha256`); integer(manifest.artifacts[name].bytes, `manifest.artifacts.${name}.bytes`);
  const bytes = readRegular(name);
  if (manifest.artifacts[name].sha256 !== createHash('sha256').update(bytes).digest('hex') || manifest.artifacts[name].bytes !== bytes.length) fail(`digest mismatch for ${name}`);
}
exactKeys(manifest.semantics, ['v1', 'diff', 'v2'], 'manifest.semantics');
exactKeys(manifest.semantics.v1, ['outcome', 'exitCode', 'reasonCodes', 'summary', 'releaseDigest', 'evidenceManifestDigest', 'coverage', 'changes'], 'manifest.semantics.v1');
exactKeys(manifest.semantics.diff, ['outcome', 'exitCode', 'reasonCodes', 'summary', 'releaseDigest', 'baselineReleaseDigest', 'candidateReleaseDigest', 'evidenceManifestDigest', 'changes', 'surfaceSummary'], 'manifest.semantics.diff');
exactKeys(manifest.semantics.v2, ['outcome', 'exitCode', 'reasonCodes', 'summary', 'releaseDigest', 'evidenceManifestDigest', 'coverage', 'changes'], 'manifest.semantics.v2');
const v1 = parseCanonical('v1-result.json');
const diff = parseCanonical('diff-result.json');
const v2 = parseCanonical('v2-result.json');
validateResult(v1, 'verify', 'v1-result'); validateResult(diff, 'diff', 'diff-result'); validateResult(v2, 'verify', 'v2-result');
if (v1.outcome !== 'PASS' || v1.exitCode !== 0 || v1.verdict !== 'PASS') fail('v1 is not PASS/0');
if (diff.outcome !== 'PASS' || diff.exitCode !== 0 || !diff.reasonCodes.includes('authority.critical-expansion')) fail('diff is not informational PASS/0');
if (v2.outcome !== 'FAIL' || v2.exitCode !== 20 || v2.verdict !== 'FAIL' || !v2.reasonCodes.includes('authority.critical-expansion')) fail('v2 is not critical FAIL/20');
const criticalEmail = diff.changes.filter((item) => item.critical && item.material && item.authority.action === 'email.send');
if (criticalEmail.length !== 2) fail(`expected two critical email.send findings, got ${criticalEmail.length}`);
if (v1.evidence.path !== 'release-evidence/v1' || v2.evidence.path !== 'release-evidence/v2' || diff.evidence.path !== v2.evidence.path || v1.evidence.manifestDigest === null || v2.evidence.manifestDigest === null || diff.evidence.manifestDigest !== v2.evidence.manifestDigest) fail('evidence bindings are incomplete');
if (v1.releaseDigest === v2.releaseDigest) fail('v1 and v2 release digests unexpectedly match');
const counts = (changes) => Array.isArray(changes) ? { critical: changes.filter((item) => item.critical).length, material: changes.filter((item) => item.material).length, total: changes.length } : changes;
if (manifest.semantics.v1.outcome !== v1.outcome || manifest.semantics.v1.exitCode !== v1.exitCode || canonical(manifest.semantics.v1.reasonCodes) !== canonical(v1.reasonCodes) || manifest.semantics.v1.summary !== v1.summary || manifest.semantics.v1.releaseDigest !== v1.releaseDigest || manifest.semantics.v1.evidenceManifestDigest !== v1.evidence.manifestDigest || canonical(manifest.semantics.v1.coverage) !== canonical(v1.coverage) || canonical(manifest.semantics.v1.changes) !== canonical(counts(v1.changes)) || manifest.semantics.diff.outcome !== diff.outcome || manifest.semantics.diff.exitCode !== diff.exitCode || canonical(manifest.semantics.diff.reasonCodes) !== canonical(diff.reasonCodes) || manifest.semantics.diff.summary !== diff.summary || manifest.semantics.diff.releaseDigest !== diff.releaseDigest || manifest.semantics.diff.baselineReleaseDigest !== diff.baselineReleaseDigest || manifest.semantics.diff.candidateReleaseDigest !== v2.releaseDigest || manifest.semantics.diff.evidenceManifestDigest !== diff.evidence.manifestDigest || canonical(manifest.semantics.diff.changes) !== canonical(counts(diff.changes)) || canonical(manifest.semantics.diff.surfaceSummary) !== canonical(diff.surfaceSummary) || manifest.semantics.v2.outcome !== v2.outcome || manifest.semantics.v2.exitCode !== v2.exitCode || canonical(manifest.semantics.v2.reasonCodes) !== canonical(v2.reasonCodes) || manifest.semantics.v2.summary !== v2.summary || manifest.semantics.v2.releaseDigest !== v2.releaseDigest || manifest.semantics.v2.evidenceManifestDigest !== v2.evidence.manifestDigest || canonical(manifest.semantics.v2.coverage) !== canonical(v2.coverage) || canonical(manifest.semantics.v2.changes) !== canonical(counts(v2.changes))) fail('manifest semantics do not bind result summaries');
const transcriptBytes = readRegular('transcript.txt').toString('utf8');
if (transcriptBytes !== transcript(v1, diff, v2)) fail('transcript does not exactly match validated result artifacts');

const publicDocuments = ['README.md', 'docs/DEMO.md', 'docs/COMPARISON_AND_LIMITATIONS.md', 'launch/ANNOUNCEMENT_DRAFT.md', 'launch/RELEASE_NOTES_V0.1.0_DRAFT.md', 'launch/DISCUSSION_PROMPT.md', '.github/ISSUE_TEMPLATE/bug-report.yml', '.github/ISSUE_TEMPLATE/feature-request.yml', '.github/ISSUE_TEMPLATE/config.yml', '.github/DISCUSSION_TEMPLATE/avpax-feedback.yml'];
for (const path of publicDocuments) { const full = join(root, path); if (!existsSync(full)) fail(`missing launch-facing document ${path}`); assertClaimsBounded(readFileSync(full, 'utf8'), path); }
for (const draft of ['launch/ANNOUNCEMENT_DRAFT.md', 'launch/RELEASE_NOTES_V0.1.0_DRAFT.md', 'launch/DISCUSSION_PROMPT.md']) if (!/DRAFT|UNPUBLISHED/i.test(readFileSync(join(root, draft), 'utf8'))) fail(`${draft} is not clearly unpublished`);
const readme = readFileSync(join(root, 'README.md'), 'utf8');
for (const link of ['docs/DEMO.md', 'docs/COMPARISON_AND_LIMITATIONS.md']) if (!existsSync(join(root, link)) || !readme.includes(`(${link})`)) fail(`README link missing: ${link}`);
assertClaimsBounded(transcriptBytes, 'launch transcript');
for (const name of ['README.md', 'transcript.txt']) if (/\/private\/tmp|\/Users\/|\b20\d\d-\d\d-\d\dT|npm publish|adoption|endorsement|benchmark|screenshot|html report|generated tests|official plugin/i.test(readFileSync(join(kit, name), 'utf8'))) fail(`volatile or unsupported content in ${name}`);
console.log(`validated launch kit: ${files.length} files`);
