import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync, readlinkSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const fixtureRoot = join(root, 'fixtures');

function snapshotTree(directory) {
  const entries = [];
  const walk = (current) => {
    const names = readdirSync(current).sort();
    for (const name of names) {
      const path = join(current, name);
      const rel = relative(fixtureRoot, path);
      const info = lstatSync(path);
      const mode = info.mode & 0o7777;
      if (info.isSymbolicLink()) entries.push([rel, 'symlink', mode, readlinkSync(path)]);
      else if (info.isDirectory()) { entries.push([rel, 'directory', mode]); walk(path); }
      else if (info.isFile()) entries.push([rel, 'file', mode, createHash('sha256').update(readFileSync(path)).digest('hex')]);
      else entries.push([rel, 'other', mode]);
    }
  };
  walk(directory);
  return JSON.stringify(entries);
}

const before = snapshotTree(fixtureRoot);
const testFiles = readdirSync(join(root, 'tests')).filter((name) => name.endsWith('.test.mjs')).sort().map((name) => join(root, 'tests', name));
const result = spawnSync(process.execPath, ['--test', ...testFiles, ...process.argv.slice(2)], { cwd: root, stdio: 'inherit', env: process.env });
const after = snapshotTree(fixtureRoot);
if (before !== after) {
  console.error('fixture integrity guard: tests mutated repository fixtures');
  process.exitCode = result.status && result.status !== 0 ? result.status : 1;
} else process.exitCode = result.status ?? 70;
