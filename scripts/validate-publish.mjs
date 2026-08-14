import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export function assertTagMatchesVersion(refType, refName, version) {
  if (refType !== 'tag' || refName !== `v${version}`) throw new Error(`publication requires tag v${version}; received ${refType || 'unknown'} ${refName || 'unknown'}`);
}

export function assertSupportedNpm(version) {
  const match = String(version).trim().match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!match) throw new Error(`npm CLI >=11.5.1 is required; received ${version}`);
  const [major, minor, patch] = match.slice(1).map(Number);
  if (major < 11 || (major === 11 && (minor < 5 || (minor === 5 && patch < 1)))) throw new Error(`npm CLI >=11.5.1 is required; received ${version}`);
}

export async function assertVersionAvailable(name, version, fetchImpl = globalThis.fetch) {
  if (typeof fetchImpl !== 'function') throw new Error('fetch is unavailable; refusing an ambiguous registry check');
  const response = await fetchImpl(`https://registry.npmjs.org/${encodeURIComponent(name)}/${encodeURIComponent(version)}`, { headers: { accept: 'application/json' } });
  if (response.status === 404) return { available: true, status: 404 };
  if (response.status === 200) throw new Error(`${name}@${version} already exists; refusing to republish it`);
  throw new Error(`npm registry check returned HTTP ${response.status}; refusing to publish`);
}

export async function validatePublishEnvironment({ env = process.env, npmVersion = execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim(), fetchImpl } = {}) {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  if (pkg.name !== '@oakinwusi/avpax' || pkg.private === true || pkg.publishConfig?.access !== 'public') throw new Error('package metadata is not publishable as public @oakinwusi/avpax');
  assertTagMatchesVersion(env.GITHUB_REF_TYPE, env.GITHUB_REF_NAME, pkg.version);
  assertSupportedNpm(npmVersion);
  return assertVersionAvailable(pkg.name, pkg.version, fetchImpl);
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? '')) {
  try { const result = await validatePublishEnvironment(); console.log(`npm ${result.status}: @oakinwusi/avpax@${JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version} is available for first publication`); }
  catch (error) { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; }
}
