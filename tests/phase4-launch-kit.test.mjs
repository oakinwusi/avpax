import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const generator = join(root, 'scripts', 'generate-launch-kit.mjs');
const validator = join(root, 'scripts', 'validate-launch-kit.mjs');
const sha = (value) => createHash('sha256').update(value).digest('hex');
const publication = await import(pathToFileURL(generator).href);

function generate(destination) {
  execFileSync(process.execPath, [generator, destination], { cwd: root, encoding: 'utf8' });
  execFileSync(process.execPath, [validator, destination], { cwd: root, encoding: 'utf8' });
}

function snapshot(dir) {
  return readdirSync(dir).sort().map((name) => [name, readFileSync(join(dir, name))]);
}

function cloneKit(source, parent, name) {
  const target = join(parent, name);
  cpSync(source, target, { recursive: true, verbatimSymlinks: true });
  return target;
}

function invalid(directory) {
  assert.throws(() => execFileSync(process.execPath, [validator, directory], { cwd: root, encoding: 'utf8', stdio: 'pipe' }));
}

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
}

function resignArtifact(directory, name) {
  const manifestPath = join(directory, 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const bytes = readFileSync(join(directory, name));
  manifest.artifacts[name] = { sha256: sha(bytes), bytes: bytes.length };
  writeFileSync(manifestPath, `${canonical(manifest)}\n`);
}

test('Phase 4 launch kit is generated twice byte-identically from real executions', () => {
  const parent = mkdtempSync(join(tmpdir(), 'avpax-phase4-test-'));
  try {
    const first = join(parent, 'first');
    const second = join(parent, 'second');
    generate(first);
    generate(second);
    const a = snapshot(first);
    const b = snapshot(second);
    assert.deepEqual(a.map(([name]) => name), b.map(([name]) => name));
    for (let i = 0; i < a.length; i++) assert.equal(sha(a[i][1]), sha(b[i][1]), a[i][0]);
    const v1 = JSON.parse(readFileSync(join(first, 'v1-result.json')));
    const diff = JSON.parse(readFileSync(join(first, 'diff-result.json')));
    const v2 = JSON.parse(readFileSync(join(first, 'v2-result.json')));
    assert.deepEqual([v1.outcome, v1.exitCode], ['PASS', 0]);
    assert.deepEqual([diff.outcome, diff.exitCode], ['PASS', 0]);
    assert.ok(diff.reasonCodes.includes('authority.critical-expansion'));
    assert.deepEqual([v2.outcome, v2.exitCode], ['FAIL', 20]);
    assert.ok(v2.reasonCodes.includes('authority.critical-expansion'));
    assert.notEqual(v1.releaseDigest, v2.releaseDigest);
    assert.equal(diff.evidence.manifestDigest, v2.evidence.manifestDigest);
    const manifest = JSON.parse(readFileSync(join(first, 'manifest.json')));
    for (const [name, entry] of Object.entries(manifest.artifacts)) assert.equal(entry.sha256, sha(readFileSync(join(first, name))), name);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

test('Phase 4 package boundary retains consumer docs and excludes launch internals', () => {
  const packDir = mkdtempSync(join(tmpdir(), 'avpax-phase4-package-'));
  try {
    const pack = JSON.parse(execFileSync('npm', ['pack', '--ignore-scripts', '--pack-destination', packDir, '--json'], { cwd: root, encoding: 'utf8', env: { ...process.env, npm_config_cache: join(tmpdir(), 'avpax-phase4-package-cache') } }))[0];
    const files = pack.files.map(({ path }) => path);
    assert.ok(files.includes('docs/DEMO.md'));
    assert.ok(files.includes('docs/COMPARISON_AND_LIMITATIONS.md'));
    assert.equal(files.some((path) => /^(?:artifacts|launch|scripts|tests)\//.test(path)), false);
    assert.equal(files.some((path) => /^docs\/PHASE.*\.md$/i.test(path)), false);
  } finally {
    rmSync(packDir, { recursive: true, force: true });
  }
});

test('Phase 4 validator rejects canonicalization, closed-shape, binding, and transcript attacks', () => {
  const parent = mkdtempSync(join(tmpdir(), 'avpax-phase4-negative-'));
  try {
    const source = join(parent, 'source');
    generate(source);
    const manifestPath = join(source, 'manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    manifest.unexpected = true;
    writeFileSync(manifestPath, `${canonical(manifest)}\n`);
    invalid(source);

    const semantic = cloneKit(source, parent, 'semantic');
    generate(semantic);
    const semanticManifestPath = join(semantic, 'manifest.json');
    const semanticManifest = JSON.parse(readFileSync(semanticManifestPath, 'utf8'));
    semanticManifest.semantics.v1.exitCode = 20;
    writeFileSync(semanticManifestPath, `${canonical(semanticManifest)}\n`);
    invalid(semantic);

    const duplicate = cloneKit(source, parent, 'duplicate');
    // Restore a valid kit, then inject a duplicate key and resign its digest.
    generate(duplicate);
    const resultPath = join(duplicate, 'v1-result.json');
    const resultText = readFileSync(resultPath, 'utf8').replace('"schemaVersion":1', '"schemaVersion":1,"schemaVersion":1');
    writeFileSync(resultPath, resultText);
    resignArtifact(duplicate, 'v1-result.json');
    invalid(duplicate);

    const noncanonical = cloneKit(source, parent, 'noncanonical');
    generate(noncanonical);
    const noncanonicalPath = join(noncanonical, 'v1-result.json');
    writeFileSync(noncanonicalPath, `${JSON.stringify(JSON.parse(readFileSync(noncanonicalPath, 'utf8')), null, 2)}\n`);
    resignArtifact(noncanonical, 'v1-result.json');
    invalid(noncanonical);

    const transcript = cloneKit(source, parent, 'transcript');
    generate(transcript);
    const transcriptPath = join(transcript, 'transcript.txt');
    writeFileSync(transcriptPath, `${readFileSync(transcriptPath, 'utf8')}\nforged outcome: PASS\n`);
    resignArtifact(transcript, 'transcript.txt');
    invalid(transcript);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

test('Phase 4 generator and validator fail closed on destination and artifact symlinks', () => {
  const parent = mkdtempSync(join(tmpdir(), 'avpax-phase4-symlink-'));
  try {
    const external = join(parent, 'external');
    mkdirSync(external, { recursive: true });
    const occupied = join(parent, 'occupied');
    writeFileSync(occupied, 'unmanaged destination\n');
    assert.throws(() => execFileSync(process.execPath, [generator, occupied], { cwd: root, encoding: 'utf8', stdio: 'pipe' }));
    assert.equal(readFileSync(occupied, 'utf8'), 'unmanaged destination\n');
    const rootLink = join(parent, 'root-link');
    symlinkSync(external, rootLink);
    assert.throws(() => execFileSync(process.execPath, [generator, rootLink], { cwd: root, encoding: 'utf8', stdio: 'pipe' }));

    const kit = join(parent, 'kit');
    generate(kit);
    const validatorRootLink = join(parent, 'validator-root-link');
    symlinkSync(kit, validatorRootLink);
    assert.throws(() => execFileSync(process.execPath, [validator, validatorRootLink], { cwd: root, encoding: 'utf8', stdio: 'pipe' }));

    const sentinel = join(parent, 'sentinel.txt');
    writeFileSync(sentinel, 'do not overwrite\n');
    unlinkSync(join(kit, 'v1-result.json'));
    symlinkSync(sentinel, join(kit, 'v1-result.json'));
    assert.throws(() => execFileSync(process.execPath, [validator, kit], { cwd: root, encoding: 'utf8', stdio: 'pipe' }));
    assert.equal(readFileSync(sentinel, 'utf8'), 'do not overwrite\n');
    assert.throws(() => execFileSync(process.execPath, [generator, kit], { cwd: root, encoding: 'utf8', stdio: 'pipe' }));
    assert.equal(readFileSync(sentinel, 'utf8'), 'do not overwrite\n');

    const internal = join(parent, 'internal');
    generate(internal);
    symlinkSync(external, join(internal, 'nested'));
    assert.throws(() => execFileSync(process.execPath, [validator, internal], { cwd: root, encoding: 'utf8', stdio: 'pipe' }));

    const unsafeParent = join(parent, 'unsafe-parent');
    symlinkSync(external, unsafeParent);
    assert.throws(() => execFileSync(process.execPath, [generator, join(unsafeParent, 'kit')], { cwd: root, encoding: 'utf8', stdio: 'pipe' }));
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

function makePublicationFixture(parent, name) {
  const stage = join(parent, `${name}-stage`);
  const target = join(parent, `${name}-target`);
  mkdirSync(stage); mkdirSync(target);
  writeFileSync(join(stage, 'new.txt'), 'new publication\n');
  writeFileSync(join(target, 'old.txt'), 'original publication\n');
  return { stage, target };
}

test('Phase 4 publication fault injection restores or retains owned backups without masking errors', () => {
  const parent = mkdtempSync(join(tmpdir(), 'avpax-phase4-publication-faults-'));
  try {
    {
      const { stage, target } = makePublicationFixture(parent, 'restore');
      let renames = 0;
      const ops = { renameSync(source, destination) { renames += 1; if (renames === 2) throw new Error('publish rename injected'); return renameSync(source, destination); } };
      assert.throws(() => publication.publishDirectory(stage, target, ops), /publish rename injected/);
      assert.equal(readFileSync(join(target, 'old.txt'), 'utf8'), 'original publication\n');
      assert.equal(existsSync(stage), false);
      assert.equal(readdirSync(parent).some((name) => name.includes('backup')), false);
    }
    {
      const { stage, target } = makePublicationFixture(parent, 'retain');
      let renames = 0;
      let failure;
      const ops = { renameSync(source, destination) { renames += 1; if (renames >= 2) throw new Error(renames === 2 ? 'publish rename injected' : 'restore rename injected'); return renameSync(source, destination); } };
      try { publication.publishDirectory(stage, target, ops); } catch (error) { failure = error; }
      assert.ok(failure instanceof publication.LaunchPublicationError);
      assert.match(failure.message, /original launch kit retained at \/.*\.avpax-launch-kit-backup-/);
      assert.ok(failure.backupRetained);
      assert.ok(failure.backupPath && existsSync(failure.backupPath));
      assert.equal(existsSync(target), false);
      assert.equal(existsSync(stage), false);
      rmSync(failure.backupPath, { recursive: true, force: false });
    }
    {
      const { stage, target } = makePublicationFixture(parent, 'cleanup');
      let backupPath;
      const ops = { rmSync(path, options) { if (path.includes('backup')) { backupPath = path; throw new Error('backup cleanup permission injected'); } return rmSync(path, options); } };
      let failure;
      try { publication.publishDirectory(stage, target, ops); } catch (error) { failure = error; }
      assert.ok(failure instanceof publication.LaunchPublicationError);
      assert.match(failure.message, /launch backup cleanup/);
      assert.ok(backupPath && existsSync(backupPath));
      assert.equal(existsSync(stage), false);
      assert.equal(readFileSync(join(target, 'new.txt'), 'utf8'), 'new publication\n');
      rmSync(backupPath, { recursive: true, force: false });
    }
    {
      const { stage, target } = makePublicationFixture(parent, 'cleanup-after-remove');
      let backupPath;
      const ops = { rmSync(path, options) {
        if (path.includes('backup')) {
          backupPath = path;
          rmSync(path, options);
          throw new Error('backup cleanup removed then reported failure');
        }
        return rmSync(path, options);
      } };
      let failure;
      try { publication.publishDirectory(stage, target, ops); } catch (error) { failure = error; }
      assert.ok(failure instanceof publication.LaunchPublicationError);
      assert.match(failure.message, /could not be verified/);
      assert.doesNotMatch(failure.message, /retained at/);
      assert.equal(backupPath && existsSync(backupPath), false);
      assert.equal(existsSync(stage), false);
      assert.equal(readFileSync(join(target, 'new.txt'), 'utf8'), 'new publication\n');
    }
    {
      const first = makePublicationFixture(parent, 'repeat');
      publication.publishDirectory(first.stage, first.target);
      const secondStage = join(parent, 'repeat-second-stage');
      mkdirSync(secondStage); writeFileSync(join(secondStage, 'new.txt'), 'new publication\n');
      publication.publishDirectory(secondStage, first.target);
      assert.equal(readdirSync(parent).some((name) => name.includes('backup') || name.includes('stage')), false);
    }
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});
