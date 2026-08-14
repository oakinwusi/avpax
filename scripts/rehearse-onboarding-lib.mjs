import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { basename, isAbsolute, join, parse, relative, resolve, sep } from 'node:path';

const digest = /^[0-9a-f]{64}$/;

function inspectAncestors(path, label) {
  const absolute = resolve(path);
  const root = parse(absolute).root;
  const tail = relative(root, absolute);
  let current = root;
  for (const part of tail.split(sep).filter(Boolean)) {
    if (part === '.' || part === '..') throw new Error(`${label} contains traversal`);
    current = join(current, part);
    const stat = lstatSync(current);
    if (stat.isSymbolicLink()) throw new Error(`${label} contains a symlink`);
  }
}

export function assertContained(root, candidate, label = 'path', type = 'any') {
  if (typeof candidate !== 'string' || candidate.length === 0) throw new Error(`${label} is required`);
  if (candidate.split(/[\\/]+/).some((part) => part === '..')) throw new Error(`${label} contains traversal`);
  const resolvedRoot = resolve(root);
  const suppliedRootStat = lstatSync(resolvedRoot);
  if (suppliedRootStat.isSymbolicLink()) throw new Error(`${label} root must not be a symlink`);
  const rootReal = realpathSync(resolvedRoot);
  // macOS commonly exposes os.tmpdir() through /var -> /private/var. Work
  // from that canonical root so an OS-owned prefix symlink is not confused
  // with a project-controlled escape; all project descendants are still
  // checked with lstat below.
  inspectAncestors(rootReal, `${label} root`);
  const rootStat = lstatSync(rootReal);
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) throw new Error(`${label} root must be a regular directory`);
  const supplied = isAbsolute(candidate) ? resolve(candidate) : resolve(rootReal, candidate);
  const lexicalFromResolvedRoot = relative(resolvedRoot, supplied);
  const lexicalFromRealRoot = relative(rootReal, supplied);
  const lexical = !lexicalFromResolvedRoot || lexicalFromResolvedRoot === '..' || lexicalFromResolvedRoot.startsWith(`..${sep}`)
    ? lexicalFromRealRoot
    : lexicalFromResolvedRoot;
  if (!lexical || lexical === '..' || lexical.startsWith(`..${sep}`)) throw new Error(`${label} escapes the project`);
  const resolved = resolve(rootReal, lexical);
  inspectAncestors(resolved, label);
  const stat = lstatSync(resolved);
  if (stat.isSymbolicLink()) throw new Error(`${label} must not be a symlink`);
  if (type === 'directory' && !stat.isDirectory()) throw new Error(`${label} must be a directory`);
  if (type === 'file' && !stat.isFile()) throw new Error(`${label} must be a regular file`);
  const real = realpathSync(resolved);
  const realRel = relative(rootReal, real);
  if (!realRel || realRel === '..' || realRel.startsWith(`..${sep}`)) throw new Error(`${label} resolves outside the project`);
  return real;
}

export function validateMachineResult(value, { command, project, productionValidate }) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('machine result must be an object');
  if (typeof productionValidate !== 'function') throw new Error('production result validator is required');
  productionValidate(value);
  if (value.schemaVersion !== 1 || value.command !== command) throw new Error(`invalid machine result for ${command}`);
  if (!Number.isInteger(value.exitCode) || ![0, 10, 20, 30, 40, 50, 70].includes(value.exitCode)) throw new Error('invalid result exit code');
  if (value.exitCode === 0 && value.outcome !== 'PASS' && value.outcome !== 'SUCCESS') throw new Error('successful result has no PASS outcome');
  if (value.exitCode === 10 && value.outcome !== 'REVIEW') throw new Error('review result has no REVIEW outcome');
  if (value.exitCode === 20 && value.outcome !== 'FAIL') throw new Error('blocking result has no FAIL outcome');
  if (value.evidence?.path !== null) {
    const evidenceDir = assertContained(project, value.evidence.path, 'evidence path', 'directory');
    const manifestPath = assertContained(evidenceDir, 'evidence-manifest.json', 'evidence manifest', 'file');
    const releasePath = assertContained(evidenceDir, 'release-index.json', 'release index', 'file');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const release = JSON.parse(readFileSync(releasePath, 'utf8'));
    if (!digest.test(manifest.manifestDigest) || !digest.test(release.releaseDigest)) throw new Error('evidence package has invalid digests');
    if (value.evidence.manifestDigest !== manifest.manifestDigest) throw new Error('result evidence digest is not bound to its manifest');
    if (value.releaseDigest !== release.releaseDigest) throw new Error('result release digest is not bound to its release index');
    if (value.evidence.attestationPath !== null) {
      const attestation = assertContained(project, value.evidence.attestationPath, 'attestation path', 'file');
      const attestationRel = relative(evidenceDir, attestation);
      if (!attestationRel || attestationRel === '..' || attestationRel.startsWith(`..${sep}`) || basename(attestation) !== 'attestation.dsse.json') throw new Error('attestation path is not bound to the evidence package');
    }
  } else if (value.evidence?.attestationPath !== null) {
    throw new Error('attestation path requires an evidence package');
  }
  return value;
}

export function parseActionOutputs(text) {
  if (typeof text !== 'string') throw new Error('Action output must be text');
  const entries = new Map();
  for (const line of text.trim().split('\n')) {
    const match = /^(verdict|release-digest|evidence-digest|attestation-path)=(.*)$/.exec(line);
    if (!match || entries.has(match[1])) throw new Error('malformed Action output');
    entries.set(match[1], match[2]);
  }
  for (const required of ['verdict', 'release-digest', 'evidence-digest', 'attestation-path']) if (!entries.has(required)) throw new Error(`Action output is missing ${required}`);
  if (!['PASS', 'REVIEW', 'FAIL', 'ERROR'].includes(entries.get('verdict'))) throw new Error('invalid Action verdict');
  if (entries.get('release-digest') && !digest.test(entries.get('release-digest'))) throw new Error('invalid Action release digest');
  if (entries.get('evidence-digest') && !digest.test(entries.get('evidence-digest'))) throw new Error('invalid Action evidence digest');
  return Object.fromEntries(entries);
}

export function validateActionBindings(text, evidenceDir, project) {
  const output = parseActionOutputs(text);
  const evidence = assertContained(project, evidenceDir, 'Action evidence directory', 'directory');
  const releasePath = assertContained(evidence, 'release-index.json', 'Action release index', 'file');
  const manifestPath = assertContained(evidence, 'evidence-manifest.json', 'Action evidence manifest', 'file');
  const decisionPath = assertContained(evidence, 'decision.json', 'Action decision', 'file');
  const release = JSON.parse(readFileSync(releasePath, 'utf8'));
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const decision = JSON.parse(readFileSync(decisionPath, 'utf8'));
  if (!digest.test(release.releaseDigest) || !digest.test(manifest.manifestDigest) || !['PASS', 'REVIEW', 'FAIL'].includes(decision.verdict)) throw new Error('Action evidence artifacts are malformed');
  if (output.verdict !== decision.verdict) throw new Error('Action verdict does not match decision artifact');
  if (output['release-digest'] !== release.releaseDigest) throw new Error('Action release digest does not match release index');
  if (output['evidence-digest'] !== manifest.manifestDigest) throw new Error('Action evidence digest does not match evidence manifest');
  if (output['attestation-path']) {
    const attestation = assertContained(project, output['attestation-path'], 'attestation path', 'file');
    const attestationRel = relative(evidence, attestation);
    if (!attestationRel || attestationRel === '..' || attestationRel.startsWith(`..${sep}`) || basename(attestation) !== 'attestation.dsse.json') throw new Error('attestation path is not bound to Action evidence');
  }
  return output;
}
