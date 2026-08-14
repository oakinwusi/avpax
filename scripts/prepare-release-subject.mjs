import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { spawnFileSync } from './release-subject-util.mjs';
import { buildReleaseIndex } from '../dist/packages/release-core/src/index.js';

const args = process.argv.slice(2); const value = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const temporaryRoot = resolve(tmpdir());
const assertSafePath = (path) => { let cursor = resolve(path); const segments = []; while (true) { segments.push(cursor); const parent = dirname(cursor); if (parent === cursor) break; cursor = parent; } for (const item of segments.reverse()) if (existsSync(item) && lstatSync(item).isSymbolicLink() && !['/var', '/private/tmp', '/tmp'].includes(item)) throw new Error(`unsafe symlink path segment: ${item}`); };
const output = resolve(value('output') ?? mkdtempSync(join(temporaryRoot, 'avpax-release-subject-'))); assertSafePath(output);
if (existsSync(output)) { const st = lstatSync(output); if (!st.isDirectory() || st.isSymbolicLink() || readdirSync(output).length) throw new Error(`release subject output must be a fresh empty directory: ${output}`); } else mkdirSync(output, { recursive: true, mode: 0o700 });
let expectedFiles = null; let tarballValue = value('tarball'); let ownedPackDir;
if (!tarballValue) { ownedPackDir = mkdtempSync(join(temporaryRoot, 'avpax-release-pack-')); process.once('exit', () => { if (ownedPackDir) { try { rmSync(ownedPackDir, { recursive: true, force: true }); } catch { /* best effort */ } } }); const packed = JSON.parse(spawnFileSync('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', ownedPackDir], { encoding: 'utf8', env: { ...process.env, npm_config_cache: join(ownedPackDir, 'npm-cache') } })); tarballValue = join(ownedPackDir, packed[0].filename); expectedFiles = packed[0].files.map((x) => x.path).sort(); }
const tarball = resolve(tarballValue);
if (!existsSync(tarball) || !lstatSync(tarball).isFile() || lstatSync(tarball).isSymbolicLink() || !tarball.endsWith('.tgz')) throw new Error(`release tarball is unavailable: ${tarball}`);
const detailedListing = spawnFileSync('tar', ['-tvzf', tarball], { encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean);
const listing = spawnFileSync('tar', ['-tzf', tarball], { encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean);
const seen = new Set();
for (let i = 0; i < listing.length; i += 1) { const entry = listing[i]; const type = detailedListing[i]?.[0]; if (!['-', 'd'].includes(type)) throw new Error(`unsafe npm archive member type: ${entry}`); if (!entry.startsWith('package/') || entry.includes('\\') || entry.split('/').includes('..') || entry.startsWith('/') || entry === 'package//' || seen.has(entry)) throw new Error(`unsafe npm archive member: ${entry}`); seen.add(entry); }
const packageJsonPath = join(output, 'package', 'package.json'); spawnFileSync('tar', ['-xzf', tarball, '-C', output]);
if (!existsSync(packageJsonPath)) throw new Error('npm archive has no package/package.json'); const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf8'));
if (packageJson.name !== '@oakinwusi/avpax' || packageJson.dependencies && Object.keys(packageJson.dependencies).length) throw new Error('release package identity or runtime dependency contract failed');
const bin = typeof packageJson.bin === 'string' ? 'avpax' : packageJson.bin && Object.keys(packageJson.bin).length === 1 && packageJson.bin.avpax ? 'avpax' : ''; if (bin !== 'avpax') throw new Error('release package must expose only the avpax binary');
const members = listing.filter(x => x !== 'package/' && !x.endsWith('/')).map(x => x.slice('package/'.length)).sort(); if (expectedFiles && JSON.stringify(members) !== JSON.stringify(expectedFiles)) throw new Error('npm pack file list does not match extracted archive'); const files = readdirSync(join(output, 'package'), { recursive: true }).filter(x => typeof x === 'string').sort();
if (members.filter(x => x !== 'package.json').length === 0 || files.length === 0) throw new Error('empty release package');
const release = buildReleaseIndex(join(output, 'package'), [], true); const metadata = { schemaVersion: '1', kind: 'npm-package', packageName: packageJson.name, packageVersion: packageJson.version, tarball: basename(tarball), members, releaseDigest: release.releaseDigest, fileCount: release.files.length, packageRoot: 'package' };
writeFileSync(join(output, 'release-subject.json'), `${JSON.stringify(metadata, null, 2)}\n`, { mode: 0o600 }); if (ownedPackDir) { rmSync(ownedPackDir, { recursive: true, force: true }); ownedPackDir = undefined; } console.log(join(output, 'package'));
