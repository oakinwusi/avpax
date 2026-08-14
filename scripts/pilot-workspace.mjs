import { randomBytes } from 'node:crypto';
import {
  lstatSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  rmdirSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';

const OWNER_MARKER = '.avpax-pilot-owner';

function pathInside(parent, candidate) {
  const rel = relative(parent, candidate);
  return rel !== '..' && !rel.startsWith(`..${sep}`) && !rel.startsWith(sep);
}

function inspect(candidate, expected = undefined, moved = false) {
  const absolute = resolve(candidate);
  let info;
  try { info = lstatSync(absolute); } catch (error) { return { ok: false, path: absolute, reason: `workspace is unavailable (${error.code ?? error.message})` }; }
  if (!info.isDirectory()) return { ok: false, path: absolute, reason: 'workspace is not a directory' };
  let parent;
  let canonical;
  try {
    parent = realpathSync(dirname(absolute));
    canonical = realpathSync(absolute);
  } catch (error) { return { ok: false, path: absolute, reason: `workspace path is not canonical (${error.code ?? error.message})` }; }
  if (!pathInside(realpathSync(tmpdir()), parent) || relative(parent, canonical).includes(sep)) {
    return { ok: false, path: absolute, reason: 'workspace escapes its canonical temporary parent' };
  }
  if (basename(canonical) !== basename(absolute) || (!moved && !basename(canonical).startsWith('avpax-pilot-'))) {
    return { ok: false, path: absolute, reason: 'workspace name or containment is unsafe' };
  }
  if (expected && moved && !pathInside(expected.parent, parent)) return { ok: false, path: absolute, reason: 'quarantine escaped the canonical temporary parent' };
  if (expected && (info.dev !== expected.dev || info.ino !== expected.ino || !info.isDirectory() || (!moved && parent !== expected.parent) || basename(canonical) !== (moved ? 'workspace' : expected.name))) {
    return { ok: false, path: absolute, reason: 'workspace identity changed' };
  }
  let markerInfo;
  try { markerInfo = lstatSync(join(absolute, OWNER_MARKER)); } catch (error) { return { ok: false, path: absolute, reason: `ownership marker is unavailable (${error.code ?? error.message})` }; }
  if (!markerInfo.isFile() || markerInfo.isSymbolicLink()) return { ok: false, path: absolute, reason: 'ownership marker is not a regular file' };
  let marker;
  try { marker = readFileSync(join(absolute, OWNER_MARKER), 'utf8'); } catch (error) { return { ok: false, path: absolute, reason: `ownership marker cannot be read (${error.code ?? error.message})` }; }
  if (expected && marker !== expected.marker) return { ok: false, path: absolute, reason: 'ownership marker changed' };
  return { ok: true, path: absolute, canonical, parent, marker, info };
}

export function createOwnedWorkspace(parent = tmpdir()) {
  const canonicalParent = realpathSync(resolve(parent));
  const path = mkdtempSync(join(canonicalParent, 'avpax-pilot-'));
  const marker = randomBytes(32).toString('hex');
  writeFileSync(join(path, OWNER_MARKER), marker, { flag: 'wx', mode: 0o600 });
  const result = inspect(path);
  if (!result.ok) throw new Error(`new pilot workspace failed ownership validation: ${result.reason}`);
  return { path: result.path, parent: result.parent, name: basename(result.canonical), dev: result.info.dev, ino: result.info.ino, marker };
}

export function assertOwnedWorkspace(candidate, expectedMarker = undefined) {
  const result = inspect(candidate);
  if (!result.ok) throw new Error(`unsafe pilot workspace: ${result.path}: ${result.reason}`);
  if (expectedMarker !== undefined && result.marker !== expectedMarker) throw new Error(`unsafe pilot workspace: ${result.path}: ownership marker mismatch`);
  return { path: result.path, parent: result.parent, name: basename(result.canonical), dev: result.info.dev, ino: result.info.ino, marker: result.marker };
}

function removeEmpty(directory) {
  try { rmdirSync(directory); return null; } catch (error) { return error; }
}

export function cleanupOwnedWorkspace(record) {
  let quarantineRoot;
  try { quarantineRoot = mkdtempSync(join(record.parent, '.avpax-pilot-quarantine-')); }
  catch (error) { return { removed: false, retainedPath: record.path, reason: `cannot create private quarantine (${error.code ?? error.message})` }; }
  const quarantined = join(quarantineRoot, 'workspace');
  const current = inspect(record.path, record);
  if (!current.ok) {
    const cleanupError = removeEmpty(quarantineRoot);
    return { removed: false, retainedPath: current.path, reason: `${current.reason}${cleanupError ? `; quarantine cleanup failed at ${quarantineRoot}` : ''}` };
  }
  try {
    renameSync(record.path, quarantined);
  } catch (error) {
    const cleanupError = removeEmpty(quarantineRoot);
    return { removed: false, retainedPath: record.path, reason: `workspace quarantine failed (${error.code ?? error.message})${cleanupError ? `; quarantine cleanup failed at ${quarantineRoot}` : ''}` };
  }
  const moved = inspect(quarantined, record, true);
  if (!moved.ok) return { removed: false, retainedPath: quarantined, reason: moved.reason };
  const finalCheck = inspect(quarantined, record, true);
  if (!finalCheck.ok) return { removed: false, retainedPath: quarantined, reason: finalCheck.reason };
  try {
    rmSync(quarantined, { recursive: true, force: false });
  } catch (error) {
    return { removed: false, retainedPath: quarantined, reason: `verified workspace removal failed (${error.code ?? error.message})` };
  }
  const cleanupError = removeEmpty(quarantineRoot);
  if (cleanupError) return { removed: false, retainedPath: quarantineRoot, reason: `workspace removed but quarantine cleanup failed (${cleanupError.code ?? cleanupError.message})` };
  return { removed: true, retainedPath: null, reason: null };
}

export function cleanupDiagnostic(result) {
  return result.removed ? '' : `pilot cleanup refused; retained path: ${result.retainedPath}; reason: ${result.reason}`;
}

export { OWNER_MARKER };
