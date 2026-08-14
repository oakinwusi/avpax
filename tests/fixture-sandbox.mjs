import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const sandboxRoot = mkdtempSync(join(tmpdir(), 'avpax-fixture-sandbox-'));
const copies = new Map();

export function fixturePath(relativePath) {
  if (!/^fixtures\//.test(relativePath)) return relativePath;
  if (copies.has(relativePath)) return copies.get(relativePath);
  const source = resolve(root, relativePath);
  const target = join(sandboxRoot, relativePath);
  cpSync(source, target, { recursive: true, dereference: false });
  mkdirSync(join(target, '.avpax', 'release-check'), { recursive: true });
  copies.set(relativePath, target);
  return target;
}

export function rewriteFixtureArgs(args) {
  return args.map((value) => typeof value === 'string' && /^fixtures\//.test(value) ? fixturePath(value) : value);
}

export function fixtureSandboxRoot() {
  return sandboxRoot;
}

export function cleanupFixtureSandbox() {
  if (existsSync(sandboxRoot)) rmSync(sandboxRoot, { recursive: true, force: false });
}

process.once('exit', () => {
  try { cleanupFixtureSandbox(); } catch { /* preserve the test result; the guard reports residue */ }
});
