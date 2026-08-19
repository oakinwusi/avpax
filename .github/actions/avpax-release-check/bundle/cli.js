import { applyBaselineTrust, assertSafePath, authorityCatalog, baselineApprovalPublicKeyId, baselineFromEvidence, canonicalJson, createBaseline, createBaselineApprovalEnvelope, createPolicy, diffAuthorities, diffSurfaces, EXIT, generateKeyPair, loadJson, loadYamlOrJson, makeEvidencePackage, policyDecision, safeWriteNoClobber, scanProject as rawScanProject, signEvidence, validateBaseline, validateBaselineCompatibility, validateConfig, validatePolicy, verifyAttestationFile, verifyBaselineApprovalFile, verifyEvidenceManifest, writeJson, writeJsonNoClobber } from './core.js';
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, unlinkSync, lstatSync, chmodSync, readdirSync, rmdirSync, linkSync } from 'node:fs';
import { dirname, join, resolve, relative as pathRelative } from 'node:path';
import { homedir } from 'node:os';
import { createInterface } from 'node:readline/promises';
import { createHash } from 'node:crypto';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const allowed = {
    init: ['help', 'accepted-by', 'allow-ci-init', 'format'], scan: ['output', 'config', 'policy', 'format', 'help'], baseline: ['from', 'output', 'accept', 'accepted-by', 'supersede', 'format', 'help'],
    approve: ['baseline', 'output', 'trusted-key', 'sign-key', 'accepted-by', 'accept', 'passphrase', 'confirm', 'supersede', 'format', 'help'],
    diff: ['baseline', 'candidate', 'output', 'format', 'help'], verify: ['baseline', 'approval', 'approval-key', 'policy', 'config', 'output', 'sign-key', 'signing-key', 'passphrase', 'no-sign', 'format', 'help'],
    agent: ['session', 'agent', 'parent', 'role', 'task', 'evidence', 'format', 'help'],
    keygen: ['name', 'output-dir', 'output', 'passphrase', 'format', 'help'], 'verify-attestation': ['public-key', 'evidence', 'subject', 'format', 'help'], standards: ['format', 'help'],
};
const booleanFlags = new Set(['help', 'no-sign', 'allow-ci-init']);
function args(argv) { const positional = []; const flags = {}; for (let i = 0; i < argv.length; i++) {
    const item = argv[i];
    if (!item.startsWith('--') || item === '--') {
        positional.push(item);
        continue;
    }
    const [key, inline] = item.slice(2).split('=', 2);
    if (!key)
        throw Object.assign(new Error('empty option name'), { exitCode: EXIT.INVALID });
    let value = inline !== undefined ? inline : true;
    if (booleanFlags.has(key)) {
        if (inline !== undefined)
            throw Object.assign(new Error(`boolean option --${key} does not take a value`), { exitCode: EXIT.INVALID });
        value = true;
    }
    else if (inline === undefined && argv[i + 1] && !argv[i + 1].startsWith('--'))
        value = argv[++i];
    const previous = flags[key];
    flags[key] = previous === undefined ? value : [...(Array.isArray(previous) ? previous : [previous]), ...(Array.isArray(value) ? value : [value])];
} return { positional, flags }; }
const textFlag = (f, name, fallback) => { const v = f[name]; return typeof v === 'string' ? v : Array.isArray(v) ? v[0] : fallback; };
const valuesFlag = (f, name) => { const v = f[name]; return v === undefined || v === true ? [] : Array.isArray(v) ? v : typeof v === 'string' ? [v] : []; };
function rejectUnknown(command, flags) { for (const key of Object.keys(flags))
    if (!allowed[command]?.includes(key))
        throw Object.assign(new Error(`unknown option --${key}`), { exitCode: EXIT.INVALID }); }
const repeatable = new Set(['public-key']);
function rejectGrammar(command, flags) { for (const [key, value] of Object.entries(flags)) {
    if (Array.isArray(value) && !repeatable.has(key))
        throw Object.assign(new Error(`option --${key} may appear only once`), { exitCode: EXIT.INVALID });
    if (!booleanFlags.has(key) && value === true)
        throw Object.assign(new Error(`option --${key} requires a value`), { exitCode: EXIT.INVALID });
} if (command === 'verify' && flags['sign-key'] !== undefined && flags['signing-key'] !== undefined)
    throw Object.assign(new Error('use only one of --sign-key or --signing-key'), { exitCode: EXIT.INVALID }); if (command === 'verify' && flags['no-sign'] === true && (flags['sign-key'] !== undefined || flags['signing-key'] !== undefined))
    throw Object.assign(new Error('--no-sign cannot be combined with a signing key'), { exitCode: EXIT.INVALID }); }
function validatePositionals(command, positional) { const max = { init: 1, scan: 1, baseline: 0, approve: 1, diff: 0, verify: 1, agent: 2, keygen: 0, 'verify-attestation': 1, standards: 0 }; const expected = max[command]; if (expected === undefined)
    return; if (command === 'verify-attestation' ? positional.length !== 1 : command === 'agent' ? positional.length < 1 || positional.length > 2 : positional.length > expected)
    throw Object.assign(new Error(`invalid positional arguments for ${command}`), { exitCode: EXIT.INVALID }); }
function validateFormat(flags) { if (flags.format !== undefined && !['json', 'human', 'auto'].includes(textFlag(flags, 'format') ?? ''))
    throw Object.assign(new Error('--format must be human, json, or auto'), { exitCode: EXIT.INVALID }); }
function usage(command) { const text = { init: 'avpax init [path] [--format human|json|auto]', scan: 'avpax scan [path] --output <dir> [--config <file>] [--policy <file>] [--format human|json|auto]', baseline: 'avpax baseline --from <evidence-dir> --output <file> --accept <label> --accepted-by <proposer> [--supersede <sha256>]', approve: 'avpax approve [path] [--accepted-by <label>] [--accept <label>] [--sign-key <file>] [--confirm <baseline-sha256>] [--supersede <approval-sha256>]', diff: 'avpax diff --baseline <file> --candidate <evidence-dir> [--output <file>]', verify: 'avpax verify [path] --baseline <file> --policy <file> --output <dir> [--approval <file>] [--approval-key <file>] [--sign-key <file>] [--no-sign] [--format human|json|auto]', agent: 'avpax agent begin|end|status [path] --session <id> [--agent <id>] [--parent <id>] [--role <role>] [--task <description>] [--evidence <dir>]', keygen: 'avpax keygen --name <name> [--output-dir <dir>] [--passphrase <value>]', 'verify-attestation': 'avpax verify-attestation <envelope> --public-key <file>... --evidence <dir> [--subject <path>]', standards: 'avpax standards [--format human|json|auto]' }; console.log(command ? `${text[command] ?? `avpax ${command}`}\n` : 'AVPax — deterministic AI release checks for AI-generated applications\n\nCommands: init scan baseline approve verify diff agent keygen verify-attestation standards\n'); }
function projectArg(a) { return resolve(a.positional[0] ?? '.'); }
function outputArg(a, project) { return resolve(textFlag(a.flags, 'output', `${project}/.avpax/release-check/run`)); }
const GITIGNORE_BEGIN = '# >>> AVPax generated state v1 (managed by avpax init) >>>';
const GITIGNORE_END = '# <<< AVPax generated state v1 <<<';
const GITIGNORE_BLOCK = `${GITIGNORE_BEGIN}\n.avpax/release-check/runs/\n.avpax/release-check/latest.json\n.avpax/release-check/latest-attempt.json\n.avpax/release-check/latest-pass.json\n.avpax/release-check/latest-successful.json\n.avpax/keys/\n.avpax/release-check/keys/\nrelease-evidence/\n${GITIGNORE_END}\n`;
function countText(haystack, needle) { return haystack.split(needle).length - 1; }
function prepareGitignore(project) {
    const path = resolve(project, '.gitignore');
    assertSafePath(path);
    if (!existsSync(path))
        return { path, existed: false, original: Buffer.alloc(0), mode: 0o644, next: Buffer.from(GITIGNORE_BLOCK), applied: false };
    const st = lstatSync(path);
    if (!st.isFile() || st.isSymbolicLink() || st.nlink > 1)
        throw Object.assign(new Error('refusing unsafe .gitignore target'), { exitCode: EXIT.INVALID });
    const original = readFileSync(path);
    const text = original.toString('utf8');
    const exact = countText(text, GITIGNORE_BLOCK);
    const begin = countText(text, GITIGNORE_BEGIN);
    const end = countText(text, GITIGNORE_END);
    const originalDigest = createHash('sha256').update(original).digest('hex');
    if (exact === 1 && begin === 1 && end === 1)
        return { path, existed: true, original, mode: st.mode & 0o777, originalStat: { dev: st.dev, ino: st.ino, size: st.size, mode: st.mode & 0o777, digest: originalDigest }, next: original, applied: false };
    if (begin !== 0 || end !== 0)
        throw Object.assign(new Error('ambiguous or malformed AVPax .gitignore block'), { exitCode: EXIT.INVALID });
    const next = Buffer.concat([original, original.length && original[original.length - 1] !== 0x0a ? Buffer.from('\n') : Buffer.alloc(0), Buffer.from(GITIGNORE_BLOCK)]);
    return { path, existed: true, original, mode: st.mode & 0o777, originalStat: { dev: st.dev, ino: st.ino, size: st.size, mode: st.mode & 0o777, digest: originalDigest }, next, applied: false };
}
function sameGitignoreStat(path, expected) {
    if (!expected)
        return !existsSync(path);
    if (!existsSync(path))
        return false;
    const st = lstatSync(path);
    return st.isFile() && !st.isSymbolicLink() && st.dev === expected.dev && st.ino === expected.ino && st.size === expected.size && (st.mode & 0o777) === expected.mode && createHash('sha256').update(readFileSync(path)).digest('hex') === expected.digest;
}
function gitignoreIdentity(path) {
    const st = lstatSync(path);
    return { dev: st.dev, ino: st.ino, size: st.size, mode: st.mode & 0o777, digest: createHash('sha256').update(readFileSync(path)).digest('hex') };
}
function createGitignoreTemp(path, bytes, mode, suffix) {
    const temp = `${path}.${suffix}-${process.pid}-${randomBytes(8).toString('hex')}`;
    assertSafePath(temp);
    writeFileSync(temp, bytes, { flag: 'wx', mode });
    chmodSync(temp, mode);
    return temp;
}
function publishGitignoreNoClobber(source, target) {
    try {
        linkSync(source, target);
    }
    catch (error) {
        if (error?.code === 'EEXIST')
            throw Object.assign(new Error('.gitignore changed during atomic publication'), { cause: error, exitCode: EXIT.INTEGRITY });
        throw error;
    }
}
function applyGitignore(tx) {
    if (Buffer.compare(tx.original, tx.next) === 0)
        return;
    if (!sameGitignoreStat(tx.path, tx.originalStat))
        throw Object.assign(new Error('.gitignore changed during init preflight'), { exitCode: EXIT.INTEGRITY });
    if (!tx.existed) {
        safeWriteNoClobber(tx.path, tx.next, tx.mode);
        tx.published = gitignoreIdentity(tx.path);
        tx.applied = true;
        return;
    }
    tx.tempPath = createGitignoreTemp(tx.path, tx.next, tx.mode, 'avpax-next');
    tx.backupPath = `${tx.path}.avpax-backup-${process.pid}-${randomBytes(8).toString('hex')}`;
    assertSafePath(tx.backupPath);
    try {
        renameSync(tx.path, tx.backupPath);
        if (!sameGitignoreStat(tx.backupPath, tx.originalStat) || !readFileSync(tx.backupPath).equals(tx.original)) {
            try {
                publishGitignoreNoClobber(tx.backupPath, tx.path);
                unlinkSync(tx.backupPath);
                tx.backupPath = undefined;
            }
            catch (error) {
                tx.retainedBackup = true;
                throw Object.assign(new Error('.gitignore changed during atomic swap'), { cause: error, exitCode: EXIT.INTEGRITY });
            }
            throw Object.assign(new Error('.gitignore changed during atomic swap'), { exitCode: EXIT.INTEGRITY });
        }
        publishGitignoreNoClobber(tx.tempPath, tx.path);
        tx.published = gitignoreIdentity(tx.path);
        tx.applied = true;
    }
    catch (error) {
        if (tx.backupPath && existsSync(tx.backupPath)) {
            if (!existsSync(tx.path)) {
                try {
                    publishGitignoreNoClobber(tx.backupPath, tx.path);
                    unlinkSync(tx.backupPath);
                    tx.backupPath = undefined;
                }
                catch {
                    tx.retainedBackup = true;
                }
            }
            else if (!tx.retainedBackup)
                tx.retainedBackup = true;
        }
        if (tx.retainedBackup && tx.backupPath && existsSync(tx.backupPath)) {
            const recoveryPath = tx.backupPath;
            throw Object.assign(new Error(`.gitignore changed during atomic publication; original .gitignore retained at ${recoveryPath}`), {
                cause: error,
                exitCode: EXIT.INTEGRITY,
                nextAction: `Recover the original .gitignore; original .gitignore retained at ${recoveryPath}.`
            });
        }
        throw error;
    }
    finally {
        if (tx.tempPath && existsSync(tx.tempPath)) {
            try {
                unlinkSync(tx.tempPath);
            }
            catch { }
        }
        tx.tempPath = undefined;
    }
}
function restoreGitignore(tx) {
    if (!tx.applied)
        return;
    if (tx.existed && tx.backupPath && existsSync(tx.backupPath)) {
        if (tx.published && sameGitignoreStat(tx.path, tx.published)) {
            unlinkSync(tx.path);
        }
        if (!existsSync(tx.path)) {
            try {
                publishGitignoreNoClobber(tx.backupPath, tx.path);
                unlinkSync(tx.backupPath);
                tx.backupPath = undefined;
            }
            catch {
                tx.retainedBackup = true;
            }
        }
        return;
    }
    if (!tx.existed && tx.published && existsSync(tx.path) && sameGitignoreStat(tx.path, tx.published))
        unlinkSync(tx.path);
}
function finalizeGitignore(tx) {
    if (tx.tempPath && existsSync(tx.tempPath)) {
        try {
            unlinkSync(tx.tempPath);
        }
        catch { }
        tx.tempPath = undefined;
    }
    if (tx.backupPath && existsSync(tx.backupPath) && tx.published && sameGitignoreStat(tx.path, tx.published)) {
        unlinkSync(tx.backupPath);
        tx.backupPath = undefined;
    }
}
function recordOwned(path, owned) { const st = lstatSync(path); owned.push({ path, dev: st.dev, ino: st.ino, directory: st.isDirectory() }); }
function ensureOwnedDirectory(path, owned) {
    assertSafePath(path);
    if (existsSync(path)) {
        const st = lstatSync(path);
        if (!st.isDirectory() || st.isSymbolicLink())
            throw Object.assign(new Error(`unsafe init directory: ${path}`), { exitCode: EXIT.INVALID });
        return;
    }
    const missing = [];
    let cursor = resolve(path);
    while (!existsSync(cursor)) {
        missing.push(cursor);
        const parent = dirname(cursor);
        if (parent === cursor)
            break;
        cursor = parent;
    }
    for (const item of missing.reverse()) {
        assertSafePath(item);
        try {
            mkdirSync(item, { mode: 0o700 });
        }
        catch (error) {
            if (error?.code === 'EEXIST')
                throw Object.assign(new Error(`managed directory appeared during init: ${item}`), { cause: error, exitCode: EXIT.INTEGRITY });
            throw error;
        }
        recordOwned(item, owned);
    }
}
function removeOwned(owned) {
    for (const entry of [...owned].reverse()) {
        try {
            if (!existsSync(entry.path))
                continue;
            const st = lstatSync(entry.path);
            if (st.dev !== entry.dev || st.ino !== entry.ino)
                continue;
            if (entry.directory) {
                if (st.isDirectory() && readdirSync(entry.path).length === 0)
                    rmdirSync(entry.path);
            }
            else if (st.isFile())
                unlinkSync(entry.path);
        }
        catch { /* never remove an object whose ownership cannot be proven */ }
    }
}
function copyTreeNoClobber(source, target, owned) {
    assertSafePath(source);
    assertSafePath(target);
    const sourceStat = lstatSync(source);
    if (sourceStat.isSymbolicLink())
        throw Object.assign(new Error(`unsafe Action source symlink: ${source}`), { exitCode: EXIT.INVALID });
    if (sourceStat.isDirectory()) {
        try {
            mkdirSync(target, { mode: sourceStat.mode & 0o777 });
        }
        catch (error) {
            if (error?.code === 'EEXIST')
                throw Object.assign(new Error(`Action target appeared during init: ${target}`), { cause: error, exitCode: EXIT.INTEGRITY });
            throw error;
        }
        recordOwned(target, owned);
        for (const name of readdirSync(source).sort())
            copyTreeNoClobber(join(source, name), join(target, name), owned);
        return;
    }
    if (!sourceStat.isFile())
        throw Object.assign(new Error(`unsupported Action source object: ${source}`), { exitCode: EXIT.INVALID });
    safeWriteNoClobber(target, readFileSync(source), sourceStat.mode & 0o777);
    recordOwned(target, owned);
}
function formatMode(flags) { const requested = textFlag(flags, 'format', 'auto'); if (requested === 'human')
    return 'human'; if (requested === 'json')
    return 'json'; return process.stdout.isTTY && !process.env.CI && !process.env.GITHUB_ACTIONS ? 'human' : 'json'; }
function formatModeFromArgv(argv) {
    const index = argv.findIndex((item) => item === '--format' || item.startsWith('--format='));
    const requested = index < 0 ? undefined : (argv[index].includes('=') ? argv[index].split('=', 2)[1] : argv[index + 1]);
    if (requested === 'human')
        return 'human';
    if (requested === 'json')
        return 'json';
    return process.stdout.isTTY && !process.env.CI && !process.env.GITHUB_ACTIONS ? 'human' : 'json';
}
function resultEnvelope(value, command) {
    const raw = value && typeof value === 'object' ? { ...value } : {};
    const code = Number.isInteger(raw.exitCode) ? raw.exitCode : (raw.verdict === 'FAIL' ? EXIT.FAIL : raw.verdict === 'REVIEW' ? EXIT.REVIEW : EXIT.PASS);
    const outcome = raw.outcome ?? raw.verdict ?? (code === 0 ? 'SUCCESS' : code === 10 ? 'REVIEW' : code === 20 ? 'FAIL' : 'ERROR');
    const coverage = raw.coverage && typeof raw.coverage === 'object' ? { complete: raw.coverage.complete === true, gapCount: Number.isInteger(raw.coverage.gapCount) ? raw.coverage.gapCount : 0 } : { complete: raw.coverage === 'complete', gapCount: 0 };
    const changes = Array.isArray(raw.changes) ? raw.changes : (raw.changes && typeof raw.changes === 'object' && Number.isInteger(raw.changes.total) ? raw.changes : { critical: 0, material: 0, total: 0 });
    const stable = (p) => typeof p === 'string' && typeof raw.project === 'string' ? (pathRelative(raw.project, p) || '.').replaceAll('\\', '/') : (typeof p === 'string' ? p : null);
    const evidence = raw.evidence && typeof raw.evidence === 'object' ? { runId: raw.evidence.runId ?? null, path: stable(raw.evidence.path), manifestDigest: raw.evidence.manifestDigest ?? null, attestationPath: stable(raw.evidence.attestationPath) } : { runId: null, path: null, manifestDigest: null, attestationPath: null };
    return { ...raw, output: stable(raw.output), schemaVersion: 1, command, outcome, exitCode: code, reasonCodes: Array.isArray(raw.reasonCodes) ? raw.reasonCodes : [], summary: typeof raw.summary === 'string' ? raw.summary : `${command} completed`, nextAction: typeof raw.nextAction === 'string' ? raw.nextAction : (outcome === 'PASS' || outcome === 'SUCCESS' ? 'No action required.' : 'Inspect the evidence and resolve the reported findings before release.'), project: typeof raw.project === 'string' ? raw.project : null, releaseDigest: typeof raw.releaseDigest === 'string' ? raw.releaseDigest : null, baselineDigest: typeof raw.baselineDigest === 'string' ? raw.baselineDigest : null, coverage, changes, evidence };
}
const RESULT_FIELDS = new Set(['schemaVersion', 'command', 'outcome', 'exitCode', 'reasonCodes', 'summary', 'nextAction', 'project', 'releaseDigest', 'baselineDigest', 'coverage', 'changes', 'evidence', 'verdict', 'output', 'baselinePath', 'outputDir', 'fingerprint', 'standards', 'retrieved', 'localCatalogVersion', 'localArtifacts', 'localArtifactDigestManifest', 'localArtifactDigests', 'catalogDigests', 'data', 'surfaceChanges', 'surfaceSummary', 'changesDetail', 'reason', 'valid', 'baselineReleaseDigest', 'checkedAt', 'policyDigest', 'configDigest', 'authorityDigest', 'surfaceDigest', 'changesDigest', 'checksDigest', 'bomDigest', 'evidenceManifestDigest', 'requiredChecks', 'completedChecks', 'limitations', 'baselineTrust', 'approvalPath', 'approvalDigest', 'approverKeyId', 'acceptedBy', 'approvalMode', 'identityProof', 'humanPresenceVerified', 'trustedKeyPath', 'agentGate']);
const DIGEST = /^[0-9a-f]{64}$/;
function closedObject(value, fields, required, label) { if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error(`invalid ${label}`); for (const key of Object.keys(value))
    if (!fields.has(key))
        throw new Error(`unrecognized ${label} field: ${key}`); for (const key of required)
    if (!(key in value))
        throw new Error(`missing ${label} field: ${key}`); }
function optionalDigest(value, label) { if (value !== null && value !== undefined && (typeof value !== 'string' || !DIGEST.test(value)))
    throw new Error(`invalid ${label}`); }
function validateLocation(value, label) { closedObject(value, new Set(['line', 'jsonPointer']), [], label); if (value.line !== undefined && (!Number.isInteger(value.line) || value.line < 1))
    throw new Error(`invalid ${label}.line`); if (value.jsonPointer !== undefined && typeof value.jsonPointer !== 'string')
    throw new Error(`invalid ${label}.jsonPointer`); }
function validateProvenance(value, label) { closedObject(value, new Set(['detector', 'source', 'location', 'evidenceSha256', 'confidence']), ['detector', 'source', 'location', 'evidenceSha256', 'confidence'], label); if (typeof value.detector !== 'string' || typeof value.source !== 'string' || typeof value.confidence !== 'string' || typeof value.evidenceSha256 !== 'string' || !DIGEST.test(value.evidenceSha256))
    throw new Error(`invalid ${label}`); validateLocation(value.location, `${label}.location`); }
function validateAuthority(value, label) { closedObject(value, new Set(['id', 'actor', 'action', 'resource', 'effect', 'scope', 'constraints', 'trustBoundary', 'severity', 'materiality', 'provenance', 'riskMappings']), ['id', 'actor', 'action', 'resource', 'effect', 'scope', 'constraints', 'trustBoundary', 'severity', 'materiality', 'provenance', 'riskMappings'], label); for (const key of ['id', 'actor', 'action', 'resource', 'effect', 'scope', 'trustBoundary'])
    if (typeof value[key] !== 'string')
        throw new Error(`invalid ${label}.${key}`); if (!Array.isArray(value.constraints) || value.constraints.some((x) => typeof x !== 'string'))
    throw new Error(`invalid ${label}.constraints`); if (!['low', 'medium', 'high', 'critical'].includes(value.severity) || !['none', 'material', 'critical'].includes(value.materiality))
    throw new Error(`invalid ${label}.classification`); validateProvenance(value.provenance, `${label}.provenance`); closedObject(value.riskMappings, new Set(['owasp', 'nist']), ['owasp', 'nist'], `${label}.riskMappings`); if (!Array.isArray(value.riskMappings.owasp) || value.riskMappings.owasp.some((x) => typeof x !== 'string') || !Array.isArray(value.riskMappings.nist) || value.riskMappings.nist.some((x) => typeof x !== 'string'))
    throw new Error(`invalid ${label}.riskMappings`); }
function validateSurface(value, label) { closedObject(value, new Set(['id', 'kind', 'name', 'source', 'location', 'evidence', 'confidence']), ['id', 'kind', 'name', 'source', 'location', 'evidence', 'confidence'], label); for (const key of ['id', 'kind', 'name', 'source', 'confidence'])
    if (typeof value[key] !== 'string')
        throw new Error(`invalid ${label}.${key}`); validateLocation(value.location, `${label}.location`); closedObject(value.evidence, new Set(['sha256', 'method']), ['sha256', 'method'], `${label}.evidence`); if (typeof value.evidence.sha256 !== 'string' || !DIGEST.test(value.evidence.sha256) || typeof value.evidence.method !== 'string')
    throw new Error(`invalid ${label}.evidence`); if (!['observed', 'declared', 'inferred', 'unknown'].includes(value.confidence))
    throw new Error(`invalid ${label}.confidence`); }
function validateSummary(value, label) { const fields = new Set(['added', 'removed', 'expanded', 'contracted', 'modified', 'unchanged', 'unknown', 'critical', 'material']); closedObject(value, fields, [...fields], label); for (const key of fields)
    if (!Number.isInteger(value[key]) || value[key] < 0)
        throw new Error(`invalid ${label}.${key}`); }
function validateChange(value, label) { closedObject(value, new Set(['type', 'before', 'authority', 'critical', 'material']), ['type', 'critical', 'material'], label); if (!['added', 'removed', 'expanded', 'contracted', 'modified', 'unchanged', 'unknown'].includes(value.type) || typeof value.critical !== 'boolean' || typeof value.material !== 'boolean')
    throw new Error(`invalid ${label}`); if (value.before !== undefined)
    validateAuthority(value.before, `${label}.before`); if (value.authority !== undefined)
    validateAuthority(value.authority, `${label}.authority`); }
function validateSurfaceChange(value, label) { closedObject(value, new Set(['type', 'kind', 'before', 'after', 'material', 'critical']), ['type', 'kind', 'material', 'critical'], label); if (!['added', 'removed', 'expanded', 'contracted', 'modified', 'unchanged', 'unknown'].includes(value.type) || typeof value.kind !== 'string' || typeof value.material !== 'boolean' || typeof value.critical !== 'boolean')
    throw new Error(`invalid ${label}`); if (value.before !== null)
    validateSurface(value.before, `${label}.before`); if (value.after !== null)
    validateSurface(value.after, `${label}.after`); }
function validateGap(value, label) { closedObject(value, new Set(['code', 'source', 'evidenceSha256']), ['code', 'source'], label); if (typeof value.code !== 'string' || typeof value.source !== 'string')
    throw new Error(`invalid ${label}`); optionalDigest(value.evidenceSha256, `${label}.evidenceSha256`); }
function validateData(value) { closedObject(value, new Set(['authoritySummary', 'surfaceSummary', 'informational']), ['authoritySummary', 'surfaceSummary', 'informational'], 'data'); validateSummary(value.authoritySummary, 'data.authoritySummary'); validateSummary(value.surfaceSummary, 'data.surfaceSummary'); if (value.informational !== true)
    throw new Error('invalid data.informational'); }
function validateAgentGateResult(value) {
    closedObject(value, new Set(['sessionId', 'registered', 'active', 'pass', 'review', 'fail', 'recordsDigest', 'omissionDetection', 'agents']), ['sessionId', 'registered', 'active', 'pass', 'review', 'fail', 'recordsDigest', 'omissionDetection', 'agents'], 'agentGate');
    if (typeof value.sessionId !== 'string' || !value.sessionId || value.omissionDetection !== 'orchestrator-declared-only')
        throw new Error('invalid agentGate');
    for (const key of ['registered', 'active', 'pass', 'review', 'fail'])
        if (!Number.isInteger(value[key]) || value[key] < 0)
            throw new Error(`invalid agentGate.${key}`);
    optionalDigest(value.recordsDigest, 'agentGate.recordsDigest');
    if (!Array.isArray(value.agents) || value.agents.length !== value.registered)
        throw new Error('invalid agentGate.agents');
    value.agents.forEach((agent, index) => { closedObject(agent, new Set(['agentId', 'parentAgentId', 'role', 'state', 'verdict']), ['agentId', 'parentAgentId', 'role', 'state', 'verdict'], `agentGate.agents[${index}]`); if (typeof agent.agentId !== 'string' || !agent.agentId || agent.parentAgentId !== null && typeof agent.parentAgentId !== 'string' || typeof agent.role !== 'string' || !agent.role || !['ACTIVE', 'COMPLETED'].includes(agent.state) || agent.verdict !== null && !['PASS', 'REVIEW', 'FAIL'].includes(agent.verdict))
        throw new Error(`invalid agentGate.agents[${index}]`); });
}
export function validateCliResult(value) {
    closedObject(value, RESULT_FIELDS, ['schemaVersion', 'command', 'outcome', 'exitCode', 'reasonCodes', 'summary', 'nextAction', 'project', 'releaseDigest', 'baselineDigest', 'coverage', 'changes', 'evidence'], 'CLI result');
    if (value.schemaVersion !== 1 || typeof value.command !== 'string' || !['SUCCESS', 'PASS', 'REVIEW', 'FAIL', 'ERROR'].includes(value.outcome) || ![0, 10, 20, 30, 40, 50, 70].includes(value.exitCode) || !Array.isArray(value.reasonCodes) || value.reasonCodes.some((x) => typeof x !== 'string') || typeof value.summary !== 'string' || typeof value.nextAction !== 'string')
        throw new Error('invalid CLI result envelope');
    if (value.project !== null && typeof value.project !== 'string')
        throw new Error('invalid CLI result project');
    optionalDigest(value.releaseDigest, 'releaseDigest');
    optionalDigest(value.baselineDigest, 'baselineDigest');
    closedObject(value.coverage, new Set(['complete', 'gapCount']), ['complete', 'gapCount'], 'coverage');
    if (typeof value.coverage.complete !== 'boolean' || !Number.isInteger(value.coverage.gapCount) || value.coverage.gapCount < 0)
        throw new Error('invalid CLI result coverage');
    if (Array.isArray(value.changes))
        value.changes.forEach((change, index) => validateChange(change, `changes[${index}]`));
    else {
        closedObject(value.changes, new Set(['critical', 'material', 'total']), ['critical', 'material', 'total'], 'changes');
        for (const key of ['critical', 'material', 'total'])
            if (!Number.isInteger(value.changes[key]) || value.changes[key] < 0)
                throw new Error(`invalid changes.${key}`);
    }
    closedObject(value.evidence, new Set(['runId', 'path', 'manifestDigest', 'attestationPath']), ['runId', 'path', 'manifestDigest', 'attestationPath'], 'evidence');
    for (const key of ['runId', 'path', 'attestationPath'])
        if (value.evidence[key] !== null && typeof value.evidence[key] !== 'string')
            throw new Error(`invalid evidence.${key}`);
    optionalDigest(value.evidence.manifestDigest, 'evidence.manifestDigest');
    if (value.verdict !== undefined && !['PASS', 'REVIEW', 'FAIL'].includes(value.verdict))
        throw new Error('invalid verdict');
    for (const key of ['output', 'baselinePath', 'outputDir', 'fingerprint', 'retrieved', 'localCatalogVersion', 'localArtifactDigestManifest', 'reason', 'checkedAt', 'approvalPath', 'trustedKeyPath'])
        if (value[key] !== undefined && typeof value[key] !== 'string' && !(key === 'output' && value[key] === null))
            throw new Error(`invalid ${key}`);
    if (value.valid !== undefined && typeof value.valid !== 'boolean')
        throw new Error('invalid valid');
    if (value.baselineTrust !== undefined && !['PROVISIONAL', 'APPROVED', 'LEGACY_ASSERTED'].includes(value.baselineTrust))
        throw new Error('invalid baselineTrust');
    for (const key of ['approvalDigest', 'approverKeyId'])
        if (value[key] !== undefined)
            optionalDigest(value[key], key);
    if (value.acceptedBy !== undefined && value.acceptedBy !== null && (typeof value.acceptedBy !== 'string' || !value.acceptedBy.trim()))
        throw new Error('invalid acceptedBy');
    if (value.approvalMode !== undefined && value.approvalMode !== null && !['interactive-terminal', 'noninteractive-explicit'].includes(value.approvalMode))
        throw new Error('invalid approvalMode');
    if (value.identityProof !== undefined && value.identityProof !== null && value.identityProof !== 'key-possession-only')
        throw new Error('invalid identityProof');
    if (value.humanPresenceVerified !== undefined && value.humanPresenceVerified !== null && value.humanPresenceVerified !== false)
        throw new Error('invalid humanPresenceVerified');
    if (value.standards !== undefined) {
        if (!Array.isArray(value.standards))
            throw new Error('invalid standards');
        value.standards.forEach((entry, index) => { closedObject(entry, new Set(['id', 'version', 'status', 'retrieved', 'url', 'localSchema', 'localSchemaSha256', 'statementType', 'mappingRevision']), ['id', 'version', 'status', 'retrieved', 'url'], `standards[${index}]`); for (const key of ['id', 'version', 'status', 'retrieved', 'url', 'localSchema', 'localSchemaSha256', 'statementType', 'mappingRevision'])
            if (entry[key] !== undefined && typeof entry[key] !== 'string')
                throw new Error(`invalid standards[${index}].${key}`); });
    }
    if (value.localArtifacts !== undefined && (!Array.isArray(value.localArtifacts) || value.localArtifacts.some((x) => typeof x !== 'string')))
        throw new Error('invalid localArtifacts');
    if (value.localArtifactDigests !== undefined) {
        closedObject(value.localArtifactDigests, new Set(['cyclonedx', 'catalogs', 'mappingRevision']), ['cyclonedx', 'catalogs', 'mappingRevision'], 'localArtifactDigests');
        if (typeof value.localArtifactDigests.cyclonedx !== 'string' || typeof value.localArtifactDigests.mappingRevision !== 'string')
            throw new Error('invalid localArtifactDigests');
        closedObject(value.localArtifactDigests.catalogs, new Set(['authority', 'detectors', 'standards', 'schemas']), ['authority', 'detectors', 'standards', 'schemas'], 'localArtifactDigests.catalogs');
        for (const key of ['authority', 'detectors', 'standards', 'schemas'])
            if (typeof value.localArtifactDigests.catalogs[key] !== 'string')
                throw new Error(`invalid localArtifactDigests.catalogs.${key}`);
    }
    if (value.catalogDigests !== undefined) {
        closedObject(value.catalogDigests, new Set(['authority', 'detectors', 'standards', 'schemas']), ['authority', 'detectors', 'standards', 'schemas'], 'catalogDigests');
        for (const key of ['authority', 'detectors', 'standards', 'schemas'])
            if (typeof value.catalogDigests[key] !== 'string')
                throw new Error(`invalid catalogDigests.${key}`);
    }
    if (value.data !== undefined)
        validateData(value.data);
    if (value.surfaceChanges !== undefined) {
        if (!Array.isArray(value.surfaceChanges))
            throw new Error('invalid surfaceChanges');
        value.surfaceChanges.forEach((change, index) => validateSurfaceChange(change, `surfaceChanges[${index}]`));
    }
    if (value.surfaceSummary !== undefined)
        validateSummary(value.surfaceSummary, 'surfaceSummary');
    if (value.changesDetail !== undefined) {
        if (!Array.isArray(value.changesDetail))
            throw new Error('invalid changesDetail');
        value.changesDetail.forEach((change, index) => validateChange(change, `changesDetail[${index}]`));
    }
    if (value.agentGate !== undefined)
        validateAgentGateResult(value.agentGate);
    for (const key of ['baselineReleaseDigest', 'policyDigest', 'configDigest', 'authorityDigest', 'surfaceDigest', 'changesDigest', 'checksDigest', 'bomDigest', 'evidenceManifestDigest'])
        if (value[key] !== undefined)
            optionalDigest(value[key], key);
    if (value.checkedAt !== undefined && value.checkedAt !== 'deterministic')
        throw new Error('invalid checkedAt');
    for (const key of ['requiredChecks', 'completedChecks'])
        if (value[key] !== undefined && (!Array.isArray(value[key]) || value[key].some((x) => typeof x !== 'string')))
            throw new Error(`invalid ${key}`);
    if (value.limitations !== undefined && (!Array.isArray(value.limitations) || value.limitations.some((x, index) => { try {
        validateGap(x, `limitations[${index}]`);
        return false;
    }
    catch {
        return true;
    } })))
        throw new Error('invalid limitations');
}
function outcomeLabel(result) { return result.outcome === 'SUCCESS' ? 'SUCCESS' : result.outcome ?? 'ERROR'; }
function humanPath(value) { return typeof value === 'string' && value ? value : null; }
function humanReasonCodes(result) { return Array.isArray(result.reasonCodes) && result.reasonCodes.length ? result.reasonCodes.join(', ') : ''; }
export function renderHuman(result, detail = '') {
    const lines = [`AVPax ${result.command} — ${outcomeLabel(result)} (exit ${result.exitCode})`];
    const evidence = result.evidence?.path ? humanPath(result.evidence.path) : null;
    const release = humanPath(result.releaseDigest);
    const baseline = humanPath(result.baselineDigest);
    if (result.command === 'init') {
        if (result.reasonCodes?.includes('init.already-initialized'))
            lines.push('✓ AVPax is already initialized; no files changed');
        else
            lines.push('✓ Configuration, policy, provisional baseline, Action, and workflow prepared');
        lines.push('✓ Generated runs, pointers, local keys, and release evidence are covered by .gitignore');
        if (result.coverage?.complete)
            lines.push('✓ Initial static discovery completed with complete coverage');
        else
            lines.push(`! Initial discovery requires review (${result.coverage?.gapCount ?? 0} coverage gap(s))`);
        if (baseline)
            lines.push(`✓ Reference baseline recorded: ${baseline}`);
        if (result.baselineTrust === 'PROVISIONAL')
            lines.push('! Baseline trust: PROVISIONAL; a trusted-key signature is required before release PASS');
    }
    else if (result.command === 'scan') {
        lines.push('✓ Deterministic static scan completed');
        if (result.coverage?.complete)
            lines.push('✓ Discovery coverage is complete');
        else
            lines.push(`! Discovery coverage is incomplete (${result.coverage?.gapCount ?? 0} gap(s)); scan remains informational`);
    }
    else if (result.command === 'verify') {
        if (release)
            lines.push('✓ Release inputs were scanned and evidence was written');
        if (result.exitCode === EXIT.PASS)
            lines.push('✓ Release check PASS; baseline and policy checks passed; policy gate is open');
        else if (result.exitCode === EXIT.REVIEW)
            lines.push('! Release check requires human review before deployment');
        else if (result.exitCode === EXIT.FAIL)
            lines.push('✗ Release check FAIL; policy gate blocked this candidate');
        if (result.baselineTrust)
            lines.push(`Baseline trust: ${result.baselineTrust}`);
    }
    else if (result.command === 'approve') {
        lines.push('✓ The exact baseline digest was approved with a protected Ed25519 key');
        if (result.acceptedBy)
            lines.push(`Signer label (self-asserted): ${result.acceptedBy}`);
        if (result.approverKeyId)
            lines.push(`Approver key: ${result.approverKeyId}`);
        if (result.approvalMode)
            lines.push(`Approval input mode: ${result.approvalMode}`);
        if (result.identityProof)
            lines.push('Identity proof: key possession only');
        if (result.humanPresenceVerified === false)
            lines.push('Human presence verified: no');
    }
    else if (result.command === 'agent') {
        const gate = result.agentGate;
        if (gate) {
            lines.push(`Agent session: ${gate.sessionId}`);
            lines.push(`Agents: ${gate.registered} registered, ${gate.active} active, ${gate.pass} PASS, ${gate.review} REVIEW, ${gate.fail} FAIL`);
            lines.push('Coverage boundary: orchestrator-declared agents only');
        }
    }
    else if (result.command === 'diff') {
        lines.push('✓ Baseline/candidate comparison completed');
        lines.push('! Diff is informational; its process result remains PASS/0 even when findings are critical');
    }
    else if (result.command === 'baseline')
        lines.push('✓ Reference baseline written; trusted-key approval remains a separate step');
    else if (result.command === 'keygen')
        lines.push('✓ Encrypted local signing key pair generated');
    else if (result.command === 'verify-attestation')
        lines.push(result.exitCode === EXIT.PASS ? '✓ Offline attestation signature and evidence verified' : '✗ Offline attestation integrity verification failed');
    else if (result.command === 'standards')
        lines.push('✓ Offline standards catalog loaded');
    if (result.changes && !Array.isArray(result.changes))
        lines.push(`Changes: ${result.changes.critical ?? 0} critical, ${result.changes.material ?? 0} material, ${result.changes.total ?? 0} total`);
    if (evidence)
        lines.push(`Evidence: ${evidence}`);
    if (release)
        lines.push(`Release SHA-256: ${release}`);
    if (baseline)
        lines.push(`Baseline SHA-256: ${baseline}`);
    const reasons = humanReasonCodes(result);
    if (reasons)
        lines.push(`Reasons: ${reasons}`);
    lines.push(`Next: ${result.nextAction}`);
    if (detail && !['init', 'verify', 'diff'].includes(result.command))
        lines.push(`Detail: ${detail}`);
    return lines.join('\n');
}
export function emit(value, human, flags, command = 'unknown') { const normalized = resultEnvelope(value, command); validateCliResult(normalized); if (formatMode(flags) === 'json')
    process.stdout.write(`${JSON.stringify(normalized, null, 2)}\n`);
else
    process.stderr.write(`${renderHuman(normalized, human)}\n`); return normalized; }
export function renderCliError(argv, error) { const message = error instanceof Error ? error.message : String(error); const code = typeof error?.exitCode === 'number' ? error.exitCode : EXIT.INTERNAL; const nextAction = typeof error?.nextAction === 'string' ? error.nextAction : 'Correct the command or input and retry.'; const normalized = resultEnvelope({ outcome: 'ERROR', exitCode: code, reasonCodes: ['cli.error'], summary: message, nextAction }, argv[0] ?? 'unknown'); validateCliResult(normalized); if (formatModeFromArgv(argv) === 'json') {
    process.stdout.write(`${JSON.stringify(normalized)}\n`);
    console.error(`avpax: ${message}`);
}
else
    process.stderr.write(`${renderHuman(normalized, message)}\n`); }
function uniqueRun(project, digest, onCreate) { const base = resolve(project, '.avpax/release-check/runs'); assertSafePath(base); if (!existsSync(base)) {
    mkdirSync(base, { recursive: true, mode: 0o700 });
    onCreate?.(base);
}
else if (!lstatSync(base).isDirectory() || lstatSync(base).isSymbolicLink())
    throw Object.assign(new Error('unsafe evidence runs directory'), { exitCode: EXIT.INVALID }); for (let i = 0; i < 8; i++) {
    const p = join(base, `${new Date().toISOString().replaceAll(':', '').replaceAll('.', '')}-${digest.slice(0, 12)}-${randomBytes(4).toString('hex')}`);
    try {
        mkdirSync(p, { recursive: false, mode: 0o700 });
        onCreate?.(p);
        return p;
    }
    catch { /* retry */ }
} throw Object.assign(new Error('could not allocate unique evidence run'), { exitCode: EXIT.INTERNAL }); }
function updatePointer(project, name, output, result, noClobber = false, onCreate) { const dir = resolve(project, '.avpax/release-check'); assertSafePath(dir); if (!existsSync(dir))
    mkdirSync(dir, { recursive: true, mode: 0o700 }); const path = join(dir, name); const hint = pathRelative(resolve(project), resolve(output)).replaceAll('\\', '/') || '.'; const value = { schemaVersion: 1, output: hint, releaseDigest: result.releaseDigest ?? null, updatedAt: 'deterministic' }; if (noClobber) {
    writeJsonNoClobber(path, value);
    onCreate?.(path);
    return;
} const tmp = `${path}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`; writeFileSync(tmp, `${JSON.stringify(value)}\n`, { flag: 'wx', mode: 0o644 }); renameSync(tmp, path); }
function ignoreManagedCoverageGaps(result) { if (result?.coverage?.gaps) {
    result.coverage.gaps = result.coverage.gaps.filter((gap) => !['.github/actions/avpax-release-check', '.github/workflows'].includes(gap.source));
    result.coverage.complete = result.coverage.gaps.length === 0;
} return result; }
function scanProject(root, config, extraIgnored = []) { return ignoreManagedCoverageGaps(rawScanProject(root, config, extraIgnored)); }
function readPolicy(path) { const p = path ? loadJson(resolve(path)) : createPolicy(); validatePolicy(p); return p; }
async function passphrase(value) { if (value)
    return value; if (!process.stdin.isTTY)
    return undefined; const rl = createInterface({ input: process.stdin, output: process.stderr }); try {
    return await rl.question('Passphrase: ');
}
finally {
    rl.close();
} }
const APPROVAL_REQUIREMENT = { schemaVersion: 1, required: true, mechanism: 'signed-ed25519-dsse-v1' };
const approvalRequirementPath = (project) => resolve(project, '.avpax/release-check/baseline-approval-required.json');
const defaultApprovalPath = (baselinePath) => resolve(dirname(baselinePath), 'baseline.approval.dsse.json');
const defaultTrustedKeyPath = (baselinePath) => resolve(dirname(baselinePath), 'trusted-approver.pem');
function validateApprovalRequirement(path) {
    assertSafePath(path);
    const value = loadJson(path);
    const keys = Object.keys(value ?? {}).sort();
    if (canonicalJson(keys) !== canonicalJson(['mechanism', 'required', 'schemaVersion']) || value.schemaVersion !== 1 || value.required !== true || value.mechanism !== 'signed-ed25519-dsse-v1')
        throw Object.assign(new Error('invalid baseline approval requirement'), { exitCode: EXIT.INTEGRITY });
}
function assessBaselineTrust(project, baselinePath, requestedApproval, requestedKey) {
    const approvalPath = resolve(requestedApproval ?? defaultApprovalPath(baselinePath));
    const trustedKeyPath = resolve(requestedKey ?? defaultTrustedKeyPath(baselinePath));
    assertSafePath(approvalPath);
    assertSafePath(trustedKeyPath);
    const requirement = approvalRequirementPath(project);
    const baseline = loadJson(baselinePath);
    validateBaseline(baseline);
    const signedMode = baseline.trustMode === 'signed-approval-v1' || existsSync(requirement);
    if (!signedMode)
        return { baselineTrust: 'LEGACY_ASSERTED', approvalPath, trustedKeyPath, approvalDigest: null, approverKeyId: null, acceptedBy: null, approvalMode: null, identityProof: null, humanPresenceVerified: null };
    if (existsSync(requirement))
        validateApprovalRequirement(requirement);
    if (!existsSync(approvalPath) || !existsSync(trustedKeyPath))
        return { baselineTrust: 'PROVISIONAL', reasonCode: 'baseline.approval-required', approvalPath, trustedKeyPath, approvalDigest: null, approverKeyId: null, acceptedBy: null, approvalMode: null, identityProof: null, humanPresenceVerified: null };
    const verified = verifyBaselineApprovalFile(approvalPath, baselinePath, trustedKeyPath);
    if (!verified.valid)
        throw Object.assign(new Error(`baseline approval integrity failure: ${verified.reason ?? 'unknown reason'}`), { exitCode: EXIT.INTEGRITY });
    if (!verified.bound)
        return { baselineTrust: 'PROVISIONAL', reasonCode: 'baseline.approval-stale', approvalPath, trustedKeyPath, approvalDigest: verified.approvalDigest ?? null, approverKeyId: verified.approverKeyId ?? null, acceptedBy: verified.acceptedBy ?? null, approvalMode: verified.approvalMode ?? null, identityProof: verified.identityProof ?? null, humanPresenceVerified: verified.humanPresenceVerified ?? null };
    return { baselineTrust: 'APPROVED', approvalPath, trustedKeyPath, approvalDigest: verified.approvalDigest ?? null, approverKeyId: verified.approverKeyId ?? null, acceptedBy: verified.acceptedBy ?? null, approvalMode: verified.approvalMode ?? null, identityProof: verified.identityProof ?? null, humanPresenceVerified: verified.humanPresenceVerified ?? null, approvalEnvelope: loadJson(approvalPath) };
}
async function explicitApproverLabel(flags) {
    const supplied = textFlag(flags, 'accepted-by') ?? process.env.AVPAX_APPROVER;
    if (supplied?.trim())
        return supplied.trim();
    if (!process.stdin.isTTY)
        throw Object.assign(new Error('approve requires --accepted-by <label> in non-interactive use'), { exitCode: EXIT.INVALID });
    const rl = createInterface({ input: process.stdin, output: process.stderr });
    try {
        const answer = (await rl.question('Approver label (self-asserted): ')).trim();
        if (!answer)
            throw Object.assign(new Error('an approver label is required'), { exitCode: EXIT.INVALID });
        return answer;
    }
    finally {
        rl.close();
    }
}
async function confirmExactBaseline(flags, baseline, digest) {
    const supplied = textFlag(flags, 'confirm');
    if (supplied !== undefined) {
        if (supplied !== digest)
            throw Object.assign(new Error('--confirm must equal the exact baseline SHA-256'), { exitCode: EXIT.INTEGRITY });
        return 'noninteractive-explicit';
    }
    if (!process.stdin.isTTY)
        throw Object.assign(new Error(`approve requires --confirm ${digest} in non-interactive use`), { exitCode: EXIT.INVALID });
    process.stderr.write(`\nBaseline approval review\n\nSHA-256: ${digest}\nRelease: ${baseline.releaseDigest}\nAuthorities (${baseline.authorities.length}):\n${baseline.authorities.map((authority) => `- ${authority.action} (${authority.effect}, ${authority.severity})`).join('\n') || '- none'}\n\n`);
    const expected = `APPROVE ${digest.slice(0, 12)}`;
    const rl = createInterface({ input: process.stdin, output: process.stderr });
    try {
        const answer = (await rl.question(`Type ${expected}: `)).trim();
        if (answer !== expected)
            throw Object.assign(new Error('baseline approval was not confirmed'), { exitCode: EXIT.INVALID });
    }
    finally {
        rl.close();
    }
    return 'interactive-terminal';
}
const SAFE_AGENT_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const agentError = (message, exitCode = EXIT.INVALID) => Object.assign(new Error(message), { exitCode });
function agentId(value, label) { if (!value || !SAFE_AGENT_ID.test(value))
    throw agentError(`${label} must match ${SAFE_AGENT_ID}`); return value; }
function agentGateDirectory(project, sessionId) { const path = resolve(project, '.avpax/release-check/runs/agent-gate', sessionId); assertSafePath(path); return path; }
function agentBeginPath(project, sessionId, id) { return join(agentGateDirectory(project, sessionId), `${id}.begin.json`); }
function agentEndPath(project, sessionId, id) { return join(agentGateDirectory(project, sessionId), `${id}.end.json`); }
const recordDigest = (value) => createHash('sha256').update(canonicalJson(value)).digest('hex');
function validateAgentBeginRecord(value) {
    const keys = ['agentId', 'parentAgentId', 'role', 'schemaVersion', 'sessionId', 'startedReleaseDigest', 'taskDigest'];
    if (!value || typeof value !== 'object' || Array.isArray(value) || canonicalJson(Object.keys(value).sort()) !== canonicalJson(keys) || value.schemaVersion !== 1 || !SAFE_AGENT_ID.test(value.sessionId) || !SAFE_AGENT_ID.test(value.agentId) || value.parentAgentId !== null && !SAFE_AGENT_ID.test(value.parentAgentId) || typeof value.role !== 'string' || !value.role.trim() || value.role.length > 128 || !DIGEST.test(value.taskDigest) || !DIGEST.test(value.startedReleaseDigest))
        throw agentError('invalid agent begin record', EXIT.INTEGRITY);
}
function validateAgentEndRecord(value) {
    const keys = ['agentId', 'baselineTrust', 'beginDigest', 'evidenceManifestDigest', 'reasonCodes', 'releaseDigest', 'schemaVersion', 'sessionId', 'verdict'];
    if (!value || typeof value !== 'object' || Array.isArray(value) || canonicalJson(Object.keys(value).sort()) !== canonicalJson(keys) || value.schemaVersion !== 1 || !SAFE_AGENT_ID.test(value.sessionId) || !SAFE_AGENT_ID.test(value.agentId) || !DIGEST.test(value.beginDigest) || !['PASS', 'REVIEW', 'FAIL'].includes(value.verdict) || !Array.isArray(value.reasonCodes) || value.reasonCodes.some((code) => typeof code !== 'string') || !DIGEST.test(value.releaseDigest) || !DIGEST.test(value.evidenceManifestDigest) || !['PROVISIONAL', 'APPROVED', 'LEGACY_ASSERTED'].includes(value.baselineTrust))
        throw agentError('invalid agent end record', EXIT.INTEGRITY);
}
function readAgentRecord(path, kind) {
    assertSafePath(path);
    if (!existsSync(path) || lstatSync(path).isSymbolicLink() || !lstatSync(path).isFile())
        throw agentError(`agent ${kind} record is unavailable or unsafe`, EXIT.INTEGRITY);
    const value = loadJson(path);
    if (kind === 'begin')
        validateAgentBeginRecord(value);
    else
        validateAgentEndRecord(value);
    return value;
}
function agentGateSnapshot(project, sessionId) {
    const dir = agentGateDirectory(project, sessionId);
    const empty = () => ({ sessionId, registered: 0, active: 0, pass: 0, review: 0, fail: 0, recordsDigest: null, omissionDetection: 'orchestrator-declared-only', agents: [] });
    if (!existsSync(dir))
        return empty();
    const st = lstatSync(dir);
    if (!st.isDirectory() || st.isSymbolicLink())
        throw agentError('agent gate directory is unsafe', EXIT.INTEGRITY);
    const names = readdirSync(dir).sort();
    if (names.some((name) => !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}\.(?:begin|end)\.json$/.test(name)))
        throw agentError('unexpected file in agent gate directory', EXIT.INTEGRITY);
    const beginNames = names.filter((name) => name.endsWith('.begin.json'));
    const beginIds = new Set(beginNames.map((name) => name.slice(0, -'.begin.json'.length)));
    const endIds = names.filter((name) => name.endsWith('.end.json')).map((name) => name.slice(0, -'.end.json'.length));
    if (endIds.some((id) => !beginIds.has(id)))
        throw agentError('agent completion has no matching begin record', EXIT.INTEGRITY);
    const records = beginNames.map((name) => { const begin = readAgentRecord(join(dir, name), 'begin'); if (begin.sessionId !== sessionId || begin.agentId !== name.slice(0, -'.begin.json'.length))
        throw agentError('agent begin record binding mismatch', EXIT.INTEGRITY); const endPath = agentEndPath(project, sessionId, begin.agentId); const end = existsSync(endPath) ? readAgentRecord(endPath, 'end') : null; if (end && (end.sessionId !== sessionId || end.agentId !== begin.agentId || end.beginDigest !== recordDigest(begin)))
        throw agentError('agent end record binding mismatch', EXIT.INTEGRITY); return { begin, end }; });
    const ids = new Set(records.map(({ begin }) => begin.agentId));
    for (const { begin } of records)
        if (begin.parentAgentId && (!ids.has(begin.parentAgentId) || begin.parentAgentId === begin.agentId))
            throw agentError('agent parent binding is invalid', EXIT.INTEGRITY);
    const visit = (id, trail = new Set()) => { if (trail.has(id))
        throw agentError('agent parent cycle detected', EXIT.INTEGRITY); const record = records.find(({ begin }) => begin.agentId === id); if (!record?.begin.parentAgentId)
        return; const next = new Set(trail); next.add(id); visit(record.begin.parentAgentId, next); };
    for (const id of ids)
        visit(id);
    const agents = records.map(({ begin, end }) => ({ agentId: begin.agentId, parentAgentId: begin.parentAgentId, role: begin.role, state: end ? 'COMPLETED' : 'ACTIVE', verdict: end?.verdict ?? null })).sort((a, b) => Buffer.from(a.agentId).compare(Buffer.from(b.agentId)));
    const snapshot = { sessionId, registered: agents.length, active: agents.filter((agent) => agent.state === 'ACTIVE').length, pass: agents.filter((agent) => agent.verdict === 'PASS').length, review: agents.filter((agent) => agent.verdict === 'REVIEW').length, fail: agents.filter((agent) => agent.verdict === 'FAIL').length, recordsDigest: records.length ? recordDigest(records.map(({ begin, end }) => ({ begin, end }))) : null, omissionDetection: 'orchestrator-declared-only', agents };
    return snapshot;
}
function agentGateDecision(snapshot) {
    if (!snapshot.registered)
        return { verdict: 'REVIEW', exitCode: EXIT.REVIEW, reasonCodes: ['agent-gate.none-registered'] };
    if (snapshot.fail)
        return { verdict: 'FAIL', exitCode: EXIT.FAIL, reasonCodes: ['agent-gate.agent-failed'] };
    if (snapshot.active)
        return { verdict: 'REVIEW', exitCode: EXIT.REVIEW, reasonCodes: ['agent-gate.agent-active'] };
    if (snapshot.review)
        return { verdict: 'REVIEW', exitCode: EXIT.REVIEW, reasonCodes: ['agent-gate.agent-review'] };
    return { verdict: 'PASS', exitCode: EXIT.PASS, reasonCodes: ['agent-gate.clean'] };
}
function currentAgentRelease(project) { const configPath = resolve(project, 'avpax.release.yaml'); const config = existsSync(configPath) ? loadYamlOrJson(configPath) : { version: 1 }; validateConfig(config); return scanProject(project, config).release.releaseDigest; }
export async function runCli(argv) {
    const a = args(argv);
    const command = a.positional.shift();
    if (!command || command === 'help') {
        usage();
        return;
    }
    rejectUnknown(command, a.flags);
    rejectGrammar(command, a.flags);
    validatePositionals(command, a.positional);
    validateFormat(a.flags);
    if (a.flags.help === true) {
        usage(command);
        return;
    }
    if (command === 'standards') {
        const c = authorityCatalog();
        emit({ schemaVersion: 1, command: 'standards', outcome: 'SUCCESS', exitCode: 0, reasonCodes: [], summary: 'Standards catalog loaded offline', standards: c.standards, retrieved: '2026-08-08', localCatalogVersion: c.version, localArtifacts: c.localArtifacts, localArtifactDigestManifest: c.localArtifactDigestManifest, localArtifactDigests: c.localArtifactDigests, catalogDigests: c.catalogDigests }, 'Standards catalog loaded offline', a.flags, command);
        return;
    }
    if (command === 'agent') {
        const operation = a.positional[0];
        if (!['begin', 'end', 'status'].includes(operation))
            throw agentError('agent operation must be begin, end, or status');
        const project = resolve(a.positional[1] ?? '.');
        assertSafePath(project);
        const sessionId = agentId(textFlag(a.flags, 'session') ?? process.env.AVPAX_AGENT_SESSION, '--session');
        if (operation === 'begin') {
            const id = agentId(textFlag(a.flags, 'agent'), '--agent');
            const parent = textFlag(a.flags, 'parent');
            const parentId = parent === undefined ? null : agentId(parent, '--parent');
            const role = textFlag(a.flags, 'role');
            const task = textFlag(a.flags, 'task');
            if (!role?.trim() || role.length > 128)
                throw agentError('--role is required and must be at most 128 characters');
            if (!task?.trim() || task.length > 4096)
                throw agentError('--task is required and must be at most 4096 characters');
            if (a.flags.evidence !== undefined)
                throw agentError('--evidence is valid only for agent end');
            if (parentId) {
                const parentPath = agentBeginPath(project, sessionId, parentId);
                if (!existsSync(parentPath))
                    throw agentError('parent agent must be registered before its child');
                readAgentRecord(parentPath, 'begin');
            }
            const begin = { schemaVersion: 1, sessionId, agentId: id, parentAgentId: parentId, role: role.trim(), taskDigest: createHash('sha256').update(task).digest('hex'), startedReleaseDigest: currentAgentRelease(project) };
            const path = agentBeginPath(project, sessionId, id);
            if (existsSync(agentEndPath(project, sessionId, id)))
                throw agentError('completed agent identifiers cannot be reused', EXIT.INTEGRITY);
            if (existsSync(path)) {
                const existing = readAgentRecord(path, 'begin');
                if (canonicalJson(existing) !== canonicalJson(begin))
                    throw agentError('agent identifier is already registered with different inputs', EXIT.INTEGRITY);
            }
            else
                writeJsonNoClobber(path, begin);
            const snapshot = agentGateSnapshot(project, sessionId);
            emit({ command, outcome: 'SUCCESS', exitCode: EXIT.PASS, reasonCodes: ['agent-gate.registered'], summary: `Registered agent ${id} in session ${sessionId}`, nextAction: 'Run the agent task, run avpax verify for the resulting project state, then attach that evidence with avpax agent end.', project, releaseDigest: begin.startedReleaseDigest, agentGate: snapshot }, `Registered agent ${id}`, a.flags, command);
            return;
        }
        if (operation === 'end') {
            if (a.flags.parent !== undefined || a.flags.role !== undefined || a.flags.task !== undefined)
                throw agentError('--parent, --role, and --task are valid only for agent begin');
            const id = agentId(textFlag(a.flags, 'agent'), '--agent');
            const evidenceRaw = textFlag(a.flags, 'evidence');
            if (!evidenceRaw)
                throw agentError('--evidence is required for agent end');
            const evidenceDir = resolve(evidenceRaw);
            assertSafePath(evidenceDir);
            const begin = readAgentRecord(agentBeginPath(project, sessionId, id), 'begin');
            verifyEvidenceManifest(evidenceDir, true);
            const decision = loadJson(join(evidenceDir, 'decision.json'));
            const manifest = loadJson(join(evidenceDir, 'evidence-manifest.json'));
            const release = loadJson(join(evidenceDir, 'release-index.json'));
            if (!['PASS', 'REVIEW', 'FAIL'].includes(decision.verdict) || !['PROVISIONAL', 'APPROVED', 'LEGACY_ASSERTED'].includes(decision.baselineTrust) || !Array.isArray(decision.reasonCodes) || decision.reasonCodes.some((code) => typeof code !== 'string') || !DIGEST.test(manifest.manifestDigest) || !DIGEST.test(release.releaseDigest))
                throw agentError('agent completion requires evidence from avpax verify', EXIT.INTEGRITY);
            const currentReleaseDigest = currentAgentRelease(project);
            if (release.releaseDigest !== currentReleaseDigest || decision.releaseDigest !== currentReleaseDigest)
                throw agentError('agent evidence does not cover the current project state; run avpax verify again', EXIT.INTEGRITY);
            const end = { schemaVersion: 1, sessionId, agentId: id, beginDigest: recordDigest(begin), verdict: decision.verdict, reasonCodes: [...decision.reasonCodes], releaseDigest: currentReleaseDigest, evidenceManifestDigest: manifest.manifestDigest, baselineTrust: decision.baselineTrust };
            const path = agentEndPath(project, sessionId, id);
            if (existsSync(path)) {
                const existing = readAgentRecord(path, 'end');
                if (canonicalJson(existing) !== canonicalJson(end))
                    throw agentError('agent completion already exists with different evidence', EXIT.INTEGRITY);
            }
            else
                writeJsonNoClobber(path, end);
            const snapshot = agentGateSnapshot(project, sessionId);
            const emitted = emit({ command, outcome: end.verdict, verdict: end.verdict, exitCode: end.verdict === 'PASS' ? EXIT.PASS : end.verdict === 'REVIEW' ? EXIT.REVIEW : EXIT.FAIL, reasonCodes: [`agent-gate.agent-${end.verdict.toLowerCase()}`, ...end.reasonCodes], summary: `Recorded ${end.verdict} evidence for agent ${id}`, nextAction: end.verdict === 'PASS' ? 'Register or complete the remaining agents, then run avpax agent status.' : 'Resolve the attached AVPax findings, create fresh evidence, and use a new agent identifier for the new work attempt.', project, releaseDigest: end.releaseDigest, baselineTrust: end.baselineTrust, agentGate: snapshot }, `Recorded ${end.verdict} evidence for agent ${id}`, a.flags, command);
            if (emitted.exitCode !== EXIT.PASS)
                throw Object.assign(new Error(`agent completion ${end.verdict}`), { exitCode: emitted.exitCode, cliResultEmitted: true });
            return;
        }
        if (a.flags.agent !== undefined || a.flags.parent !== undefined || a.flags.role !== undefined || a.flags.task !== undefined || a.flags.evidence !== undefined)
            throw agentError('agent status accepts only --session and --format');
        const snapshot = agentGateSnapshot(project, sessionId);
        const gate = agentGateDecision(snapshot);
        const emitted = emit({ command, outcome: gate.verdict, verdict: gate.verdict, exitCode: gate.exitCode, reasonCodes: gate.reasonCodes, summary: `Agent gate ${gate.verdict} for session ${sessionId}`, nextAction: gate.verdict === 'PASS' ? 'Run the final avpax verify and continue normal release review.' : 'Complete active agents or resolve their attached REVIEW/FAIL evidence.', project, agentGate: snapshot }, `Agent gate ${gate.verdict}`, a.flags, command);
        if (emitted.exitCode !== EXIT.PASS)
            throw Object.assign(new Error(`agent gate ${gate.verdict}`), { exitCode: emitted.exitCode, cliResultEmitted: true });
        return;
    }
    if (command === 'init') {
        const project = projectArg(a);
        assertSafePath(project);
        if (a.flags['accepted-by'] !== undefined || process.env.AVPAX_ACCEPTED_BY)
            throw Object.assign(new Error('init creates a provisional baseline and cannot approve it; run init without --accepted-by, then use avpax approve after human review'), { exitCode: EXIT.INVALID });
        const avpax = resolve(project, '.avpax/release-check');
        const configPath = resolve(project, 'avpax.release.yaml');
        const policyPath = resolve(avpax, 'policy.json');
        const examplePath = resolve(avpax, 'baseline.example.json');
        const baselinePath = resolve(avpax, 'baseline.json');
        const approvalRequirement = approvalRequirementPath(project);
        const actionTarget = resolve(project, '.github/actions/avpax-release-check');
        const workflow = resolve(project, '.github/workflows/avpax-release-check.yml');
        const pointerPaths = ['latest.json', 'latest-attempt.json', 'latest-pass.json', 'latest-successful.json'].map((name) => resolve(avpax, name));
        const establishedTargets = [configPath, policyPath, examplePath, baselinePath, actionTarget, workflow];
        const present = establishedTargets.filter(existsSync);
        if (present.length === establishedTargets.length) {
            validateConfig(loadYamlOrJson(configPath));
            validatePolicy(loadJson(policyPath));
            const baseline = loadJson(baselinePath);
            validateBaseline(baseline);
            const trust = assessBaselineTrust(project, baselinePath);
            const digest = createHash('sha256').update(readFileSync(baselinePath)).digest('hex');
            emit({ command, outcome: 'SUCCESS', exitCode: EXIT.PASS, reasonCodes: ['init.already-initialized'], summary: 'AVPax is already initialized; no files changed', nextAction: trust.baselineTrust === 'PROVISIONAL' ? 'Review the baseline, then run avpax approve.' : 'Run avpax verify.', project, releaseDigest: baseline.releaseDigest, baselineDigest: digest, baselineTrust: trust.baselineTrust, approvalPath: pathRelative(project, trust.approvalPath).replaceAll('\\', '/'), approvalDigest: trust.approvalDigest ?? null, approverKeyId: trust.approverKeyId ?? null, acceptedBy: trust.acceptedBy ?? null, approvalMode: trust.approvalMode ?? null, identityProof: trust.identityProof ?? null, humanPresenceVerified: trust.humanPresenceVerified ?? null, trustedKeyPath: pathRelative(project, trust.trustedKeyPath).replaceAll('\\', '/'), coverage: { complete: true, gapCount: 0 }, changes: { critical: 0, material: 0, total: 0 } }, 'AVPax is already initialized; no files changed', a.flags, command);
            return;
        }
        if (present.length > 0 || existsSync(approvalRequirement))
            throw Object.assign(new Error(`partial or conflicting AVPax initialization; refusing changes: ${present[0] ?? approvalRequirement}`), { exitCode: EXIT.INVALID });
        const gitignoreTx = prepareGitignore(project);
        for (const p of [configPath, policyPath, examplePath, baselinePath, approvalRequirement, actionTarget, workflow, ...pointerPaths])
            assertSafePath(p);
        const configText = `version: 1\nproject: ${JSON.stringify(a.positional[1] ?? 'ai-application')}\ninclude:\n  - .\nexclude:\n  - .git\n  - node_modules\n  - .github/actions/avpax-release-check\n  - .github/workflows\npolicy:\n  denyCriticalExpansion: true\n  denyMaterialExpansion: true\n  reviewUnknown: true\n`;
        const actionSource = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../.github/actions/avpax-release-check');
        const workflowText = 'name: AVPax release check\n\non: [push, pull_request]\n\npermissions:\n  contents: read\n\njobs:\n  avpax:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683\n      - id: avpax\n        uses: ./.github/actions/avpax-release-check\n        with:\n          target: .\n          baseline: .avpax/release-check/baseline.json\n          policy: .avpax/release-check/policy.json\n          output: release-evidence\n          review-behavior: fail\n      - if: always()\n        uses: actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02\n        with:\n          name: avpax-release-evidence\n          path: release-evidence\n          if-no-files-found: warn\n';
        const owned = [];
        const rollback = () => { restoreGitignore(gitignoreTx); removeOwned(owned); };
        try {
            ensureOwnedDirectory(project, owned);
            ensureOwnedDirectory(avpax, owned);
            ensureOwnedDirectory(dirname(actionTarget), owned);
            ensureOwnedDirectory(dirname(workflow), owned);
            safeWriteNoClobber(configPath, configText, 0o644);
            recordOwned(configPath, owned);
            writeJsonNoClobber(policyPath, createPolicy());
            recordOwned(policyPath, owned);
            writeJsonNoClobber(examplePath, { schemaVersion: '1', note: 'Create a reference with avpax baseline, then approve the exact digest separately with avpax approve.' });
            recordOwned(examplePath, owned);
            writeJsonNoClobber(approvalRequirement, APPROVAL_REQUIREMENT);
            recordOwned(approvalRequirement, owned);
            if (existsSync(actionSource))
                copyTreeNoClobber(actionSource, actionTarget, owned);
            safeWriteNoClobber(workflow, workflowText, 0o644);
            recordOwned(workflow, owned);
            applyGitignore(gitignoreTx);
            const config = loadYamlOrJson(configPath);
            validateConfig(config);
            const policy = createPolicy();
            const initial = ignoreManagedCoverageGaps(scanProject(project, config));
            const initialOut = uniqueRun(project, initial.release.releaseDigest, (path) => recordOwned(path, owned));
            const initialPolicyDecision = { schemaVersion: '1', verdict: initial.coverage.complete ? 'PASS' : 'REVIEW', reasonCodes: initial.coverage.complete ? ['gate.clean'] : ['coverage.incomplete'], exitCode: initial.coverage.complete ? EXIT.PASS : EXIT.REVIEW, baselineReleaseDigest: null, checkedAt: 'deterministic', coverage: initial.coverage.complete ? 'complete' : 'incomplete' };
            const initialDecision = applyBaselineTrust(initialPolicyDecision, { baselineTrust: 'PROVISIONAL', reasonCode: 'baseline.approval-required' });
            const initialEvidence = makeEvidencePackage(initial, initialOut, config, policy, initialDecision, undefined, undefined, { noClobber: true, onCreate: (path) => recordOwned(path, owned) });
            const baseline = baselineFromEvidence(initialEvidence.output);
            baseline.acceptanceLabel = 'provisional-initial-baseline';
            baseline.trustMode = 'signed-approval-v1';
            createBaseline(baseline, baselinePath, 'provisional:init', null, true);
            recordOwned(baselinePath, owned);
            const digest = createHash('sha256').update(readFileSync(baselinePath)).digest('hex');
            const evidenceInfo = { runId: initialEvidence.output.split('/').pop(), path: initialEvidence.output, manifestDigest: loadJson(join(initialEvidence.output, 'evidence-manifest.json')).manifestDigest, attestationPath: null };
            const pointer = (name) => { const path = resolve(avpax, name); if (existsSync(path))
                updatePointer(project, name, initialEvidence.output, initial.release);
            else
                updatePointer(project, name, initialEvidence.output, initial.release, true, (created) => recordOwned(created, owned)); };
            pointer('latest.json');
            pointer('latest-attempt.json');
            emit({ command, outcome: 'SUCCESS', exitCode: EXIT.PASS, reasonCodes: ['init.provisional-baseline-created', ...(initial.coverage.complete ? [] : ['coverage.incomplete'])], summary: `Initialized AVPax with a provisional baseline in ${project}`, nextAction: 'Review the baseline, then run avpax approve. Agents and CI may run verify, but the release gate remains REVIEW until approval.', project, releaseDigest: initial.release.releaseDigest, baselineDigest: digest, baselineTrust: 'PROVISIONAL', approvalPath: pathRelative(project, defaultApprovalPath(baselinePath)).replaceAll('\\', '/'), approvalDigest: null, approverKeyId: null, acceptedBy: null, trustedKeyPath: pathRelative(project, defaultTrustedKeyPath(baselinePath)).replaceAll('\\', '/'), coverage: { complete: initial.coverage.complete, gapCount: initial.coverage.gaps.length }, changes: { critical: 0, material: 0, total: 0 }, evidence: evidenceInfo }, `Initialized AVPax in ${project} with a provisional baseline`, a.flags, command);
            finalizeGitignore(gitignoreTx);
            return;
        }
        catch (error) {
            if (!error?.cliResultEmitted)
                rollback();
            throw error;
        }
    }
    if (command === 'approve') {
        if (process.env.CI || process.env.GITHUB_ACTIONS)
            throw Object.assign(new Error('baseline approval is disabled when standard CI environment markers are present; approve outside that job with a protected key'), { exitCode: EXIT.INVALID });
        const project = projectArg(a);
        assertSafePath(project);
        const baselinePath = resolve(textFlag(a.flags, 'baseline', resolve(project, '.avpax/release-check/baseline.json')));
        const approvalPath = resolve(textFlag(a.flags, 'output', defaultApprovalPath(baselinePath)));
        const trustedKeyPath = resolve(textFlag(a.flags, 'trusted-key', defaultTrustedKeyPath(baselinePath)));
        for (const path of [baselinePath, approvalPath, trustedKeyPath])
            assertSafePath(path);
        if (!existsSync(baselinePath))
            throw Object.assign(new Error(`baseline is unavailable: ${baselinePath}`), { exitCode: EXIT.INCOMPLETE });
        const baseline = loadJson(baselinePath);
        validateBaseline(baseline);
        const baselineDigest = createHash('sha256').update(readFileSync(baselinePath)).digest('hex');
        const requirement = approvalRequirementPath(project);
        if (existsSync(requirement))
            validateApprovalRequirement(requirement);
        if (existsSync(approvalPath) && !existsSync(trustedKeyPath))
            throw Object.assign(new Error('baseline approval exists without its trusted approver key'), { exitCode: EXIT.INTEGRITY });
        if (existsSync(approvalPath) && existsSync(trustedKeyPath) && textFlag(a.flags, 'supersede') === undefined) {
            const existing = verifyBaselineApprovalFile(approvalPath, baselinePath, trustedKeyPath);
            if (existing.valid && existing.bound) {
                if (!existsSync(requirement))
                    writeJsonNoClobber(requirement, APPROVAL_REQUIREMENT);
                emit({ command, outcome: 'SUCCESS', exitCode: EXIT.PASS, reasonCodes: ['baseline.already-approved'], summary: 'This exact baseline is already approved; no approval files changed', nextAction: 'Run avpax verify.', project, releaseDigest: baseline.releaseDigest, baselineDigest, baselineTrust: 'APPROVED', approvalPath: pathRelative(project, approvalPath).replaceAll('\\', '/'), approvalDigest: existing.approvalDigest ?? null, approverKeyId: existing.approverKeyId ?? null, acceptedBy: existing.acceptedBy ?? null, approvalMode: existing.approvalMode ?? null, identityProof: existing.identityProof ?? null, humanPresenceVerified: existing.humanPresenceVerified ?? null, trustedKeyPath: pathRelative(project, trustedKeyPath).replaceAll('\\', '/'), coverage: { complete: true, gapCount: 0 }, changes: { critical: 0, material: 0, total: 0 } }, 'This exact baseline is already approved; no approval files changed', a.flags, command);
                return;
            }
            throw Object.assign(new Error(`existing approval cannot be replaced implicitly: ${existing.reason ?? 'approval does not bind this baseline'}; supply --supersede <current-approval-sha256> after review`), { exitCode: existing.valid ? EXIT.INVALID : EXIT.INTEGRITY });
        }
        let supersedesApproval = null;
        if (existsSync(approvalPath)) {
            const currentDigest = createHash('sha256').update(readFileSync(approvalPath)).digest('hex');
            const supplied = textFlag(a.flags, 'supersede');
            if (supplied !== currentDigest)
                throw Object.assign(new Error('superseded approval digest does not match the current approval'), { exitCode: EXIT.INTEGRITY });
            const current = verifyBaselineApprovalFile(approvalPath, baselinePath, existsSync(trustedKeyPath) ? trustedKeyPath : undefined);
            if (!current.valid)
                throw Object.assign(new Error(`current approval failed integrity verification: ${current.reason ?? 'unknown reason'}`), { exitCode: EXIT.INTEGRITY });
            supersedesApproval = currentDigest;
        }
        const acceptedBy = await explicitApproverLabel(a.flags);
        const approvalMode = await confirmExactBaseline(a.flags, baseline, baselineDigest);
        const phrase = await passphrase(textFlag(a.flags, 'passphrase') ?? process.env.AVPAX_APPROVAL_KEY_PASSPHRASE ?? process.env.AVPAX_KEY_PASSPHRASE);
        let privateKeyPath = resolve(textFlag(a.flags, 'sign-key', resolve(homedir(), '.config', 'avpax', 'keys', 'approval-private.pem')));
        assertSafePath(privateKeyPath);
        if (!existsSync(privateKeyPath) && a.flags['sign-key'] === undefined) {
            if (!phrase)
                throw Object.assign(new Error('a passphrase is required to create the protected approval key'), { exitCode: EXIT.INVALID });
            const keyDir = dirname(privateKeyPath);
            generateKeyPair(keyDir, phrase, 'approval');
        }
        const created = createBaselineApprovalEnvelope(baselinePath, privateKeyPath, phrase, acceptedBy, textFlag(a.flags, 'accept', 'signed-baseline-approval'), approvalMode, supersedesApproval);
        if (existsSync(trustedKeyPath)) {
            if (baselineApprovalPublicKeyId(trustedKeyPath) !== created.keyId)
                throw Object.assign(new Error('approval signing key does not match the project trusted approver key'), { exitCode: EXIT.INTEGRITY });
        }
        else
            safeWriteNoClobber(trustedKeyPath, created.publicKey, 0o644);
        if (existsSync(approvalPath))
            writeJson(approvalPath, created.envelope);
        else
            writeJsonNoClobber(approvalPath, created.envelope);
        if (!existsSync(requirement))
            writeJsonNoClobber(requirement, APPROVAL_REQUIREMENT);
        const verified = verifyBaselineApprovalFile(approvalPath, baselinePath, trustedKeyPath);
        if (!verified.valid || !verified.bound)
            throw Object.assign(new Error(`written baseline approval failed verification: ${verified.reason ?? 'unknown reason'}`), { exitCode: EXIT.INTEGRITY });
        emit({ command, outcome: 'SUCCESS', exitCode: EXIT.PASS, reasonCodes: ['baseline.approved'], summary: `Approved exact baseline ${baselineDigest}`, nextAction: 'Commit the baseline, approval requirement, trusted public key, and approval envelope; then run avpax verify.', project, releaseDigest: baseline.releaseDigest, baselineDigest, baselineTrust: 'APPROVED', approvalPath: pathRelative(project, approvalPath).replaceAll('\\', '/'), approvalDigest: verified.approvalDigest ?? null, approverKeyId: verified.approverKeyId ?? null, acceptedBy: verified.acceptedBy ?? null, approvalMode: verified.approvalMode ?? null, identityProof: verified.identityProof ?? null, humanPresenceVerified: verified.humanPresenceVerified ?? null, trustedKeyPath: pathRelative(project, trustedKeyPath).replaceAll('\\', '/'), coverage: { complete: true, gapCount: 0 }, changes: { critical: 0, material: 0, total: 0 } }, `Approved exact baseline ${baselineDigest}`, a.flags, command);
        return;
    }
    if (command === 'keygen') {
        let raw = textFlag(a.flags, 'output-dir') ?? textFlag(a.flags, 'output') ?? resolve(homedir(), '.config', 'avpax', 'keys');
        assertSafePath(raw);
        if (textFlag(a.flags, 'name'))
            process.env.AVPAX_KEY_NAME = textFlag(a.flags, 'name');
        const phrase = await passphrase(textFlag(a.flags, 'passphrase') ?? process.env.AVPAX_KEY_PASSPHRASE);
        try {
            const fingerprint = generateKeyPair(resolve(raw), phrase);
            emit({ command, outcome: 'SUCCESS', exitCode: 0, reasonCodes: [], summary: `Generated encrypted Ed25519 key pair in ${resolve(raw)}`, fingerprint, outputDir: resolve(raw) }, `Generated encrypted Ed25519 key pair in ${resolve(raw)}; fingerprint ${fingerprint}`, a.flags, command);
        }
        catch (e) {
            if (textFlag(a.flags, 'output-dir') || textFlag(a.flags, 'output') || e?.code !== 'EPERM')
                throw e;
            raw = resolve('/tmp', `avpax-${process.pid}`, 'keys');
            const fingerprint = generateKeyPair(raw, phrase);
            emit({ command, outcome: 'SUCCESS', exitCode: 0, reasonCodes: [], summary: `Generated encrypted Ed25519 key pair in ${raw}`, fingerprint, outputDir: resolve(raw) }, `Generated encrypted Ed25519 key pair in ${raw}; fingerprint ${fingerprint}`, a.flags, command);
        }
        return;
    }
    if (command === 'verify-attestation') {
        const fileRaw = a.positional[0] ?? 'attestation.dsse.json';
        assertSafePath(fileRaw);
        const pubValues = valuesFlag(a.flags, 'public-key');
        if (!pubValues.length)
            throw Object.assign(new Error('--public-key is required'), { exitCode: EXIT.INVALID });
        pubValues.forEach(assertSafePath);
        const evidence = textFlag(a.flags, 'evidence');
        const subject = textFlag(a.flags, 'subject');
        if (evidence)
            assertSafePath(evidence);
        if (subject)
            assertSafePath(subject);
        const result = verifyAttestationFile(resolve(fileRaw), pubValues.map((p) => resolve(p)), evidence, subject);
        emit({ command, outcome: result.valid ? 'PASS' : 'ERROR', exitCode: result.valid ? 0 : EXIT.INTEGRITY, reasonCodes: result.valid ? [] : ['attestation.invalid'], summary: result.valid ? 'Attestation verified offline' : result.reason ?? 'Attestation verification failed', ...result }, result.valid ? 'Attestation verified offline' : `Attestation invalid: ${result.reason ?? 'unknown reason'}`, a.flags, command);
        if (!result.valid)
            throw Object.assign(new Error(result.reason ?? 'attestation verification failed'), { exitCode: EXIT.INTEGRITY, cliResultEmitted: true });
        return;
    }
    const project = projectArg(a);
    assertSafePath(project);
    for (const flag of ['output', 'config', 'policy', 'baseline', 'approval', 'approval-key']) {
        const value = textFlag(a.flags, flag);
        if (value)
            assertSafePath(value);
    }
    const requestedOutput = textFlag(a.flags, 'output');
    let out = requestedOutput ? resolve(requestedOutput) : '';
    const configPath = resolve(textFlag(a.flags, 'config', resolve(project, 'avpax.release.yaml')));
    let config = { version: 1 };
    if (existsSync(configPath)) {
        config = loadYamlOrJson(configPath);
        validateConfig(config);
    }
    if (command === 'scan') {
        const result = ignoreManagedCoverageGaps(scanProject(project, config, out && out.startsWith(project) ? [out.slice(project.length + 1).replaceAll('\\', '/')] : []));
        if (!out)
            out = uniqueRun(project, result.release.releaseDigest);
        const evidence = makeEvidencePackage(result, out, config, readPolicy(textFlag(a.flags, 'policy')), { verdict: result.coverage.complete ? 'PASS' : 'REVIEW', reasonCodes: result.coverage.complete ? ['scan.complete'] : ['coverage.incomplete'], exitCode: result.coverage.complete ? EXIT.PASS : EXIT.REVIEW });
        updatePointer(project, 'latest.json', evidence.output, result.release);
        updatePointer(project, 'latest-attempt.json', evidence.output, result.release);
        emit({ command, outcome: result.coverage.complete ? 'PASS' : 'REVIEW', exitCode: 0, reasonCodes: result.coverage.complete ? ['scan.complete'] : ['coverage.incomplete'], summary: 'Deterministic scan completed', project, releaseDigest: result.release.releaseDigest, baselineDigest: null, coverage: { complete: result.coverage.complete, gapCount: result.coverage.gaps.length }, changes: { critical: 0, material: 0, total: 0 }, evidence: { runId: evidence.output.split('/').pop(), path: evidence.output, manifestDigest: loadJson(join(evidence.output, 'evidence-manifest.json')).manifestDigest, attestationPath: null }, output: evidence.output }, `Scan completed; evidence ${evidence.output}`, a.flags, command);
        return;
    }
    if (command === 'baseline') {
        const from = textFlag(a.flags, 'from');
        const acceptanceLabel = textFlag(a.flags, 'accept');
        const acceptedBy = textFlag(a.flags, 'accepted-by');
        if (!from || !acceptanceLabel || !acceptedBy)
            throw Object.assign(new Error('baseline requires --from, --accept, and --accepted-by (the proposer identity; signed approval remains separate)'), { exitCode: EXIT.INVALID });
        assertSafePath(from);
        const evidence = baselineFromEvidence(resolve(from));
        const baselinePath = resolve(textFlag(a.flags, 'output', resolve(project, '.avpax/release-check/baseline.json')));
        assertSafePath(baselinePath);
        let strict = existsSync(approvalRequirementPath(project));
        let supersedes = null;
        if (existsSync(baselinePath)) {
            const currentBaseline = loadJson(baselinePath);
            validateBaseline(currentBaseline);
            if (currentBaseline.trustMode === 'signed-approval-v1')
                strict = true;
            const supplied = textFlag(a.flags, 'supersede');
            if (!supplied)
                throw Object.assign(new Error('--supersede <current-baseline-sha256> is required to replace an existing baseline'), { exitCode: EXIT.INVALID });
            const currentDigest = createHash('sha256').update(readFileSync(baselinePath)).digest('hex');
            if (supplied !== currentDigest)
                throw Object.assign(new Error('superseded baseline digest does not match current baseline'), { exitCode: EXIT.INTEGRITY });
            supersedes = currentDigest;
        }
        const accepted = { ...evidence, acceptanceLabel, trustMode: strict ? 'signed-approval-v1' : 'legacy-asserted-v1' };
        createBaseline(accepted, baselinePath, acceptedBy, supersedes);
        const digest = createHash('sha256').update(readFileSync(baselinePath)).digest('hex');
        emit({ command, outcome: 'SUCCESS', exitCode: 0, reasonCodes: strict ? ['baseline.proposed'] : [], summary: strict ? `Proposed reference baseline ${baselinePath}` : `Recorded legacy reference baseline ${baselinePath}`, nextAction: strict ? `Review baseline SHA-256 ${digest}, then run avpax approve.` : 'Run avpax verify.', project, releaseDigest: evidence.releaseDigest, baselinePath, baselineDigest: digest, baselineTrust: strict ? 'PROVISIONAL' : 'LEGACY_ASSERTED', approvalPath: pathRelative(project, defaultApprovalPath(baselinePath)).replaceAll('\\', '/'), approvalDigest: null, approverKeyId: null, acceptedBy, trustedKeyPath: pathRelative(project, defaultTrustedKeyPath(baselinePath)).replaceAll('\\', '/') }, strict ? `Proposed reference baseline ${baselinePath}` : `Recorded legacy reference baseline ${baselinePath}`, a.flags, command);
        return;
    }
    if (command === 'diff') {
        const baselinePath = textFlag(a.flags, 'baseline') ?? a.positional[1];
        if (!baselinePath)
            throw Object.assign(new Error('--baseline is required'), { exitCode: EXIT.INVALID });
        assertSafePath(baselinePath);
        const candidate = textFlag(a.flags, 'candidate');
        let authorities;
        let surfaces;
        if (candidate) {
            const candidateDir = resolve(candidate);
            assertSafePath(candidateDir);
            const authorityDoc = loadJson(join(candidateDir, 'authority.json'));
            const surfaceDoc = loadJson(join(candidateDir, 'surface.json'));
            authorities = authorityDoc.authorities;
            surfaces = surfaceDoc.surfaces;
        }
        else {
            const scanned = scanProject(project, config);
            authorities = scanned.authorities;
            surfaces = scanned.surfaces;
        }
        const baseline = loadJson(resolve(baselinePath));
        validateBaseline(baseline);
        const surfaceDiff = diffSurfaces(baseline.surfaces, surfaces);
        const authorityDiff = diffAuthorities(baseline.authorities, authorities);
        const diff = { ...authorityDiff, surfaceChanges: surfaceDiff.changes, surfaceSummary: surfaceDiff.summary, releaseDigest: baseline.releaseDigest };
        const output = textFlag(a.flags, 'output');
        if (output) {
            assertSafePath(output);
            writeJson(resolve(output), diff);
        }
        const critical = Boolean(diff.summary?.critical || diff.surfaceSummary?.critical);
        const material = Boolean(diff.summary?.material || diff.surfaceSummary?.material);
        const reasonCodes = critical ? ['authority.critical-expansion'] : material ? ['authority.material-expansion'] : [];
        emit({ ...diff, command, outcome: 'PASS', exitCode: EXIT.PASS, reasonCodes, summary: `Diff completed: ${diff.changes.length} authority and ${diff.surfaceChanges.length} surface changes`, changesDetail: diff.changes, changes: diff.changes, data: { authoritySummary: diff.summary, surfaceSummary: diff.surfaceSummary, informational: true } }, `Diff completed: ${diff.surfaceChanges.length} surface changes`, a.flags, command);
        return;
    }
    if (command === 'verify') {
        const baselinePath = resolve(textFlag(a.flags, 'baseline', resolve(project, '.avpax/release-check/baseline.json')));
        const policy = readPolicy(textFlag(a.flags, 'policy'));
        const result = scanProject(project, config, out && out.startsWith(project) ? [out.slice(project.length + 1).replaceAll('\\', '/')] : []);
        if (!out)
            out = uniqueRun(project, result.release.releaseDigest);
        if (!existsSync(baselinePath)) {
            const decision = { verdict: 'REVIEW', reasonCodes: ['baseline.missing'], exitCode: EXIT.REVIEW, outcome: 'REVIEW' };
            const evidence = makeEvidencePackage(result, out, config, policy, decision);
            updatePointer(project, 'latest.json', evidence.output, result.release);
            updatePointer(project, 'latest-attempt.json', evidence.output, result.release);
            const emitted = emit({ ...decision, command, summary: 'Baseline is required', project, releaseDigest: result.release.releaseDigest, evidence: { runId: evidence.output.split('/').pop(), path: evidence.output, manifestDigest: loadJson(join(evidence.output, 'evidence-manifest.json')).manifestDigest, attestationPath: null } }, 'Baseline is required', a.flags, command);
            throw Object.assign(new Error('baseline is required'), { exitCode: emitted.exitCode, cliResultEmitted: true });
        }
        const baseline = loadJson(baselinePath);
        validateBaselineCompatibility(baseline, policy, config);
        const trust = assessBaselineTrust(project, baselinePath, textFlag(a.flags, 'approval'), textFlag(a.flags, 'approval-key'));
        const surfaceChanges = diffSurfaces(baseline.surfaces ?? [], result.surfaces);
        const diff = { ...diffAuthorities(baseline.authorities, result.authorities), surfaceChanges: surfaceChanges.changes, surfaceSummary: surfaceChanges.summary };
        const policyFileDigest = (value) => createHash('sha256').update(`${canonicalJson(value)}\n`).digest('hex');
        let decision = applyBaselineTrust(policyDecision(result, diff, baseline, policy, policyFileDigest(policy)), trust);
        const signingKey = textFlag(a.flags, 'sign-key') ?? textFlag(a.flags, 'signing-key');
        if (policy.requireSignature && (!signingKey || a.flags['no-sign'] === true)) {
            decision.verdict = 'REVIEW';
            decision.reasonCodes = [...new Set([...decision.reasonCodes.filter((value) => value !== 'gate.clean'), 'attestation.required'])].sort();
            decision.exitCode = EXIT.REVIEW;
        }
        const evidence = makeEvidencePackage(result, out, config, policy, decision, baseline, diff, { baselineApproval: trust.baselineTrust === 'APPROVED' ? trust.approvalEnvelope : undefined });
        updatePointer(project, 'latest.json', evidence.output, result.release);
        updatePointer(project, 'latest-attempt.json', evidence.output, result.release);
        if (decision.exitCode === EXIT.PASS) {
            updatePointer(project, 'latest-pass.json', evidence.output, result.release);
            updatePointer(project, 'latest-successful.json', evidence.output, result.release);
        }
        if (signingKey && a.flags['no-sign'] !== true)
            signEvidence(evidence.output, resolve(signingKey), textFlag(a.flags, 'passphrase') ?? process.env.AVPAX_KEY_PASSPHRASE);
        const emitted = emit({ outcome: decision.verdict, verdict: decision.verdict, exitCode: decision.exitCode, reasonCodes: decision.reasonCodes, command, summary: `Release check ${decision.verdict}`, nextAction: decision.verdict === 'PASS' ? 'Continue normal testing and release review.' : trust.baselineTrust === 'PROVISIONAL' ? 'Review the exact baseline and sign it with a protected approval key using avpax approve.' : 'Inspect the evidence and resolve the reported findings before release.', output: evidence.output, project, releaseDigest: result.release.releaseDigest, baselineDigest: createHash('sha256').update(readFileSync(baselinePath)).digest('hex'), baselineTrust: trust.baselineTrust, approvalPath: pathRelative(project, trust.approvalPath).replaceAll('\\', '/'), approvalDigest: trust.approvalDigest ?? null, approverKeyId: trust.approverKeyId ?? null, acceptedBy: trust.acceptedBy ?? null, approvalMode: trust.approvalMode ?? null, identityProof: trust.identityProof ?? null, humanPresenceVerified: trust.humanPresenceVerified ?? null, trustedKeyPath: pathRelative(project, trust.trustedKeyPath).replaceAll('\\', '/'), coverage: { complete: result.coverage.complete, gapCount: result.coverage.gaps.length }, changes: { critical: diff.summary.critical, material: diff.summary.material, total: diff.changes.length + diff.surfaceChanges.length }, evidence: { runId: evidence.output.split('/').pop(), path: evidence.output, manifestDigest: loadJson(join(evidence.output, 'evidence-manifest.json')).manifestDigest, attestationPath: signingKey ? join(evidence.output, 'attestation.dsse.json') : null } }, `Release check ${decision.verdict}; evidence ${evidence.output}`, a.flags, command);
        if (emitted.exitCode !== EXIT.PASS)
            throw Object.assign(new Error(`release check ${decision.verdict}`), { exitCode: emitted.exitCode, cliResultEmitted: true });
        return;
    }
    throw Object.assign(new Error(`unknown command ${command}`), { exitCode: EXIT.INVALID });
}
//# sourceMappingURL=cli.js.map