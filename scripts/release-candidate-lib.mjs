import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { buildReleaseIndex } from '../dist/packages/release-core/src/index.js';

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function inventory(root) {
  const output = [];
  const visit = (dir) => {
    for (const name of readdirSync(dir)) {
      const absolute = join(dir, name);
      const stat = lstatSync(absolute);
      const path = relative(root, absolute).split('\\').join('/');
      if (stat.isSymbolicLink()) throw new Error(`canonical release subject contains symlink: ${path}`);
      if (stat.isDirectory()) visit(absolute);
      else if (stat.isFile()) {
        const bytes = readFileSync(absolute);
        output.push({ path, kind: 'file', size: bytes.length, mode: stat.mode & 0o777, sha256: sha256(bytes) });
      } else throw new Error(`canonical release subject contains unsupported entry: ${path}`);
    }
  };
  visit(resolve(root));
  return output.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

const sameEntries = (left, right) => JSON.stringify(left) === JSON.stringify(right);

export function assertExactCanonicalSubject(root, metadata, packedFiles = null) {
  if (!metadata || metadata.kind !== 'npm-package' || metadata.packageName !== '@oakinwusi/avpax') throw new Error('invalid release subject metadata');
  const actual = inventory(root);
  const members = [...metadata.members].sort();
  if (new Set(members).size !== members.length || !sameEntries(actual.map((entry) => entry.path), members)) {
    throw new Error(`canonical release subject membership differs from release-subject.json.members (actual ${actual.length}, expected ${members.length})`);
  }
  if (packedFiles) {
    const expected = packedFiles.map((entry) => ({ path: entry.path, kind: 'file', size: entry.size, mode: entry.mode })).sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    const actualShape = actual.map(({ path, kind, size, mode }) => ({ path, kind, size, mode }));
    if (!sameEntries(actualShape, expected)) throw new Error('canonical release subject differs from npm pack membership, size, or mode');
  }
  const release = buildReleaseIndex(root, [], true);
  const indexed = release.files.map(({ path, kind, size, mode, sha256: digest }) => ({ path, kind, size, mode, sha256: digest }));
  if (!sameEntries(indexed, actual)) throw new Error('canonical release subject release-index differs from its exact bytes');
  if (release.releaseDigest !== metadata.releaseDigest || release.files.length !== metadata.fileCount) throw new Error('canonical release subject digest or file count mismatch');
  return { actual, release };
}
