import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign, verify } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, statSync, writeFileSync, chmodSync, renameSync, unlinkSync, linkSync, realpathSync } from 'node:fs';
import { dirname, extname, join, relative, resolve, sep, isAbsolute } from 'node:path';
import { parseJavaScript, walk, constantString } from './acorn-parser.js';
export const EXIT = { PASS: 0, REVIEW: 10, FAIL: 20, INVALID: 30, INTEGRITY: 40, INCOMPLETE: 50, INTERNAL: 70 };
const HASH = (value) => createHash('sha256').update(value).digest('hex');
const MAX_JSON = 10 * 1024 * 1024;
const TOOL = { name: 'avpax', version: '0.1.0', buildDigest: HASH('avpax-build-0.1.0') };
const AUTH_TAXONOMY = '1';
const CANONICALIZATION = 'jcs-sha256-v1';
/** Deterministic RFC-8785-shaped serialization for the bounded MVP data model. */
export function canonicalJson(value) {
    const seen = new Set();
    const walk = (v) => {
        if (v === null)
            return 'null';
        if (typeof v === 'string') {
            for (let i = 0; i < v.length; i++) {
                const c = v.charCodeAt(i);
                if (c >= 0xd800 && c <= 0xdbff && (i + 1 === v.length || v.charCodeAt(i + 1) < 0xdc00 || v.charCodeAt(i + 1) > 0xdfff))
                    throw new Error('invalid Unicode string');
                if (c >= 0xdc00 && c <= 0xdfff && (i === 0 || v.charCodeAt(i - 1) < 0xd800 || v.charCodeAt(i - 1) > 0xdbff))
                    throw new Error('invalid Unicode string');
            }
            return JSON.stringify(v);
        }
        if (typeof v === 'boolean')
            return v ? 'true' : 'false';
        if (typeof v === 'number') {
            if (!Number.isFinite(v))
                throw new Error('non-finite number is not canonical JSON');
            return Object.is(v, -0) ? '0' : JSON.stringify(v);
        }
        if (typeof v !== 'object' || typeof v === 'function' || typeof v === 'symbol' || typeof v === 'bigint' || v === undefined)
            throw new Error('unsupported value in canonical JSON');
        if (seen.has(v))
            throw new Error('cyclic value in canonical JSON');
        seen.add(v);
        const out = Array.isArray(v)
            ? `[${v.map(walk).join(',')}]`
            : `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${walk(v[k])}`).join(',')}}`;
        seen.delete(v);
        return out;
    };
    return walk(value);
}
class StrictJsonParser {
    text;
    i = 0;
    depth = 0;
    constructor(text) {
        this.text = text;
    }
    parse() { const value = this.value(); this.ws(); if (this.i !== this.text.length)
        throw new Error('trailing JSON data'); return value; }
    ws() { while (this.i < this.text.length && /\s/.test(this.text[this.i]))
        this.i++; }
    value() {
        this.ws();
        const c = this.text[this.i];
        if (c === '{')
            return this.object();
        if (c === '[')
            return this.array();
        if (c === '"')
            return this.string();
        if (this.text.startsWith('true', this.i)) {
            this.i += 4;
            return true;
        }
        if (this.text.startsWith('false', this.i)) {
            this.i += 5;
            return false;
        }
        if (this.text.startsWith('null', this.i)) {
            this.i += 4;
            return null;
        }
        const m = this.text.slice(this.i).match(/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/);
        if (!m)
            throw new Error('invalid JSON value');
        this.i += m[0].length;
        const n = Number(m[0]);
        if (!Number.isFinite(n))
            throw new Error('non-finite JSON number');
        return n;
    }
    string() { const start = this.i++; let escaped = false; while (this.i < this.text.length) {
        const c = this.text[this.i++];
        if (c === '\\' && !escaped) {
            escaped = true;
            continue;
        }
        if (c === '"' && !escaped)
            return JSON.parse(this.text.slice(start, this.i));
        escaped = false;
    } throw new Error('unterminated JSON string'); }
    object() { if (++this.depth > 64)
        throw new Error('JSON nesting depth exceeded'); this.i++; const out = {}; const keys = new Set(); this.ws(); if (this.text[this.i] === '}') {
        this.i++;
        this.depth--;
        return out;
    } while (true) {
        this.ws();
        if (this.text[this.i] !== '"')
            throw new Error('JSON object key must be string');
        const k = this.string();
        if (keys.has(k))
            throw new Error(`duplicate JSON key: ${k}`);
        keys.add(k);
        this.ws();
        if (this.text[this.i++] !== ':')
            throw new Error('missing JSON colon');
        out[k] = this.value();
        this.ws();
        const c = this.text[this.i++];
        if (c === '}') {
            this.depth--;
            return out;
        }
        if (c !== ',')
            throw new Error('invalid JSON object');
    } }
    array() { if (++this.depth > 64)
        throw new Error('JSON nesting depth exceeded'); this.i++; const out = []; this.ws(); if (this.text[this.i] === ']') {
        this.i++;
        this.depth--;
        return out;
    } while (true) {
        out.push(this.value());
        this.ws();
        const c = this.text[this.i++];
        if (c === ']') {
            this.depth--;
            return out;
        }
        if (c !== ',')
            throw new Error('invalid JSON array');
    } }
}
export function loadJson(path) {
    try {
        const text = readFileSync(path, 'utf8');
        if (Buffer.byteLength(text) > MAX_JSON)
            throw new Error('JSON document too large');
        return new StrictJsonParser(text).parse();
    }
    catch (e) {
        throw Object.assign(new Error(`invalid JSON: ${path}`), { cause: e, exitCode: EXIT.INVALID });
    }
}
function scalar(text) { const t = text.trim(); if (!t)
    return ''; if (t === 'true')
    return true; if (t === 'false')
    return false; if (t === 'null')
    return null; if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(t))
    return Number(t); if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'")))
    return t.slice(1, -1); if (t.startsWith('[') || t.startsWith('{'))
    return new StrictJsonParser(t).parse(); if (/[:|>&*!]/.test(t))
    throw new Error(`unsupported YAML scalar ${t}`); return t; }
export function loadYamlOrJson(path) {
    let text;
    try {
        text = readFileSync(path, 'utf8');
    }
    catch (e) {
        throw Object.assign(new Error(`cannot read configuration: ${path}`), { cause: e, exitCode: EXIT.INCOMPLETE });
    }
    try {
        return new StrictJsonParser(text).parse();
    }
    catch { /* bounded YAML subset below */ }
    try {
        const root = {};
        const stack = [{ indent: -1, value: root }];
        const lines = text.split(/\r?\n/);
        for (let idx = 0; idx < lines.length; idx++) {
            const raw = lines[idx].replace(/\s+#.*$/, '');
            if (!raw.trim())
                continue;
            const indent = raw.match(/^\s*/)?.[0].length ?? 0;
            const line = raw.trim();
            while (stack.length > 1 && indent <= stack[stack.length - 1].indent)
                stack.pop();
            const parent = stack[stack.length - 1].value;
            if (line.startsWith('- ')) {
                if (!Array.isArray(parent))
                    throw new Error('YAML array indentation unsupported');
                parent.push(scalar(line.slice(2)));
                continue;
            }
            const colon = line.indexOf(':');
            if (colon < 1)
                throw new Error('unsupported YAML syntax');
            const key = line.slice(0, colon).trim();
            const rest = line.slice(colon + 1).trim();
            if (rest)
                parent[key] = scalar(rest);
            else {
                const next = lines.slice(idx + 1).find(l => l.trim() && (l.match(/^\s*/)?.[0].length ?? 0) > indent);
                const child = next?.trim().startsWith('- ') ? [] : {};
                parent[key] = child;
                stack.push({ indent, value: child });
            }
        }
        return root;
    }
    catch (e) {
        throw Object.assign(new Error(`invalid configuration: ${path}`), { cause: e, exitCode: EXIT.INVALID });
    }
}
const bytes = (value) => Buffer.from(canonicalJson(value), 'utf8');
function rejectUnknown(value, allowed, label, exitCode = EXIT.INVALID) { if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Object.assign(new Error(`invalid ${label} schema`), { exitCode }); for (const key of Object.keys(value))
    if (!allowed.has(key))
        throw Object.assign(new Error(`unknown ${label} field: ${key}`), { exitCode }); }
export function assertSafePath(path) {
    if (path.split(/[\\/]+/).includes('..'))
        throw Object.assign(new Error(`path traversal rejected: ${path}`), { exitCode: EXIT.INVALID });
    const absolute = resolve(path);
    let cursor = sep;
    for (const part of absolute.split(sep).filter(Boolean)) {
        cursor = join(cursor, part);
        if (!existsSync(cursor))
            break;
        const st = lstatSync(cursor);
        const alias = (cursor === '/tmp' && realpathSync(cursor) === '/private/tmp') || (cursor === '/var' && realpathSync(cursor) === '/private/var');
        if (st.isSymbolicLink() && !alias)
            throw Object.assign(new Error(`symlink path component rejected: ${cursor}`), { exitCode: EXIT.INVALID });
        if (!st.isDirectory() && cursor !== absolute && !alias)
            throw Object.assign(new Error(`path component is not a directory: ${cursor}`), { exitCode: EXIT.INVALID });
    }
}
function ensureDir(path) { assertSafePath(path); mkdirSync(path, { recursive: true, mode: 0o700 }); }
function safeWrite(path, text, mode = 0o644) { assertSafePath(path); const parent = dirname(resolve(path)); ensureDir(parent); if (existsSync(path) && !lstatSync(path).isFile())
    throw Object.assign(new Error(`refusing non-file target: ${path}`), { exitCode: EXIT.INVALID }); const tmp = `${path}.tmp-${process.pid}-${Date.now()}`; try {
    writeFileSync(tmp, text, { encoding: 'utf8', mode, flag: 'wx' });
    chmodSync(tmp, mode);
    renameSync(tmp, path);
}
catch (e) {
    try {
        if (existsSync(tmp))
            unlinkSync(tmp);
    }
    catch { }
    throw e;
} }
export function writeJson(path, value) { safeWrite(path, `${canonicalJson(value)}\n`); }
/** Publish a file without replacement semantics. The final hard-link operation is atomic and fails with EEXIST if a target appeared after preflight. */
export function safeWriteNoClobber(path, text, mode = 0o644) {
    assertSafePath(path);
    const absolute = resolve(path);
    const parent = dirname(absolute);
    ensureDir(parent);
    const tmp = `${absolute}.avpax-create-${process.pid}-${randomBytes(8).toString('hex')}`;
    try {
        writeFileSync(tmp, text, { encoding: 'utf8', mode, flag: 'wx' });
        chmodSync(tmp, mode);
        linkSync(tmp, absolute);
    }
    catch (error) {
        if (error?.code === 'EEXIST')
            throw Object.assign(new Error(`managed target appeared during atomic publication: ${absolute}`), { cause: error, exitCode: EXIT.INTEGRITY });
        throw error;
    }
    finally {
        try {
            if (existsSync(tmp))
                unlinkSync(tmp);
        }
        catch { /* best effort cleanup; target publication is already atomic */ }
    }
}
export function writeJsonNoClobber(path, value, mode = 0o644) { safeWriteNoClobber(path, `${canonicalJson(value)}\n`, mode); }
const ignored = new Set(['.git', 'node_modules', 'dist', 'coverage', '.avpax']);
function safeRel(path) { const norm = path.split(sep).join('/'); if (!norm || norm === '.' || isAbsolute(norm) || norm.split('/').includes('..'))
    throw new Error(`unsafe path ${path}`); return norm; }
function inside(root, candidate) { const r = resolve(root) + sep; return resolve(candidate) === resolve(root) || resolve(candidate).startsWith(r); }
function ignoredPath(rel, extra, includeBuildArtifacts = false) { const norm = rel.split(sep).join('/'); const ignoredNames = includeBuildArtifacts ? new Set(['.git', 'node_modules', '.avpax']) : ignored; return ignoredNames.has(norm) || norm.split('/').some(part => ignoredNames.has(part)) || extra.some(x => norm === x || norm.startsWith(`${x}/`)); }
function unsignedReleaseIndex(value) { const { releaseDigest: _digest, ...unsigned } = value; return unsigned; }
export function buildReleaseIndex(root, extraIgnored = [], includeBuildArtifacts = false) { root = resolve(root); let rootStat; try {
    rootStat = lstatSync(root);
}
catch (e) {
    throw Object.assign(new Error(`release root unavailable: ${root}`), { cause: e, exitCode: EXIT.INCOMPLETE });
} if (!rootStat.isDirectory() || rootStat.isSymbolicLink())
    throw Object.assign(new Error('release root must be a directory'), { exitCode: EXIT.INCOMPLETE }); const files = []; let total = 0; const seen = new Set(); const visit = (dir, depth) => { if (depth > 64)
    throw new Error('release path depth limit exceeded'); for (const ent of readdirSync(dir, { withFileTypes: true })) {
    if (!includeBuildArtifacts && ignored.has(ent.name))
        continue;
    if (includeBuildArtifacts && (ent.name === '.git' || ent.name === 'node_modules' || ent.name === '.avpax'))
        continue;
    const abs = join(dir, ent.name);
    const rel = safeRel(relative(root, abs));
    if (ignoredPath(rel, extraIgnored, includeBuildArtifacts))
        continue;
    if (seen.has(rel))
        throw new Error(`normalized path collision: ${rel}`);
    seen.add(rel);
    const st = lstatSync(abs);
    if (st.isSymbolicLink()) {
        const target = readlinkSync(abs);
        files.push({ path: rel, sha256: HASH(Buffer.from(target)), size: Buffer.byteLength(target), mode: st.mode & 0o777, kind: 'symlink', target, escaped: !inside(root, resolve(dirname(abs), target)) });
    }
    else if (st.isDirectory())
        visit(abs, depth + 1);
    else if (st.isFile()) {
        if (st.size > 10 * 1024 * 1024)
            throw new Error(`file too large: ${rel}`);
        const before = lstatSync(abs);
        const data = readFileSync(abs);
        const after = lstatSync(abs);
        if (before.size !== after.size || before.mtimeMs !== after.mtimeMs)
            throw new Error(`file changed during scan: ${rel}`);
        total += data.length;
        if (total > 100 * 1024 * 1024)
            throw new Error('release exceeds size limit');
        files.push({ path: rel, sha256: HASH(data), size: data.length, mode: st.mode & 0o777, kind: 'file' });
    }
    else
        throw new Error(`unsupported filesystem object: ${rel}`);
} }; visit(root, 0); files.sort((a, b) => Buffer.from(a.path).compare(Buffer.from(b.path))); if (files.length > 10000)
    throw new Error('release file-count limit exceeded'); const unsigned = { schemaVersion: '1', root: '.', files }; return { ...unsigned, releaseDigest: HASH(bytes(unsigned)) }; }
const catalog = { 'invoice.read': { severity: 'low', materiality: 'none', effect: 'read', owasp: ['ASI02'] }, 'email.send': { severity: 'critical', materiality: 'critical', effect: 'send', owasp: ['ASI02', 'ASI03'] }, 'shell.execute': { severity: 'critical', materiality: 'critical', effect: 'execute', owasp: ['ASI01', 'ASI02', 'ASI05'] }, 'shell.unrestricted': { severity: 'critical', materiality: 'critical', effect: 'execute', owasp: ['ASI01', 'ASI02', 'ASI05'] }, 'payment.write': { severity: 'critical', materiality: 'critical', effect: 'financial-write', owasp: ['ASI02', 'ASI03'] }, 'identity.admin': { severity: 'critical', materiality: 'critical', effect: 'admin', owasp: ['ASI02', 'ASI03'] }, 'data.egress': { severity: 'critical', materiality: 'critical', effect: 'egress', owasp: ['ASI02', 'ASI06'] }, 'file.write': { severity: 'high', materiality: 'material', effect: 'write', owasp: ['ASI02', 'ASI05'] }, 'file.read': { severity: 'medium', materiality: 'material', effect: 'read', owasp: ['ASI02'] }, 'crypto.key.generate': { severity: 'medium', materiality: 'material', effect: 'generate', owasp: ['ASI05'] }, 'crypto.sign': { severity: 'medium', materiality: 'material', effect: 'sign', owasp: ['ASI05'] }, 'mcp.server': { severity: 'critical', materiality: 'critical', effect: 'connect', owasp: ['ASI02', 'ASI03'] } };
const alias = { send_email: 'email.send', email: 'email.send', shell: 'shell.execute', exec: 'shell.execute', invoice: 'invoice.read', payment: 'payment.write' };
const normalAction = (value) => alias[value.toLowerCase().replace(/\s+/g, '.')] ?? value.toLowerCase().replace(/\s+/g, '.');
const location = (path, text, needle) => { const i = text.indexOf(needle); return { line: i < 0 ? 1 : text.slice(0, i).split(/\r?\n/).length }; };
const severityRank = { low: 1, medium: 2, high: 3, critical: 4 };
const materialityRank = { none: 1, material: 2, critical: 3 };
function raisedOrCatalog(value, catalogValue, ranks) { if (!value)
    return catalogValue; if ((ranks[value] ?? 0) < (ranks[catalogValue] ?? 0))
    throw Object.assign(new Error('authority declaration cannot lower catalog classification'), { exitCode: EXIT.INVALID }); return value; }
function authorityFrom(action, source, loc, hash, actor = 'agent', resource = '*', confidence = 'observed', extras = {}) { const normalized = normalAction(action); const c = catalog[normalized] ?? { severity: 'medium', materiality: 'material', effect: 'unknown', owasp: ['ASI01'] }; const severity = raisedOrCatalog(extras.severity, c.severity, severityRank); const materiality = raisedOrCatalog(extras.materiality, c.materiality, materialityRank); const a = { actor, action: normalized, resource, effect: extras.effect ?? c.effect, scope: extras.scope ?? '*', constraints: extras.constraints ?? [], trustBoundary: extras.trustBoundary ?? 'application-to-external', severity, materiality, provenance: { detector: 'literal-authority-v2', source, location: loc, evidenceSha256: hash, confidence }, riskMappings: { owasp: c.owasp, nist: ['MAP', 'MEASURE'] } }; return { ...a, id: HASH(bytes(a)).slice(0, 24) }; }
function addSurface(out, kind, name, source, text, method, confidence, pointer) { const loc = location(source, text, name); out.push({ id: HASH(bytes({ kind, name, source, loc })).slice(0, 24), kind, name: `${kind}-${HASH(name).slice(0, 12)}`, source, location: { ...loc, ...(pointer ? { jsonPointer: pointer } : {}) }, evidence: { sha256: HASH(Buffer.from(text)), method }, confidence }); }
export function validateConfig(config) { rejectUnknown(config, new Set(['version', 'project', 'include', 'exclude', 'policy', 'authorities', 'subject']), 'configuration'); if (config.version !== 1 || (config.project !== undefined && typeof config.project !== 'string') || (config.include !== undefined && (!Array.isArray(config.include) || config.include.some((x) => typeof x !== 'string'))) || (config.exclude !== undefined && (!Array.isArray(config.exclude) || config.exclude.some((x) => typeof x !== 'string'))) || (config.authorities !== undefined && !Array.isArray(config.authorities)))
    throw Object.assign(new Error('invalid configuration schema'), { exitCode: EXIT.INVALID }); if (config.subject !== undefined) {
    rejectUnknown(config.subject, new Set(['kind', 'packageName', 'discoveryMode', 'runtimeRoots']), 'configuration subject');
    if (config.subject.kind !== 'npm-package' || config.subject.packageName !== '@oakinwusi/avpax' || config.subject.discoveryMode !== 'node-runtime-contract-v1' || !Array.isArray(config.subject.runtimeRoots) || config.subject.runtimeRoots.length === 0 || config.subject.runtimeRoots.some((x) => typeof x !== 'string' || x.startsWith('/') || x.split('/').includes('..')))
        throw Object.assign(new Error('invalid npm package subject configuration'), { exitCode: EXIT.INVALID });
} if (config.policy !== undefined) {
    rejectUnknown(config.policy, new Set(['denyCriticalExpansion', 'denyMaterialExpansion', 'reviewUnknown', 'requireSignature', 'warnOnlyReview']), 'configuration policy');
    if (Object.values(config.policy).some((x) => typeof x !== 'boolean'))
        throw Object.assign(new Error('invalid configuration policy'), { exitCode: EXIT.INVALID });
} if (Array.isArray(config.authorities))
    for (const a of config.authorities) {
        rejectUnknown(a, new Set(['actor', 'action', 'resource', 'effect', 'scope', 'constraints', 'trustBoundary', 'severity', 'materiality']), 'authority declaration');
        if (!a || typeof a.action !== 'string' || (a.constraints !== undefined && (!Array.isArray(a.constraints) || a.constraints.some((x) => typeof x !== 'string'))))
            throw Object.assign(new Error('invalid authority declaration'), { exitCode: EXIT.INVALID });
    } }
export function validatePolicy(policy) { rejectUnknown(policy, new Set(['version', 'denyCriticalExpansion', 'denyMaterialExpansion', 'reviewUnknown', 'requireSignature', 'warnOnlyReview']), 'policy'); if (policy.version !== 1 || typeof policy.denyCriticalExpansion !== 'boolean' || typeof policy.denyMaterialExpansion !== 'boolean' || typeof policy.reviewUnknown !== 'boolean' || typeof policy.requireSignature !== 'boolean' || (policy.warnOnlyReview !== undefined && typeof policy.warnOnlyReview !== 'boolean'))
    throw Object.assign(new Error('invalid policy schema'), { exitCode: EXIT.INVALID }); if (!policy.denyCriticalExpansion || !policy.denyMaterialExpansion || !policy.reviewUnknown)
    throw Object.assign(new Error('unsafe policy cannot disable immutable AVPax safety floors'), { exitCode: EXIT.INVALID }); }
const RELEASE_RUNTIME_ACTIONS = new Set(['file.read', 'file.write', 'crypto.key.generate', 'crypto.sign']);
function packageContractScan(root, release, config, files, gaps, authorities) {
    const roots = config.subject.runtimeRoots;
    const executable = release.files.filter(f => f.kind === 'file' && (f.path.endsWith('.js') || f.path.endsWith('.mjs') || f.path.endsWith('.cjs')) && roots.some((r) => f.path === r || f.path.startsWith(`${r}/`)));
    if (!executable.length)
        gaps.push({ code: 'runtime.empty', source: roots.join(',') });
    const declared = new Set((config.authorities ?? []).map((a) => normalAction(a.action)));
    const executablePaths = new Set(executable.map(f => f.path));
    const resolveLocalImport = (from, specifier) => {
        if (!specifier.startsWith('.'))
            return null;
        const base = resolve(root, dirname(from), specifier);
        const candidates = [base, `${base}.js`, `${base}.mjs`, `${base}.cjs`, join(base, 'index.js')];
        for (const candidate of candidates) {
            const rel = safeRel(relative(root, candidate));
            if (executablePaths.has(rel))
                return rel;
        }
        return null;
    };
    for (const file of executable) {
        const text = files[file.path] ?? readFileSync(join(root, file.path), 'utf8');
        const code = text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*|(['"`])(?:\\.|(?!\1)[^\\])*\1/g, ' ').replace(/\/(?:\\.|[^\/\\\n])+\/[gimsuy]*/g, ' ');
        if (/\b(?:eval|Function)\s*\(|\bimport\s*\(/.test(code))
            gaps.push({ code: 'runtime.dynamic', source: file.path, evidenceSha256: file.sha256 });
        if (/\b(?:fetch|WebSocket)\s*\(|node:(?:http|https|net|tls|dns|dgram)\b|from\s+['"](?:http|https|net|tls|dns|dgram)['"]/.test(text))
            gaps.push({ code: 'runtime.network', source: file.path, evidenceSha256: file.sha256 });
        if (/\bimport\s+[\s\S]{0,300}?\s+from\s+['"](?:node:)?child_process['"]|\brequire\s*\(\s*['"](?:node:)?child_process['"]\s*\)/.test(text) || /\b(?:spawn|exec|execFile|fork)\s*\(/.test(code))
            gaps.push({ code: 'runtime.process', source: file.path, evidenceSha256: file.sha256 });
        if (/node_modules\//.test(text))
            gaps.push({ code: 'runtime.external-dependency', source: file.path, evidenceSha256: file.sha256 });
        const imports = new Set();
        for (const match of text.matchAll(/\b(?:import|export)\s+(?:[\s\S]*?\sfrom\s+)?['"]([^'"]+)['"]/g))
            imports.add(match[1]);
        for (const match of text.matchAll(/\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g))
            imports.add(match[1]);
        for (const specifier of imports) {
            if (specifier.startsWith('node:'))
                continue;
            if (!specifier.startsWith('.')) {
                gaps.push({ code: 'runtime.external-import', source: `${file.path}:${specifier}`, evidenceSha256: file.sha256 });
                continue;
            }
            if (!resolveLocalImport(file.path, specifier))
                gaps.push({ code: 'runtime.import-unresolved', source: `${file.path}:${specifier}`, evidenceSha256: file.sha256 });
        }
    }
    for (const action of RELEASE_RUNTIME_ACTIONS)
        if (!declared.has(action))
            gaps.push({ code: 'runtime.undeclared', source: action });
    for (const d of config.authorities ?? [])
        if (!RELEASE_RUNTIME_ACTIONS.has(normalAction(d.action)))
            gaps.push({ code: 'runtime.unknown-declaration', source: String(d.action) });
}
const RELEASE_EXPECTED_DECLARATIONS = [
    { action: 'file.read', actor: 'tool', resource: 'operator-selected local project, configuration, evidence, and public-key files', effect: 'read', scope: 'local filesystem', constraints: ['operator-selected or AVPax-managed paths', 'no target-code execution', 'path-containment and no-follow checks'], severity: 'medium', materiality: 'material', trustBoundary: 'local filesystem', riskMappings: { owasp: ['ASI02'], nist: ['MAP', 'MEASURE'] } },
    { action: 'file.write', actor: 'tool', resource: 'AVPax-managed state, evidence, integration files, and operator-selected outputs', effect: 'write', scope: 'local filesystem', constraints: ['atomic publication where supported', 'no silent overwrite', 'path-containment and no-follow checks'], severity: 'high', materiality: 'material', trustBoundary: 'local filesystem', riskMappings: { owasp: ['ASI02', 'ASI05'], nist: ['MAP', 'MEASURE'] } },
    { action: 'crypto.key.generate', actor: 'operator', resource: 'local Ed25519 key pair', effect: 'generate', scope: 'operator-selected local key directory', constraints: ['explicit keygen command', 'encrypted private key', 'restrictive private-key mode', 'no overwrite without explicit authorization'], severity: 'medium', materiality: 'material', trustBoundary: 'local filesystem', riskMappings: { owasp: ['ASI05'], nist: ['MAP', 'MEASURE'] } },
    { action: 'crypto.sign', actor: 'operator', resource: 'bound local AVPax evidence package', effect: 'sign', scope: 'local evidence', constraints: ['explicit signing request', 'Ed25519', 'DSSE v1.0.2', 'evidence-bound predicate'], severity: 'medium', materiality: 'material', trustBoundary: 'local filesystem', riskMappings: { owasp: ['ASI05'], nist: ['MAP', 'MEASURE'] } },
];
function normalizedDeclaration(value) {
    const action = normalAction(String(value.action ?? ''));
    const expected = RELEASE_EXPECTED_DECLARATIONS.find((item) => item.action === action);
    return { action, actor: value.actor ?? expected?.actor ?? 'tool', resource: value.resource ?? expected?.resource ?? '*', effect: value.effect ?? expected?.effect ?? catalog[action]?.effect ?? 'unknown', scope: value.scope ?? expected?.scope ?? '*', constraints: Array.isArray(value.constraints) ? [...value.constraints].map(String).sort() : [...(expected?.constraints ?? [])].sort(), severity: value.severity ?? expected?.severity ?? catalog[action]?.severity ?? 'medium', materiality: value.materiality ?? expected?.materiality ?? catalog[action]?.materiality ?? 'material', trustBoundary: value.trustBoundary ?? expected?.trustBoundary ?? 'application-to-external', riskMappings: value.riskMappings ?? expected?.riskMappings ?? { owasp: catalog[action]?.owasp ?? ['ASI01'], nist: ['MAP', 'MEASURE'] } };
}
function declarationContract(config, gaps) {
    const actual = (Array.isArray(config.authorities) ? config.authorities.map(normalizedDeclaration) : []).sort((a, b) => a.action.localeCompare(b.action));
    const expected = [...RELEASE_EXPECTED_DECLARATIONS].map(normalizedDeclaration).sort((a, b) => a.action.localeCompare(b.action));
    if (canonicalJson(actual) !== canonicalJson(expected))
        gaps.push({ code: 'runtime.declaration-contract-mismatch', source: 'release/avpax-package.release.json' });
}
function nodeName(node) {
    if (!node)
        return undefined;
    if (node.type === 'Identifier')
        return String(node.name);
    if (node.type === 'MemberExpression' || node.type === 'OptionalMemberExpression') {
        const p = constantString(node.property) ?? (node.computed ? undefined : node.property?.name);
        const base = nodeName(node.object);
        return p !== undefined && base ? `${base}.${p}` : undefined;
    }
    if (node.type === 'ParenthesizedExpression')
        return nodeName(node.expression);
    return undefined;
}
function runtimeContractScan(root, release, config, files, gaps, authorities) {
    const roots = config.subject.runtimeRoots;
    const expectedRoots = ['.github/actions/avpax-release-check', 'dist'];
    if (JSON.stringify([...roots].sort()) !== JSON.stringify(expectedRoots))
        gaps.push({ code: 'runtime.roots.incompatible', source: roots.join(',') });
    let manifest;
    let binPath = 'dist/src/bin.js';
    try {
        manifest = loadJson(join(root, 'package.json'));
        const bin = typeof manifest.bin === 'string' ? { avpax: manifest.bin } : manifest.bin;
        if (manifest.name !== '@oakinwusi/avpax' || !bin || Object.keys(bin).length !== 1 || bin.avpax !== binPath)
            gaps.push({ code: 'runtime.entrypoint.invalid-bin', source: 'package.json' });
        else
            binPath = String(bin.avpax);
    }
    catch {
        gaps.push({ code: 'runtime.entrypoint.missing-manifest', source: 'package.json' });
    }
    let actionEntry = '.github/actions/avpax-release-check/index.js';
    try {
        const action = readFileSync(join(root, '.github/actions/avpax-release-check/action.yml'), 'utf8');
        const main = action.match(/^\s*main:\s*([^\s#]+)\s*$/m)?.[1];
        if (main !== 'index.js')
            gaps.push({ code: 'runtime.entrypoint.invalid-action', source: 'action.yml' });
        else
            actionEntry = `.github/actions/avpax-release-check/${main}`;
    }
    catch {
        gaps.push({ code: 'runtime.entrypoint.missing-action', source: 'action.yml' });
    }
    const allJs = release.files.filter((f) => f.kind === 'file' && /\.(?:js|mjs|cjs)$/.test(f.path));
    const executable = allJs.filter((f) => roots.some((r) => f.path === r || f.path.startsWith(`${r}/`)));
    const dataOnly = new Set(['fixtures/uncertain-agent/agent.js']);
    for (const f of allJs)
        if (!executable.some((x) => x.path === f.path) && !dataOnly.has(f.path))
            gaps.push({ code: 'runtime.unrecognized-executable', source: f.path, evidenceSha256: f.sha256 });
    if (!executable.length)
        gaps.push({ code: 'runtime.empty', source: roots.join(',') });
    const executablePaths = new Set(executable.map((f) => f.path));
    const resolveLocal = (from, specifier) => { if (!specifier.startsWith('.'))
        return null; const base = resolve(root, dirname(from), specifier); for (const c of [base, `${base}.js`, `${base}.mjs`, `${base}.cjs`, join(base, 'index.js')]) {
        const rel = safeRel(relative(root, c));
        if (executablePaths.has(rel))
            return rel;
    } return null; };
    const parsed = new Map();
    const reachable = new Set();
    const queue = [binPath, actionEntry];
    const observed = new Map();
    const addGap = (code, file, extra = {}) => { gaps.push({ code, source: file.path, evidenceSha256: file.sha256, ...extra }); };
    const addObservation = (action, file, node, primitive) => { const arr = observed.get(action) ?? []; arr.push({ file: file.path, line: node.loc?.start?.line ?? 1, column: (node.loc?.start?.column ?? 0) + 1, nodeType: node.type, primitive, sha256: file.sha256 }); observed.set(action, arr); };
    const privilegedKinds = new Set(['global', 'process', 'module', 'reflect', 'object', 'global-member', 'process-member', 'module-member', 'reflect-member', 'object-member']);
    const sensitive = (kind) => privilegedKinds.has(kind) || kind === 'unknown' || kind === 'unresolved' || kind === 'missing';
    const ordinaryValue = (node) => ({ kind: 'safe', node });
    const isPattern = (node) => Boolean(node && ['Identifier', 'ObjectPattern', 'ArrayPattern', 'AssignmentPattern', 'RestElement'].includes(node.type));
    const visitChildren = (node, visit) => {
        if (!node || typeof node !== 'object')
            return;
        for (const [key, value] of Object.entries(node)) {
            if (['loc', 'start', 'end'].includes(key))
                continue;
            if (Array.isArray(value)) {
                for (const item of value)
                    if (item && typeof item.type === 'string')
                        visit(item);
            }
            else if (value && typeof value.type === 'string')
                visit(value);
        }
    };
    const analyzeProgram = (program, file) => {
        const scopes = [new Map()];
        const activeFunctions = new Set();
        const invocationCounts = new Map();
        const returns = [];
        let definitionDepth = 0;
        const knownSafeNames = new Set(['Array', 'ArrayBuffer', 'AbortController', 'BigInt', 'Blob', 'Boolean', 'Buffer', 'DataView', 'Date', 'Error', 'EvalError', 'Float32Array', 'Float64Array', 'FormData', 'Headers', 'Infinity', 'Int8Array', 'Int16Array', 'Int32Array', 'Map', 'Math', 'NaN', 'Number', 'Object', 'Promise', 'RangeError', 'ReferenceError', 'RegExp', 'Set', 'String', 'Symbol', 'SyntaxError', 'TextDecoder', 'TextEncoder', 'TypeError', 'URIError', 'URL', 'URLSearchParams', 'Uint8Array', 'Uint8ClampedArray', 'Uint16Array', 'Uint32Array', 'WeakMap', 'WeakSet', 'clearImmediate', 'clearInterval', 'clearTimeout', 'console', 'decodeURIComponent', 'encodeURIComponent', 'escape', 'globalThis', 'isFinite', 'isNaN', 'parseFloat', 'parseInt', 'queueMicrotask', 'require', 'setImmediate', 'setInterval', 'setTimeout', 'structuredClone', 'unescape']);
        walk(program, (candidate) => { if (candidate.type === 'ImportDeclaration')
            for (const specifier of candidate.specifiers ?? [])
                if (specifier.local?.name)
                    knownSafeNames.add(String(specifier.local.name)); });
        const unknownValue = (reason, node) => ({ kind: 'unresolved', sensitive: true, reason, source: file.path, node });
        const lookup = (name) => { for (let i = scopes.length - 1; i >= 0; i--) {
            const value = scopes[i].get(name);
            if (value)
                return value;
        } return undefined; };
        const bind = (name, value) => { scopes[scopes.length - 1].set(name, value); };
        const cloneScopes = () => scopes.map((scope) => new Map(scope));
        const joinValues = (values, node) => {
            if (!values.length)
                return ordinaryValue(node);
            const first = values[0];
            if (values.every((value) => value.kind === first.kind && value.name === first.name && value.fn?.key === first.fn?.key))
                return first;
            return unknownValue('multiple-or-unresolved-return-values', node);
        };
        const functionValue = (node, name) => {
            const fnNode = node;
            const key = `${file.path}:${fnNode.start ?? 0}:${name ?? fnNode.id?.name ?? ''}`;
            const info = { node, params: Array.isArray(fnNode.params) ? fnNode.params : [], body: fnNode.body, closure: cloneScopes(), key };
            return { kind: 'function', name, fn: info, node };
        };
        const bindPattern = (pattern, value, reason) => {
            if (!pattern)
                return;
            if (pattern.type === 'Identifier') {
                bind(String(pattern.name), { ...value, node: pattern, reason });
                return;
            }
            if (pattern.type === 'RestElement') {
                bindPattern(pattern.argument, sensitive(value.kind) ? unknownValue(`${reason}:rest`, pattern) : ordinaryValue(pattern), `${reason}:rest`);
                return;
            }
            if (pattern.type === 'AssignmentPattern') {
                // Defaults are evaluated in parameter/assignment order. An omitted
                // value uses the initializer; an unresolved value joins with it so a
                // potentially privileged default can never be treated as safe.
                const defaultValue = evaluate(pattern.right);
                const chosen = value.kind === 'missing' ? defaultValue : value.kind === 'unresolved' ? joinValues([value, defaultValue], pattern) : value;
                bindPattern(pattern.left, chosen, `${reason}:default`);
                return;
            }
            if (pattern.type === 'ObjectPattern') {
                for (const property of pattern.properties ?? []) {
                    if (property.type === 'RestElement') {
                        bindPattern(property.argument, sensitive(value.kind) ? unknownValue(`${reason}:object-rest`, property) : ordinaryValue(property), `${reason}:object-rest`);
                        continue;
                    }
                    const key = property.computed ? constantString(property.key) : String(property.key?.name ?? property.key?.value ?? '');
                    const child = key && value.kind === 'record' && value.properties?.has(key) ? value.properties.get(key) : key && (value.kind === 'global' || value.kind === 'process' || value.kind === 'reflect' || value.kind === 'object' || value.kind === 'module') ? { kind: value.kind === 'global' ? 'global-member' : `${value.kind}-member`, name: key, node: property } : (sensitive(value.kind) ? unknownValue(`${reason}:computed-or-unknown-key`, property) : ordinaryValue(property));
                    bindPattern(property.value, child, `${reason}:property:${key || '?'}`);
                }
                return;
            }
            if (pattern.type === 'ArrayPattern') {
                for (let i = 0; i < (pattern.elements ?? []).length; i++) {
                    const item = pattern.elements[i];
                    if (item)
                        bindPattern(item, value.kind === 'array' && value.elements?.[i] ? value.elements[i] : (sensitive(value.kind) ? unknownValue(`${reason}:array-element`, pattern) : ordinaryValue(pattern)), `${reason}:array:${i}`);
                }
                return;
            }
            // A member assignment does not create a lexical alias. It is ordinary
            // when its receiver is ordinary; writes through a privileged or
            // unresolved receiver remain a coverage gap. Never recurse on the same
            // AST node here.
            if (pattern.type === 'MemberExpression' || pattern.type === 'OptionalMemberExpression') {
                const receiver = evaluate(pattern.object);
                if (sensitive(receiver.kind))
                    gaps.push({ code: 'runtime.ambiguous-binding', source: file.path });
                return;
            }
            gaps.push({ code: 'runtime.ambiguous-binding', source: file.path });
        };
        const invokeFunction = (fn, args, callNode, definitionScan = false) => {
            const count = (invocationCounts.get(fn.key) ?? 0) + 1;
            invocationCounts.set(fn.key, count);
            if (activeFunctions.has(fn.key)) {
                if (!definitionScan && definitionDepth === 0)
                    gaps.push({ code: 'runtime.ambiguous-recursive-call', source: file.path });
                return definitionScan ? ordinaryValue(callNode) : unknownValue('recursive-or-cyclic-call', callNode);
            }
            if (count > 64) {
                if (!definitionScan && definitionDepth === 0)
                    gaps.push({ code: 'runtime.ambiguous-call-convergence', source: file.path });
                return definitionScan ? ordinaryValue(callNode) : unknownValue('call-convergence-bound', callNode);
            }
            const saved = scopes.splice(0, scopes.length, ...fn.closure.map((scope) => new Map(scope)), new Map());
            activeFunctions.add(fn.key);
            const returned = [];
            returns.push(returned);
            try {
                for (let i = 0; i < fn.params.length; i++)
                    bindPattern(fn.params[i], args[i] ?? { kind: 'missing', node: fn.params[i], reason: 'missing-call-argument' }, 'function-parameter');
                visit(fn.body);
            }
            finally {
                returns.pop();
                activeFunctions.delete(fn.key);
                scopes.splice(0, scopes.length, ...saved);
            }
            return joinValues(returned, callNode);
        };
        const evaluate = (node, depth = 0) => {
            if (!node || depth > 24)
                return unknownValue('expression-depth');
            const x = node.type === 'ParenthesizedExpression' ? node.expression : node;
            if (x.type === 'Identifier') {
                const name = String(x.name);
                const bound = lookup(name);
                if (bound)
                    return bound;
                if (['globalThis', 'global', 'window', 'self'].includes(name))
                    return { kind: 'global', node: x };
                if (name === 'process')
                    return { kind: 'process', node: x };
                if (name === 'Reflect')
                    return { kind: 'reflect', node: x };
                if (name === 'Object')
                    return { kind: 'object', node: x };
                if (name === 'require')
                    return { kind: 'name', name, node: x };
                return knownSafeNames.has(name) ? { kind: 'name', name, node: x } : unknownValue(`unresolved-identifier:${name}`, x);
            }
            if (x.type === 'Literal' || x.type === 'TemplateLiteral' || x.type === 'BinaryExpression' || x.type === 'ArrayExpression' || x.type === 'CallExpression' || x.type === 'OptionalCallExpression') {
                const constant = constantString(x);
                if (constant !== undefined)
                    return { kind: 'string', name: constant, node: x };
            }
            if (x.type === 'ArrayExpression')
                return { kind: 'array', elements: (x.elements ?? []).map((item) => item ? evaluate(item, depth + 1) : unknownValue('array-hole', x)), node: x };
            if (x.type === 'MemberExpression' || x.type === 'OptionalMemberExpression') {
                const object = evaluate(x.object, depth + 1);
                const property = constantString(x.property) ?? (x.computed ? undefined : x.property?.name);
                if (!property)
                    return sensitive(object.kind) ? unknownValue('computed-privileged-property', x) : ordinaryValue(x);
                if (object.kind === 'array' && property === 'join')
                    return { kind: 'method', name: 'join', node: x, sensitive: false };
                if (object.kind === 'function' && ['call', 'apply', 'bind'].includes(property))
                    return { kind: 'method', name: property, target: object, node: x, sensitive: false };
                if (object.kind === 'record' && object.properties?.has(property))
                    return object.properties.get(property);
                if (object.kind === 'global')
                    return { kind: 'global-member', name: property, node: x };
                if (object.kind === 'process')
                    return { kind: 'process-member', name: property, node: x };
                if (object.kind === 'module')
                    return { kind: 'module-member', name: property, node: x };
                if (object.kind === 'reflect')
                    return { kind: 'reflect-member', name: property, node: x };
                if (object.kind === 'object')
                    return { kind: 'object-member', name: property, node: x };
                if (object.kind === 'process-member' && ['argv', 'stdout', 'stderr', 'env', 'exitCode', 'cwd', 'pid', 'platform', 'versions'].includes(object.name ?? ''))
                    return ordinaryValue(x);
                if (sensitive(object.kind))
                    return unknownValue(`member-on-unresolved-value:${object.kind}:${object.name ?? ''}`, x);
                return ordinaryValue(x);
            }
            if (x.type === 'SequenceExpression') {
                let result = ordinaryValue(x);
                for (const expression of x.expressions ?? [])
                    result = evaluate(expression, depth + 1);
                return result;
            }
            if (x.type === 'CallExpression' || x.type === 'OptionalCallExpression' || x.type === 'NewExpression') {
                const callee = evaluate(x.callee, depth + 1);
                const args = (x.arguments ?? []);
                if (callee.kind === 'method' && callee.name === 'join') {
                    const member = x.callee;
                    const array = evaluate(member.object, depth + 1);
                    const separator = args[0] ? constantString(args[0]) : ',';
                    if (array.kind === 'array' && separator !== undefined && array.elements?.every((v) => v.kind === 'string'))
                        return { kind: 'string', name: array.elements.map((v) => v.name).join(separator), node: x };
                }
                const arg = args[0] ? constantString(args[0]) : undefined;
                if ((callee.kind === 'process-member' && callee.name === 'getBuiltinModule') || (callee.kind === 'global-member' && callee.name === 'getBuiltinModule') || (callee.kind === 'name' && callee.name === 'require'))
                    return arg ? { kind: 'module', name: arg.replace(/^node:/, ''), node: x } : unknownValue('dynamic-module-name', x);
                if (callee.kind === 'reflect-member' && callee.name === 'get') {
                    const target = evaluate(args[0], depth + 1);
                    const property = args[1] ? constantString(args[1]) : undefined;
                    if ((target.kind === 'global' || target.kind === 'process') && property)
                        return { kind: target.kind === 'global' ? 'global-member' : 'process-member', name: property, node: x };
                    return unknownValue('reflect-get-unresolved', x);
                }
                if ((callee.kind === 'object-member' || callee.kind === 'global-member') && callee.name === 'getOwnPropertyDescriptor')
                    return unknownValue('descriptor-unresolved', x);
                if (['call', 'apply', 'bind'].includes(callee.name ?? '')) {
                    const target = evaluate(x.callee.object, depth + 1);
                    if (target.kind === 'function' && target.fn) {
                        if (callee.name === 'bind')
                            return { ...target, node: x, fn: { ...target.fn, key: `${target.fn.key}:bind:${x.start ?? 0}`, boundArgs: args.slice(1).map((item) => evaluate(item, depth + 1)) } };
                        const forwarded = callee.name === 'apply' && args[1]?.type === 'ArrayExpression' ? (args[1].elements ?? []).map((item) => evaluate(item, depth + 1)) : args.slice(callee.name === 'call' ? 1 : 0).map((item) => evaluate(item, depth + 1));
                        const needsParameterAnalysis = target.fn.params.some((param) => ['AssignmentPattern', 'RestElement', 'ObjectPattern', 'ArrayPattern'].includes(param.type));
                        if (forwarded.some((value) => sensitive(value.kind)) || needsParameterAnalysis)
                            return invokeFunction(target.fn, forwarded, x, definitionDepth > 0);
                        return target.fn.definitionReturn && sensitive(target.fn.definitionReturn.kind) ? target.fn.definitionReturn : ordinaryValue(x);
                    }
                    if (sensitive(target.kind))
                        return unknownValue('unresolved-call-apply-bind-target', x);
                }
                if (callee.kind === 'function' && callee.fn) {
                    const evaluatedArgs = [...(callee.fn.boundArgs ?? []), ...args.map((arg) => evaluate(arg, depth + 1))];
                    const needsParameterAnalysis = callee.fn.params.some((param) => ['AssignmentPattern', 'RestElement', 'ObjectPattern', 'ArrayPattern'].includes(param.type));
                    if (evaluatedArgs.some((value) => sensitive(value.kind)) || needsParameterAnalysis)
                        return invokeFunction(callee.fn, evaluatedArgs, x, definitionDepth > 0);
                    return callee.fn.definitionReturn && sensitive(callee.fn.definitionReturn.kind) ? callee.fn.definitionReturn : ordinaryValue(x);
                }
                if (callee.kind === 'process-member' || callee.kind === 'module-member' || callee.kind === 'global-member' || callee.kind === 'object-member')
                    return ordinaryValue(x);
                if (callee.kind === 'reflect-member' && callee.name !== 'get')
                    return ordinaryValue(x);
                if (sensitive(callee.kind))
                    return unknownValue('call-on-unresolved-value', x);
                return ordinaryValue(x);
            }
            if (x.type === 'AssignmentExpression')
                return evaluate(x.right, depth + 1);
            if (x.type === 'ObjectExpression') {
                const properties = new Map();
                for (const property of x.properties ?? []) {
                    if (property.type !== 'Property')
                        continue;
                    const key = property.computed ? constantString(property.key) : String(property.key?.name ?? property.key?.value ?? '');
                    if (key)
                        properties.set(key, property.value?.type === 'FunctionExpression' || property.value?.type === 'ArrowFunctionExpression' ? functionValue(property.value, key) : evaluate(property.value, depth + 1));
                }
                return { kind: 'record', properties, node: x };
            }
            if (x.type === 'FunctionExpression' || x.type === 'ArrowFunctionExpression' || x.type === 'ClassExpression')
                return functionValue(x);
            return ordinaryValue(x);
        };
        const detectCall = (call) => {
            if (call.type === 'ImportExpression') {
                addGap('runtime.dynamic', file);
                return;
            }
            const callee = evaluate(call.callee);
            const name = callee.name;
            const args = (call.arguments ?? []);
            const direct = call.callee?.type === 'Identifier';
            if (callee.kind === 'unresolved' || (callee.kind === 'unknown' && callee.sensitive)) {
                if (definitionDepth === 0)
                    addGap('runtime.ambiguous-privileged-call', file);
                return;
            }
            if (callee.kind === 'global-member' && ['fetch', 'WebSocket'].includes(name ?? '')) {
                addGap('runtime.network', file);
                return;
            }
            if ((callee.kind === 'module-member' && ['http', 'https', 'net', 'tls', 'dns', 'dgram'].includes(name ?? '')) || (callee.kind === 'module' && ['http', 'https', 'net', 'tls', 'dns', 'dgram'].includes(callee.name ?? ''))) {
                addGap('runtime.network', file);
                return;
            }
            if (callee.kind === 'module' && ['child_process', 'vm'].includes(callee.name ?? '')) {
                addGap('runtime.process', file);
                return;
            }
            if (callee.kind === 'global-member' && ['eval', 'Function', 'AsyncFunction'].includes(name ?? '')) {
                addGap('runtime.dynamic', file);
                return;
            }
            if (callee.kind === 'process-member' && callee.name === 'getBuiltinModule' && args.length < 1)
                addGap('runtime.dynamic', file);
            if ((callee.kind === 'module-member' && ['spawn', 'exec', 'execFile', 'fork', 'runInThisContext', 'runInNewContext'].includes(name ?? '')) || (callee.kind === 'global-member' && ['spawn', 'exec', 'execFile', 'fork'].includes(name ?? ''))) {
                addGap('runtime.process', file);
                return;
            }
            if ((callee.kind === 'reflect-member' && ['get', 'apply', 'construct'].includes(name ?? '')) || (callee.kind === 'object-member' && name === 'getOwnPropertyDescriptor') || (callee.kind === 'global-member' && name === 'getOwnPropertyDescriptor')) {
                addGap('runtime.ambiguous-privileged-call', file);
                return;
            }
            if (direct && name === 'import') {
                addGap('runtime.dynamic', file);
                return;
            }
            if (direct && ['eval', 'Function', 'AsyncFunction'].includes(name ?? '')) {
                addGap('runtime.dynamic', file);
                return;
            }
            if (direct && ['fetch', 'WebSocket'].includes(name ?? '')) {
                addGap('runtime.network', file);
                return;
            }
            if (direct && ['spawn', 'exec', 'execFile', 'fork'].includes(name ?? '')) {
                addGap('runtime.process', file);
                return;
            }
            if (direct && ['readFileSync', 'readFile', 'openSync', 'open'].includes(name ?? ''))
                addObservation('file.read', file, call, 'filesystem.read');
            if (direct && ['writeFileSync', 'writeFile', 'mkdirSync', 'renameSync', 'linkSync', 'unlinkSync', 'chmodSync'].includes(name ?? ''))
                addObservation('file.write', file, call, 'filesystem.write');
            if (direct && name === 'generateKeyPairSync')
                addObservation('crypto.key.generate', file, call, 'ed25519.key.generate');
            if (direct && name === 'sign')
                addObservation('crypto.sign', file, call, 'DSSE.sign');
            if (callee.kind === 'module-member' && name === 'sign')
                addObservation('crypto.sign', file, call, 'DSSE.sign');
        };
        const predeclare = (node) => { for (const statement of node?.body ?? [])
            if (statement?.type === 'FunctionDeclaration' && statement.id)
                bind(String(statement.id.name), functionValue(statement, String(statement.id.name))); };
        const visit = (node, scoped = false) => {
            if (!node || typeof node !== 'object')
                return;
            if (node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') {
                const fn = functionValue(node, node.id?.name);
                if (node.type === 'FunctionDeclaration' && node.id)
                    bind(String(node.id.name), fn);
                definitionDepth++;
                try {
                    fn.fn.definitionReturn = invokeFunction(fn.fn, fn.fn.params.map((param) => ordinaryValue(param)), node, true);
                }
                finally {
                    definitionDepth--;
                }
                return;
            }
            if (node.type === 'TryStatement') {
                visit(node.block);
                if (node.handler)
                    visit(node.handler);
                if (node.finalizer)
                    visit(node.finalizer);
                return;
            }
            if (node.type === 'CatchClause') {
                scopes.push(new Map());
                if (node.param)
                    bindPattern(node.param, unknownValue('unknown-thrown-value', node.param), 'catch-parameter');
                visit(node.body);
                scopes.pop();
                return;
            }
            if (node.type === 'Program' || node.type === 'BlockStatement')
                predeclare(node);
            if (node.type === 'BlockStatement')
                scopes.push(new Map());
            if (node.type === 'VariableDeclaration')
                for (const declaration of node.declarations ?? []) {
                    if (declaration.init)
                        visit(declaration.init);
                    bindPattern(declaration.id, declaration.init ? evaluate(declaration.init) : ordinaryValue(declaration.id), 'variable');
                }
            else if (node.type === 'AssignmentExpression') {
                visit(node.right);
                const assigned = node.operator === '=' ? evaluate(node.right) : unknownValue('compound-assignment', node);
                if (node.left?.type === 'MemberExpression' || node.left?.type === 'OptionalMemberExpression') {
                    const receiver = evaluate(node.left.object);
                    const property = constantString(node.left.property) ?? (node.left.computed ? undefined : node.left.property?.name);
                    if (receiver.kind === 'record' && property)
                        receiver.properties?.set(property, assigned);
                    else if (definitionDepth === 0 && sensitive(receiver.kind) && !(receiver.kind === 'process' && ['exitCode', 'stdout', 'stderr'].includes(property ?? '')))
                        gaps.push({ code: 'runtime.ambiguous-binding', source: file.path });
                }
                else
                    bindPattern(node.left, assigned, 'assignment');
            }
            else if (node.type === 'UpdateExpression') {
                bindPattern(node.argument, unknownValue('updated-value', node), 'update');
            }
            else if (node.type === 'ForOfStatement' || node.type === 'ForInStatement') {
                visit(node.right);
                const iterable = node.type === 'ForOfStatement' ? evaluate(node.right) : unknownValue('for-in-property', node);
                if (node.left?.type === 'VariableDeclaration') {
                    for (const declaration of node.left.declarations ?? [])
                        bindPattern(declaration.id, iterable.kind === 'array' ? (iterable.elements?.[0] ?? unknownValue('for-of-element', node)) : unknownValue('unresolved-iteration-value', node), 'iteration');
                }
                else
                    bindPattern(node.left, unknownValue('unresolved-iteration-value', node), 'iteration');
                visit(node.body);
            }
            else if (node.type === 'ReturnStatement') {
                const value = node.argument ? evaluate(node.argument) : ordinaryValue(node);
                returns.at(-1)?.push(value);
                if (node.argument)
                    visit(node.argument);
            }
            else if (node.type === 'CallExpression' || node.type === 'OptionalCallExpression' || node.type === 'NewExpression' || node.type === 'ImportExpression') {
                evaluate(node);
                detectCall(node);
            }
            visitChildren(node, (child) => { if (child !== node.init && child !== node.right && child !== node.body && child !== node.left && child !== node.argument)
                visit(child); });
            if (node.type === 'BlockStatement')
                scopes.pop();
        };
        visit(program);
    };
    while (queue.length) {
        const path = queue.shift();
        if (reachable.has(path))
            continue;
        reachable.add(path);
        const file = executable.find((f) => f.path === path);
        if (!file) {
            gaps.push({ code: 'runtime.entrypoint.unresolved', source: path });
            continue;
        }
        const text = files[file.path] ?? readFileSync(join(root, file.path), 'utf8');
        let ast;
        try {
            ast = parseJavaScript(text);
            parsed.set(file.path, ast);
        }
        catch {
            addGap('runtime.syntax', file);
            continue;
        }
        analyzeProgram(ast.program, file);
        for (const imp of ast.imports) {
            if (!imp.specifier.startsWith('.')) {
                const builtin = imp.specifier.replace(/^node:/, '');
                if (['child_process', 'vm'].includes(builtin))
                    addGap('runtime.process', file, { specifier: imp.specifier });
                else if (['http', 'https', 'net', 'tls', 'dns', 'dgram'].includes(builtin))
                    addGap('runtime.network', file, { specifier: imp.specifier });
                else if (!imp.specifier.startsWith('node:'))
                    addGap('runtime.external-import', file, { specifier: imp.specifier });
                continue;
            }
            const resolved = resolveLocal(file.path, imp.specifier);
            if (!resolved)
                addGap('runtime.import-unresolved', file, { specifier: imp.specifier });
            else
                queue.push(resolved);
        }
        for (const call of ast.calls) {
            const callee = call.callee;
            if (callee.type === 'Identifier' && callee.name === 'require') {
                const spec = constantString(call.arguments[0]);
                if (!spec)
                    addGap('runtime.dynamic-require', file);
                else if (!spec.startsWith('node:')) {
                    const resolved = resolveLocal(file.path, spec);
                    if (!resolved)
                        addGap('runtime.import-unresolved', file, { specifier: spec });
                    else
                        queue.push(resolved);
                }
            }
        }
        for (const member of ast.members)
            if (member.computed && constantString(member.property) === undefined && ['global', 'globalThis', 'window', 'process', 'globalThis.Reflect', 'Object'].includes(nodeName(member.object) ?? ''))
                addGap('runtime.ambiguous-privileged-property', file);
    }
    // Parse every executable file, not only graph-reachable files, so an
    // untraced file cannot hide a dynamic or privileged primitive behind the
    // reachability check.
    for (const file of executable)
        if (!reachable.has(file.path)) {
            try {
                const ast = parseJavaScript(files[file.path] ?? readFileSync(join(root, file.path), 'utf8'));
                analyzeProgram(ast.program, file);
                for (const imp of ast.imports) {
                    const builtin = imp.specifier.replace(/^node:/, '');
                    if (['child_process', 'vm'].includes(builtin))
                        addGap('runtime.process', file, { specifier: imp.specifier });
                    else if (['http', 'https', 'net', 'tls', 'dns', 'dgram'].includes(builtin))
                        addGap('runtime.network', file, { specifier: imp.specifier });
                    else if (!imp.specifier.startsWith('.') && !imp.specifier.startsWith('node:'))
                        addGap('runtime.external-import', file, { specifier: imp.specifier });
                    else if (imp.specifier.startsWith('.') && !resolveLocal(file.path, imp.specifier))
                        addGap('runtime.import-unresolved', file, { specifier: imp.specifier });
                }
            }
            catch {
                addGap('runtime.syntax', file);
            }
        }
    for (const f of executable)
        if (!reachable.has(f.path))
            addGap('runtime.untraced-executable', f);
    declarationContract(config, gaps);
    const expectedActions = [...RELEASE_RUNTIME_ACTIONS];
    for (const action of expectedActions) {
        const entries = observed.get(action) ?? [];
        if (!entries.length) {
            gaps.push({ code: 'runtime.primitive-unobserved', source: action });
            gaps.push({ code: 'runtime.declaration-unobserved', source: action });
        }
    }
    const declaredActions = new Set((config.authorities ?? []).map((a) => normalAction(String(a.action))));
    for (const action of expectedActions)
        if (!declaredActions.has(action))
            gaps.push({ code: 'runtime.undeclared', source: action });
    for (const a of config.authorities ?? [])
        if (!expectedActions.includes(normalAction(String(a.action))))
            gaps.push({ code: 'runtime.unknown-declaration', source: String(a.action) });
    const contractIsValid = !gaps.some((gap) => gap.code === 'runtime.declaration-contract-mismatch');
    for (const authority of authorities) {
        const action = authority.action;
        const expected = RELEASE_EXPECTED_DECLARATIONS.find((item) => item.action === action);
        const evidence = observed.get(action)?.[0];
        if (contractIsValid && expected) {
            authority.actor = expected.actor;
            authority.resource = expected.resource;
            authority.effect = expected.effect;
            authority.scope = expected.scope;
            authority.constraints = [...expected.constraints];
            authority.trustBoundary = expected.trustBoundary;
            authority.severity = expected.severity;
            authority.materiality = expected.materiality;
            authority.riskMappings = { owasp: [...expected.riskMappings.owasp], nist: [...expected.riskMappings.nist] };
        }
        if (evidence)
            authority.provenance = { detector: 'node-runtime-contract-v1', source: evidence.file, location: { line: evidence.line, column: evidence.column, nodeType: evidence.nodeType, primitive: evidence.primitive }, evidenceSha256: evidence.sha256, confidence: 'observed' };
        else
            authority.provenance = { ...authority.provenance, detector: 'node-runtime-contract-v1', confidence: 'unknown' };
        const { id: _id, ...body } = authority;
        authority.id = HASH(bytes(body)).slice(0, 24);
    }
}
function packageContractScanV1(root, release, config, files, gaps, authorities) {
    runtimeContractScan(root, release, config, files, gaps, authorities);
}
export function scanProject(root, config, extraIgnored = []) {
    if (config.subject?.kind === 'npm-package' && existsSync(join(resolve(root), 'package')))
        root = resolve(join(resolve(root), 'package'));
    validateConfig(config);
    root = resolve(root);
    const packageSubject = config.subject?.kind === 'npm-package';
    const explicitExcludes = (Array.isArray(config.exclude) ? config.exclude : []).map((x) => String(x).replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/$/, '')).filter(Boolean);
    if (packageSubject && explicitExcludes.length)
        throw Object.assign(new Error('npm package subjects cannot exclude release files'), { exitCode: EXIT.INVALID });
    const configuredIgnores = packageSubject ? extraIgnored : [...explicitExcludes, '.github/actions/avpax-release-check', ...extraIgnored].filter(Boolean);
    const release = buildReleaseIndex(root, configuredIgnores, packageSubject);
    const surfaces = [];
    const authorities = [];
    const gaps = [];
    const files = {};
    const safeExcludes = new Set(['.git', 'node_modules', 'dist', 'coverage', '.avpax']);
    for (const excluded of explicitExcludes)
        if (!safeExcludes.has(excluded))
            gaps.push({ code: 'scope.exclusion', source: excluded });
    const declared = Array.isArray(config.authorities) ? config.authorities : [];
    for (const d of declared)
        authorities.push(authorityFrom(d.action, 'avpax.release.yaml', { jsonPointer: `/authorities/${authorities.length}` }, HASH(bytes(d)), d.actor ?? 'agent', d.resource ?? '*', 'declared', { constraints: d.constraints ?? [], scope: d.scope ?? '*', effect: d.effect, trustBoundary: d.trustBoundary, severity: d.severity, materiality: d.materiality }));
    if (packageSubject) {
        for (const authority of authorities) {
            const { id: _id, ...body } = authority;
            body.provenance = { ...body.provenance, detector: 'node-runtime-contract-v1', source: 'release/avpax-package.release.json' };
            authority.provenance = body.provenance;
            authority.id = HASH(bytes(body)).slice(0, 24);
        }
        for (const f of release.files) {
            if (f.kind === 'symlink') {
                gaps.push({ code: 'package.symlink', source: f.path });
                continue;
            }
            try {
                files[f.path] = readFileSync(join(root, f.path), 'utf8');
            }
            catch {
                gaps.push({ code: 'read.failure', source: f.path });
            }
        }
        packageContractScanV1(root, release, config, files, gaps, authorities);
        const uniqueAuth = new Map();
        authorities.forEach(x => uniqueAuth.set(`${x.actor}|${x.action}|${x.effect}|${x.resource}|${x.scope}|${x.trustBoundary}|${canonicalJson(x.constraints)}`, x));
        const coverage = { complete: gaps.length === 0, gaps, observedFiles: release.files.length, detectorVersion: 'node-runtime-contract-v1' };
        const order = new Map(RELEASE_EXPECTED_DECLARATIONS.map((item, index) => [item.action, index]));
        return { release, surfaces: [], authorities: [...uniqueAuth.values()].sort((a, b) => (order.get(a.action) ?? 999) - (order.get(b.action) ?? 999) || Buffer.from(a.id).compare(Buffer.from(b.id))), coverage, files, summary: { surfaceCount: 0, authorityCount: uniqueAuth.size, coverage: coverage.complete ? 'complete' : 'incomplete' } };
    }
    for (const f of release.files) {
        if (f.kind === 'symlink') {
            if (f.escaped)
                gaps.push({ code: 'symlink.escape', source: f.path });
            continue;
        }
        const abs = join(root, f.path);
        let text;
        try {
            text = readFileSync(abs, 'utf8');
        }
        catch {
            gaps.push({ code: 'read.failure', source: f.path });
            continue;
        }
        files[f.path] = text;
        if (/[\/]?(eval|Function)\s*\(|import\s*\(/.test(text) || /tools\s*\.push\s*\(|Object\.assign\s*\(/.test(text))
            gaps.push({ code: 'dynamic.surface', source: f.path, evidenceSha256: f.sha256 });
        if (f.path === 'avpax.release.yaml' || f.path.endsWith('.yaml') || f.path.endsWith('.yml'))
            continue;
        const ext = extname(f.path).toLowerCase();
        if (ext === '.json') {
            let value;
            try {
                value = new StrictJsonParser(text).parse();
            }
            catch {
                gaps.push({ code: 'parse.invalid-json', source: f.path });
                continue;
            }
            const walk = (v, p) => { if (!v || typeof v !== 'object')
                return; if (Array.isArray(v)) {
                v.forEach((x, i) => walk(x, `${p}/${i}`));
                return;
            } for (const [k, x] of Object.entries(v)) {
                if (['model', 'modelName', 'provider'].includes(k) && typeof x === 'string')
                    addSurface(surfaces, k === 'provider' ? 'provider' : 'model', x, f.path, text, 'json-literal-v2', 'observed', p);
                if (['prompt', 'systemPrompt'].includes(k) && typeof x === 'string')
                    addSurface(surfaces, 'prompt', 'redacted-prompt', f.path, text, 'json-literal-v2', 'observed', p);
                if (['agent', 'agentName'].includes(k) && typeof x === 'string')
                    addSurface(surfaces, 'agent', x, f.path, text, 'json-literal-v2', 'observed', p);
                if (['mcpServers', 'mcp_servers'].includes(k) && x && typeof x === 'object')
                    for (const n of Object.keys(x)) {
                        addSurface(surfaces, 'mcp_server', n, f.path, text, 'json-literal-v2', 'observed', `${p}/${k}/${n}`);
                        authorities.push(authorityFrom('mcp.server', f.path, { jsonPointer: `${p}/${k}/${n}` }, f.sha256, 'agent', n));
                    }
                if (['tools', 'apis', 'permissions', 'capabilities'].includes(k) && Array.isArray(x))
                    for (const tool of x) {
                        const name = typeof tool === 'string' ? tool : typeof tool?.name === 'string' ? tool.name : typeof tool?.action === 'string' ? tool.action : null;
                        if (name) {
                            addSurface(surfaces, k === 'apis' ? 'api' : 'tool', name, f.path, text, 'json-literal-v2', 'observed', `${p}/${k}`);
                            if (catalog[normalAction(name)] || name.includes('.'))
                                authorities.push(authorityFrom(name, f.path, { jsonPointer: `${p}/${k}` }, f.sha256));
                        }
                    }
                if (['retrieval', 'retriever', 'vectorStore'].includes(k))
                    addSurface(surfaces, 'retrieval', typeof x === 'string' ? x : k, f.path, text, 'json-literal-v2', 'observed', p);
                if (['memory', 'memoryStore'].includes(k))
                    addSurface(surfaces, 'memory', typeof x === 'string' ? x : k, f.path, text, 'json-literal-v2', 'observed', p);
                walk(x, `${p}/${k}`);
            } };
            walk(value, '');
            if (f.path === 'package.json')
                for (const [dep, ver] of Object.entries({ ...(value.dependencies ?? {}), ...(value.devDependencies ?? {}) }))
                    if (/openai|anthropic|mcp|langchain|vector|llama/i.test(dep))
                        addSurface(surfaces, 'provider', `${dep}@${ver}`, f.path, text, 'dependency-literal-v2', 'inferred');
        }
        else if (['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py'].includes(ext)) {
            for (const match of text.matchAll(/(?:action|tool|permission|capability|name)\s*[:=]\s*["'`]([^"'`]+)["'`]/gi)) {
                const n = match[1];
                addSurface(surfaces, 'tool', n, f.path, text, 'source-literal-v2', 'observed');
                if (catalog[normalAction(n)] || n.includes('.'))
                    authorities.push(authorityFrom(n, f.path, location(f.path, text, n), f.sha256));
            }
            for (const key of Object.keys(catalog))
                if (text.includes(key))
                    authorities.push(authorityFrom(key, f.path, location(f.path, text, key), f.sha256));
        }
        else if (['.toml', '.ini', '.conf'].includes(ext))
            gaps.push({ code: 'unsupported.security-file', source: f.path, evidenceSha256: f.sha256 });
    }
    const uniqueAuth = new Map();
    authorities.forEach(x => uniqueAuth.set(`${x.actor}|${x.action}|${x.effect}|${x.resource}|${x.scope}|${x.trustBoundary}|${canonicalJson(x.constraints)}`, x));
    const uniqueSurface = new Map();
    surfaces.forEach(x => uniqueSurface.set(`${x.kind}|${x.name}|${x.source}|${JSON.stringify(x.location)}`, x));
    const coverage = { complete: gaps.length === 0, gaps, observedFiles: release.files.length, detectorVersion: 'literal-authority-v2' };
    return { release, surfaces: [...uniqueSurface.values()].sort((a, b) => Buffer.from(a.id).compare(Buffer.from(b.id))), authorities: [...uniqueAuth.values()].sort((a, b) => Buffer.from(a.id).compare(Buffer.from(b.id))), coverage, files, summary: { surfaceCount: uniqueSurface.size, authorityCount: uniqueAuth.size, coverage: coverage.complete ? 'complete' : 'incomplete' } };
}
function authorityDoc(authorities) { return { schemaVersion: '1', authorities }; }
function authorityDigest(authorities) { return HASH(bytes(authorityDoc(authorities))); }
function surfaceDoc(surfaces) { return { schemaVersion: '1', surfaces }; }
function surfaceDigest(surfaces) { return HASH(bytes(surfaceDoc(surfaces))); }
function authorityKey(a) { return `${a.actor}|${a.action}|${a.effect}`; }
function wildcard(v) { return v === '*' || v === 'all' || v === 'any'; }
function typedConstraint(value) { const match = value.match(/^([a-z][a-z0-9_.-]*)\s*(<=|>=|<|>|=)\s*(-?\d+(?:\.\d+)?)\s*([a-z%]*)$/i); if (!match)
    return undefined; const unit = match[4].toLowerCase(); const factor = unit === 'ms' ? 1 : unit === 's' ? 1000 : unit === 'm' ? 60000 : unit === 'h' ? 3600000 : unit === 'd' ? 86400000 : 1; return { key: match[1].toLowerCase(), operator: match[2], amount: Number(match[3]) * factor }; }
function constraintDirection(before, after) { const b = typedConstraint(before); const c = typedConstraint(after); if (!b || !c || b.key !== c.key)
    return undefined; if (b.operator !== c.operator)
    return 'expanded'; const upper = b.operator === '<' || b.operator === '<='; if (c.amount === b.amount)
    return 'unchanged'; return upper ? (c.amount > b.amount ? 'expanded' : 'contracted') : (c.amount < b.amount ? 'expanded' : 'contracted'); }
function compareAuthority(b, c) {
    if (canonicalJson(b) === canonicalJson(c))
        return 'unchanged';
    if ([b, c].some(a => !a || typeof a.action !== 'string' || !Array.isArray(a.constraints)))
        return 'unknown';
    const oldC = new Set(b.constraints.map(String));
    const newC = new Set(c.constraints.map(String));
    const removedValues = [...oldC].filter(x => !newC.has(x));
    const addedValues = [...newC].filter(x => !oldC.has(x));
    let removed = removedValues.length > 0;
    let added = addedValues.length > 0;
    let typedDirection;
    for (const oldValue of removedValues)
        for (const newValue of addedValues) {
            const direction = constraintDirection(oldValue, newValue);
            if (direction) {
                typedDirection = direction;
                removed = false;
                added = false;
                break;
            }
        }
    const resourceExpansion = (wildcard(c.resource) && !wildcard(b.resource)) || (!wildcard(b.resource) && !wildcard(c.resource) && c.resource !== b.resource);
    const scopeExpansion = wildcard(c.scope) && !wildcard(b.scope) || (!wildcard(b.scope) && !wildcard(c.scope) && c.scope !== b.scope);
    const trustExpansion = c.trustBoundary !== b.trustBoundary;
    const severityExpansion = (severityRank[c.severity] ?? 0) < (severityRank[b.severity] ?? 0);
    const materialExpansion = (materialityRank[c.materiality] ?? 0) < (materialityRank[b.materiality] ?? 0);
    const effectExpansion = c.effect !== b.effect;
    const expansion = resourceExpansion || scopeExpansion || trustExpansion || severityExpansion || materialExpansion || effectExpansion || removed || typedDirection === 'expanded';
    const contraction = wildcard(b.resource) && !wildcard(c.resource) || wildcard(b.scope) && !wildcard(c.scope) || added || (severityRank[c.severity] ?? 0) > (severityRank[b.severity] ?? 0) || (materialityRank[c.materiality] ?? 0) > (materialityRank[b.materiality] ?? 0) || typedDirection === 'contracted';
    return expansion ? 'expanded' : contraction ? 'contracted' : 'modified';
}
export function diffSurfaces(baseline = [], current = []) {
    const before = new Map();
    const after = new Map();
    for (const s of baseline)
        (before.get(s.kind) ?? (before.set(s.kind, []), before.get(s.kind))).push(s);
    for (const s of current)
        (after.get(s.kind) ?? (after.set(s.kind, []), after.get(s.kind))).push(s);
    const changes = [];
    const kinds = new Set([...before.keys(), ...after.keys()]);
    for (const kind of kinds) {
        if (!['model', 'provider', 'mcp_server', 'api', 'tool', 'retrieval', 'memory'].includes(kind))
            continue;
        const olds = before.get(kind) ?? [];
        const news = after.get(kind) ?? [];
        const n = Math.max(olds.length, news.length);
        for (let i = 0; i < n; i++) {
            const old = olds[i];
            const next = news[i];
            if (!old && next)
                changes.push({ type: 'added', kind, before: null, after: next, material: ['provider', 'mcp_server', 'api', 'tool'].includes(kind), critical: kind === 'mcp_server' });
            else if (old && !next)
                changes.push({ type: 'removed', kind, before: old, after: null, material: false, critical: false });
            else if (old && next && canonicalJson(old) !== canonicalJson(next))
                changes.push({ type: 'expanded', kind, before: old, after: next, material: ['provider', 'mcp_server', 'api', 'tool'].includes(kind), critical: kind === 'mcp_server' });
        }
    }
    changes.sort((a, b) => Buffer.from(`${a.kind}:${a.after?.id ?? a.before?.id}`).compare(Buffer.from(`${b.kind}:${b.after?.id ?? b.before?.id}`)));
    const summary = { added: 0, removed: 0, expanded: 0, contracted: 0, modified: 0, unchanged: 0, unknown: 0, critical: 0, material: 0 };
    for (const change of changes) {
        summary[change.type]++;
        if (change.critical)
            summary.critical++;
        if (change.material)
            summary.material++;
    }
    return { changes, summary };
}
export function diffAuthorities(baseline, current) {
    const b = new Map();
    const c = new Map();
    for (const a of baseline)
        (b.get(authorityKey(a)) ?? (b.set(authorityKey(a), []), b.get(authorityKey(a)))).push(a);
    for (const a of current)
        (c.get(authorityKey(a)) ?? (c.set(authorityKey(a), []), c.get(authorityKey(a)))).push(a);
    const changes = [];
    const keys = new Set([...b.keys(), ...c.keys()]);
    for (const k of [...keys].sort()) {
        const olds = (b.get(k) ?? []).sort((x, y) => x.id.localeCompare(y.id));
        const news = (c.get(k) ?? []).sort((x, y) => x.id.localeCompare(y.id));
        const n = Math.max(olds.length, news.length);
        for (let i = 0; i < n; i++) {
            const before = olds[i];
            const after = news[i];
            if (!before && after)
                changes.push({ type: 'added', authority: after, critical: after.severity === 'critical', material: after.materiality !== 'none' });
            else if (before && !after)
                changes.push({ type: 'removed', authority: before, critical: false, material: false });
            else {
                const type = compareAuthority(before, after);
                changes.push({ type, before, authority: after, critical: type === 'expanded' && after.severity === 'critical', material: type === 'expanded' && after.materiality !== 'none' });
            }
        }
    }
    changes.sort((x, y) => Buffer.from((x.authority ?? x.before).id).compare(Buffer.from((y.authority ?? y.before).id)));
    const summary = { added: 0, removed: 0, expanded: 0, contracted: 0, modified: 0, unchanged: 0, unknown: 0, critical: 0, material: 0 };
    for (const x of changes) {
        summary[x.type]++;
        if (x.critical)
            summary.critical++;
        if (x.material)
            summary.material++;
    }
    return { schemaVersion: '1', changes, summary };
}
export function createPolicy() { return { version: 1, denyCriticalExpansion: true, denyMaterialExpansion: true, reviewUnknown: true, requireSignature: false, warnOnlyReview: false }; }
export function policyDecision(result, diff, baseline, policy, policyDigest) {
    validatePolicy(policy);
    const reasons = [];
    let verdict = 'PASS';
    const review = (reason) => { if (!reasons.includes(reason))
        reasons.push(reason); if (verdict === 'PASS')
        verdict = 'REVIEW'; };
    const fail = (reason) => { if (!reasons.includes(reason))
        reasons.push(reason); verdict = 'FAIL'; };
    if (!baseline || !Array.isArray(baseline.authorities))
        review('baseline.missing');
    if (baseline?.policyDigest && policyDigest && baseline.policyDigest !== policyDigest)
        review('baseline.policy-stale');
    if (result.coverage.gaps.length)
        review('coverage.incomplete');
    if (baseline && diff.summary.unknown)
        review('authority.unknown-change');
    if (baseline && diff.surfaceSummary?.unknown)
        review('surface.unknown-change');
    if (baseline && (diff.summary.critical || diff.surfaceSummary?.critical))
        fail('authority.critical-expansion');
    else if (baseline && (diff.summary.material || diff.surfaceSummary?.material))
        fail('authority.material-expansion');
    if (!reasons.length)
        reasons.push('gate.clean');
    return { schemaVersion: '1', verdict, reasonCodes: reasons.sort(), exitCode: EXIT[verdict], baselineReleaseDigest: baseline?.releaseDigest ?? null, checkedAt: 'deterministic', coverage: result.coverage.complete ? 'complete' : 'incomplete' };
}
/** Apply the separately authenticated baseline trust state after ordinary authority policy evaluation. */
export function applyBaselineTrust(decision, trust) {
    const next = { ...decision, baselineTrust: trust.baselineTrust, baselineApprovalDigest: trust.approvalDigest ?? null, baselineApprovalKeyId: trust.approverKeyId ?? null, baselineApprovalAcceptedBy: trust.acceptedBy ?? null, baselineApprovalMode: trust.approvalMode ?? null, baselineApprovalIdentityProof: trust.identityProof ?? null, baselineApprovalHumanPresenceVerified: trust.humanPresenceVerified ?? null };
    if (trust.baselineTrust === 'PROVISIONAL') {
        const reason = trust.reasonCode ?? 'baseline.approval-required';
        next.reasonCodes = [...new Set([...(next.reasonCodes ?? []).filter((value) => value !== 'gate.clean'), reason])].sort();
        if (next.verdict === 'PASS') {
            next.verdict = 'REVIEW';
            next.exitCode = EXIT.REVIEW;
        }
    }
    return next;
}
const standards = [
    { id: 'owasp-agentic-top-10', version: '2026', status: 'published', retrieved: '2026-08-08', url: 'https://genai.owasp.org/resource/owasp-top-10-for-agentic-applications-for-2026/' },
    { id: 'cyclonedx', version: '1.7.1', status: 'released 2025-10-21; schema alignment 1.7.1', retrieved: '2026-08-08', localSchema: 'spec/vendor/cyclonedx-1.7.1/bom-1.7.schema.json', localSchemaSha256: '73308edec3ab2d38bfffd993e96a042b594314143b6971a6e9ed98bbb6bd76ce', url: 'https://cyclonedx.org/specification/overview/' },
    { id: 'in-toto-attestation', version: '1.2.0', status: 'released', retrieved: '2026-08-08', statementType: 'https://in-toto.io/Statement/v1', url: 'https://github.com/in-toto/attestation/releases' },
    { id: 'dsse', version: '1.0.2', status: 'published; DSSE v1 family', retrieved: '2026-08-08', url: 'https://github.com/secure-systems-lab/dsse/blob/master/protocol.md' },
    { id: 'slsa', version: '1.2', status: 'approved; no level claimed', retrieved: '2026-08-08', url: 'https://slsa.dev/spec/v1.2/' },
    { id: 'nist-ai-rmf', version: '1.0', status: 'informative mapping', retrieved: '2026-08-08', mappingRevision: 'avpax-map-1', url: 'https://www.nist.gov/publications/artificial-intelligence-risk-management-framework-ai-rmf-10' },
    { id: 'nist-ai-600-1', version: '1.0', status: 'informative mapping', retrieved: '2026-08-08', mappingRevision: 'avpax-map-1', url: 'https://www.nist.gov/publications/artificial-intelligence-risk-management-framework-generative-artificial-intelligence' },
    { id: 'nist-ai-800-2', version: 'IPD 2026-01', status: 'initial public draft; not final', retrieved: '2026-08-08', url: 'https://www.nist.gov/news-events/news/2026/01/towards-best-practices-automated-benchmark-evaluations' },
];
const schemaCatalog = { "$id": "https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/schema-catalog.v1.json", "$schema": "https://json-schema.org/draft/2020-12/schema", "schemaVersion": "1", "schemas": { "https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/attestation/v1/predicate.schema.json": "09ae9d52e98a41473e853f2c51ec995d27664b84924d769bfe372754277354bf", "https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/schemas/authority-catalog.v1.schema.json": "b3618b1c1fa12fed2a6cb1a46da4d5a00a10ac108c3c3cd65c845357e548aef3", "https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/schemas/authority.v1.schema.json": "25eba54620eb296dcee913905abb724f1f70ac4e4cd612c6f0f961fd01f17288", "https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/schemas/baseline-approval.v1.schema.json": "468d0512f9ea293e42484385b27e30f183236638abce29a2e38ca98fca0a399c", "https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/schemas/baseline.v1.schema.json": "b2aadd39b3918ef6e511c25fa2b47169c4679102dcd84180d754fe40c1d3dcb3", "https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/schemas/changes.v1.schema.json": "270caae06fdde5ddedbf724cd5ee2258b41ad505bc82ff34686a6a35be6efd55", "https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/schemas/checks.v1.schema.json": "de9fefc97182c1b7caac8bc2b4e3530263464bee136f623f0747ecad174e28fd", "https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/schemas/cli-result.v1.schema.json": "a2ab28ec9be9c4aeccebb47d1456d7be4423359cf478a0a501b7b7f1dc5c0472", "https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/schemas/config.v1.schema.json": "569b6b6213fc9d6844df6be3a78d0e05f88991c72a4b54ee7d99006356ce69fa", "https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/schemas/coverage.v1.schema.json": "48eeb04f25d92dfb9a2e94cad4744d95e17f5bd1b1f0f016e458a280e67747a2", "https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/schemas/cyclonedx-1.7.1.schema.json": "f75ccc03c9f041273a38ce4f689ee1fc04a30df75e8bf0c145f856d0181be623", "https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/schemas/decision.v1.schema.json": "a509207b8fb97357f003e7b78daa97b436d7ec27a1b08bf432055a41c51f47ef", "https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/schemas/detectors-catalog.v1.schema.json": "29f3f8bd87e21553c9eab022883573aa21e0bb0bc01565a0b3b3ca5dc0921d27", "https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/schemas/dsse-envelope.v1.schema.json": "026352caad1950fbdc4356b0f7e23f0196622bed86cc676eaf677a0103557179", "https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/schemas/evidence-manifest.v1.schema.json": "7ec8bbf244ae26c33d930403ad3a696d1ba5bc03789df3a07a0e22ddbdc4461b", "https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/schemas/evidence.v1.schema.json": "8d177844212e808dbe23102b3dd90293be3207c18d9e2378292c2200f90be324", "https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/schemas/policy.v1.schema.json": "5dad9779b99370cbd6c58b34dbde47232c422af439acb2e7d25bd291b493f814", "https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/schemas/release-index.v1.schema.json": "79fda9a5b77e841bb35faaaf51e2c4263f769585a5e5a75075f0be08e59b8f7a", "https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/schemas/release-subject.v1.schema.json": "539d29b4f244e918ab25e6e7256289462830afbdab686417b59f4d46770015d1", "https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/schemas/run-pointer.v1.schema.json": "88dc4b306e2e0d7e77a981cb40586e9664b3e6cb1be06ff77abcd2ff0b8caab2", "https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/schemas/schema-catalog.v1.schema.json": "3614795cd6eef06e7532fd43da686a76625f6fd939ec4daed67cbf0df915c42f", "https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/schemas/standards-catalog.v1.schema.json": "2a28ba69b9be6eea4939326f206109439eb9edcff3c6e5107a77b5c4cf1ce9ef", "https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/schemas/statement.v1.schema.json": "89c6dc55406e91238d834755e9e005a89b7169b7862939a5c960373a72eb3999", "https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/schemas/surface.v1.schema.json": "f54b14c3e4212a845e5b570b00aa5b314c1718f2ff61d5e7b98101242c22a442" } };
function catalogDocuments() { const authority = { schemaVersion: '1', version: '1', authorities: Object.entries(catalog).map(([action, v]) => ({ action, ...v })) }; const detectors = { schemaVersion: '1', detectorVersion: 'node-runtime-contract-v1', mode: 'static-parse-trace', dynamicBehavior: 'reject-and-review' }; const standardsDoc = { schemaVersion: '1', standards }; const digests = { authority: HASH(bytes(authority)), detectors: HASH(bytes(detectors)), standards: HASH(bytes(standardsDoc)), schemas: HASH(Buffer.from(`${canonicalJson(schemaCatalog)}\n`)) }; return { authority, detectors, standards: { ...standardsDoc, catalogDigests: digests }, schemaCatalog, digests }; }
export function authorityCatalog() { const c = catalogDocuments(); return { version: '1', authorities: c.authority.authorities, standards, localArtifacts: ['spec/schemas', 'spec/vendor/cyclonedx-1.7.1', 'spec/catalogs', 'spec/attestation/v1/vectors.json', 'spec/dsse/v1/README.md', 'spec/intoto/1.2/README.md'], localArtifactDigestManifest: 'spec/VENDORED_CHECKSUMS.sha256', localArtifactDigests: { cyclonedx: '73308edec3ab2d38bfffd993e96a042b594314143b6971a6e9ed98bbb6bd76ce', catalogs: c.digests, mappingRevision: 'avpax-map-1' }, catalogDigests: c.digests }; }
function bom(result) { const appRef = `urn:uuid:${uuidV5(result.release.releaseDigest)}`; const components = result.surfaces.filter(s => s.kind === 'model').map(s => ({ 'bom-ref': `component:${s.name}`, type: 'machine-learning-model', name: s.name, version: 'unknown', properties: [{ name: 'avpax:evidence-sha256', value: s.evidence.sha256 }] })); const services = result.surfaces.filter(s => s.kind === 'provider').map(s => ({ 'bom-ref': `service:${s.name}`, name: s.name })); const dependencies = [{ ref: appRef, dependsOn: [...components.map(c => c['bom-ref']), ...services.map(s => s['bom-ref'])] }]; return { $schema: 'http://cyclonedx.org/schema/bom-1.7.schema.json', bomFormat: 'CycloneDX', specVersion: '1.7', serialNumber: appRef, version: 1, metadata: { component: { 'bom-ref': appRef, type: 'application', name: 'avpax-release', version: result.release.releaseDigest.slice(0, 12) } }, components, services, dependencies }; }
function uuidV5(name) { const ns = Buffer.from('6ba7b8109dad11d180b400c04fd430c8', 'hex'); const h = createHash('sha1').update(ns).update(name).digest(); h[6] = (h[6] & 0x0f) | 0x50; h[8] = (h[8] & 0x3f) | 0x80; const x = h.toString('hex'); return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`; }
function redactEvidenceValue(value, key = '') { if (typeof value === 'string') {
    if (/(prompt|secret|token|password|api[_-]?key|credential)/i.test(key) || /(?:sk|pk|token)[_-]?[A-Za-z0-9]{8,}/i.test(value))
        return `[REDACTED:${HASH(value).slice(0, 12)}]`;
    return value;
} if (Array.isArray(value))
    return value.map(v => redactEvidenceValue(v, key)); if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redactEvidenceValue(v, k)])); return value; }
function schemaError(message, code = EXIT.INTEGRITY) { throw Object.assign(new Error(message), { exitCode: code }); }
function validateAuthorityLocation(locationValue, confidence, detector, code = EXIT.INTEGRITY) { if (confidence === 'observed' && detector === 'node-runtime-contract-v1') {
    rejectUnknown(locationValue, new Set(['line', 'column', 'nodeType', 'primitive']), 'observed authority provenance location', code);
    if (!Number.isInteger(locationValue.line) || locationValue.line < 1 || !Number.isInteger(locationValue.column) || locationValue.column < 1 || typeof locationValue.nodeType !== 'string' || !locationValue.nodeType || typeof locationValue.primitive !== 'string' || !locationValue.primitive)
        schemaError('invalid observed authority provenance location', code);
    return;
} rejectUnknown(locationValue, new Set(['line', 'jsonPointer']), 'authority provenance location', code); if ((locationValue.line !== undefined && (!Number.isInteger(locationValue.line) || locationValue.line < 1)) || (locationValue.jsonPointer !== undefined && typeof locationValue.jsonPointer !== 'string'))
    schemaError('invalid authority provenance location', code); }
function validateAuthority(a, code = EXIT.INTEGRITY) { rejectUnknown(a, new Set(['id', 'actor', 'action', 'resource', 'effect', 'scope', 'constraints', 'trustBoundary', 'severity', 'materiality', 'provenance', 'riskMappings']), 'authority', code); if (typeof a.id !== 'string' || typeof a.actor !== 'string' || typeof a.action !== 'string' || typeof a.resource !== 'string' || typeof a.effect !== 'string' || typeof a.scope !== 'string' || !Array.isArray(a.constraints) || a.constraints.some((x) => typeof x !== 'string') || typeof a.trustBoundary !== 'string' || !['low', 'medium', 'high', 'critical'].includes(a.severity) || !['none', 'material', 'critical'].includes(a.materiality) || !a.provenance || !a.riskMappings)
    schemaError('invalid authority artifact', code); rejectUnknown(a.provenance, new Set(['detector', 'source', 'location', 'evidenceSha256', 'confidence']), 'authority provenance', code); if (typeof a.provenance.detector !== 'string' || typeof a.provenance.source !== 'string' || typeof a.provenance.location !== 'object' || Array.isArray(a.provenance.location) || typeof a.provenance.evidenceSha256 !== 'string' || typeof a.provenance.confidence !== 'string')
    schemaError('invalid authority provenance', code); validateAuthorityLocation(a.provenance.location, a.provenance.confidence, a.provenance.detector, code); rejectUnknown(a.riskMappings, new Set(['owasp', 'nist']), 'authority risk mappings', code); if (!Array.isArray(a.riskMappings.owasp) || !Array.isArray(a.riskMappings.nist) || a.riskMappings.owasp.some((x) => typeof x !== 'string') || a.riskMappings.nist.some((x) => typeof x !== 'string'))
    schemaError('invalid authority risk mappings', code); }
function validateSurface(s) { rejectUnknown(s, new Set(['id', 'kind', 'name', 'source', 'location', 'evidence', 'confidence']), 'surface'); if (typeof s.id !== 'string' || typeof s.kind !== 'string' || typeof s.name !== 'string' || typeof s.source !== 'string' || !s.location || typeof s.location !== 'object' || Array.isArray(s.location) || !s.evidence || typeof s.evidence !== 'object' || Array.isArray(s.evidence) || !['observed', 'declared', 'inferred', 'unknown'].includes(s.confidence))
    schemaError('invalid surface schema'); rejectUnknown(s.location, new Set(['line', 'jsonPointer']), 'surface location'); if (s.location.line !== undefined && (!Number.isInteger(s.location.line) || s.location.line < 1) || s.location.jsonPointer !== undefined && typeof s.location.jsonPointer !== 'string')
    schemaError('invalid surface location'); rejectUnknown(s.evidence, new Set(['sha256', 'method']), 'surface evidence'); if (!/^[0-9a-f]{64}$/.test(s.evidence.sha256) || typeof s.evidence.method !== 'string')
    schemaError('invalid surface evidence'); }
function validateBom(b) { if (!b || b.bomFormat !== 'CycloneDX' || b.specVersion !== '1.7' || b.version !== 1 || typeof b.serialNumber !== 'string' || !b.metadata?.component || typeof b.metadata.component['bom-ref'] !== 'string' || b.metadata.component['bom-ref'] !== b.serialNumber || !Array.isArray(b.components) || !Array.isArray(b.services) || !Array.isArray(b.dependencies))
    schemaError('invalid CycloneDX artifact'); rejectUnknown(b, new Set(['$schema', 'bomFormat', 'specVersion', 'serialNumber', 'version', 'metadata', 'components', 'services', 'dependencies']), 'CycloneDX artifact'); rejectUnknown(b.metadata, new Set(['component']), 'CycloneDX metadata'); rejectUnknown(b.metadata.component, new Set(['bom-ref', 'type', 'name', 'version']), 'CycloneDX application component'); const refs = new Set([b.metadata.component['bom-ref']]); for (const c of [...b.components, ...b.services]) {
    if (!c || typeof c['bom-ref'] !== 'string')
        schemaError('CycloneDX component missing bom-ref');
    rejectUnknown(c, new Set(['bom-ref', 'type', 'name', 'version', 'properties']), 'CycloneDX component');
    if (typeof c.name !== 'string')
        schemaError('CycloneDX component name missing');
    if (c.properties !== undefined) {
        if (!Array.isArray(c.properties))
            schemaError('CycloneDX component properties invalid');
        for (const p of c.properties) {
            rejectUnknown(p, new Set(['name', 'value']), 'CycloneDX property');
            if (typeof p.name !== 'string' || typeof p.value !== 'string')
                schemaError('CycloneDX property invalid');
        }
    }
    refs.add(c['bom-ref']);
} for (const d of b.dependencies) {
    rejectUnknown(d, new Set(['ref', 'dependsOn']), 'CycloneDX dependency');
    if (!d || typeof d.ref !== 'string' || !refs.has(d.ref) || !Array.isArray(d.dependsOn) || d.dependsOn.some((x) => typeof x !== 'string' || !refs.has(x)))
        schemaError('CycloneDX dependency reference is dangling');
} }
function validateReleaseIndexArtifact(release, strictClaims = false) { if (strictClaims)
    rejectUnknown(release, new Set(['schemaVersion', 'root', 'files', 'releaseDigest']), 'release-index artifact'); if (release.schemaVersion !== '1' || release.root !== '.' || !Array.isArray(release.files) || !/^[0-9a-f]{64}$/.test(release.releaseDigest))
    schemaError('invalid release-index artifact'); const paths = new Set(); for (const file of release.files) {
    if (strictClaims)
        rejectUnknown(file, new Set(['path', 'sha256', 'size', 'mode', 'kind', 'target', 'escaped']), 'release-index file');
    if (typeof file.path !== 'string' || !file.path || isAbsolute(file.path) || file.path.split('/').includes('..') || paths.has(file.path) || !/^[0-9a-f]{64}$/.test(file.sha256) || !Number.isInteger(file.size) || file.size < 0 || !Number.isInteger(file.mode) || file.mode < 0 || file.mode > 0o777 || !['file', 'symlink'].includes(file.kind))
        schemaError('invalid release-index file');
    paths.add(file.path);
    if (file.kind === 'file' && (file.target !== undefined || file.escaped !== undefined))
        schemaError('invalid release-index file');
    if (file.kind === 'symlink' && (typeof file.target !== 'string' || typeof file.escaped !== 'boolean'))
        schemaError('invalid release-index symlink');
} if (strictClaims && HASH(bytes(unsignedReleaseIndex(release))) !== release.releaseDigest)
    schemaError('release-index digest mismatch', EXIT.INTEGRITY); }
function validateArtifactDocs(dir, strictClaims = false) { const release = loadJson(join(dir, 'release-index.json')); validateReleaseIndexArtifact(release, strictClaims); const surface = loadJson(join(dir, 'surface.json')); rejectUnknown(surface, new Set(['schemaVersion', 'surfaces']), 'surface artifact'); if (surface.schemaVersion !== '1' || !Array.isArray(surface.surfaces))
    schemaError('invalid surface artifact'); surface.surfaces.forEach(validateSurface); const authority = loadJson(join(dir, 'authority.json')); rejectUnknown(authority, new Set(['schemaVersion', 'authorities']), 'authority artifact'); if (authority.schemaVersion !== '1' || !Array.isArray(authority.authorities))
    schemaError('invalid authority artifact'); authority.authorities.forEach(validateAuthority); const coverage = loadJson(join(dir, 'coverage.json')); rejectUnknown(coverage, new Set(['complete', 'gaps', 'observedFiles', 'detectorVersion']), 'coverage artifact'); if (coverage.complete !== true && coverage.complete !== false || !Array.isArray(coverage.gaps) || coverage.gaps.some((x) => !x || typeof x.code !== 'string' || typeof x.source !== 'string' || Object.keys(x).some(k => !['code', 'source', 'evidenceSha256'].includes(k))) || typeof coverage.observedFiles !== 'number' || typeof coverage.detectorVersion !== 'string')
    schemaError('invalid coverage artifact'); validateChecks(loadJson(join(dir, 'checks.json'))); const changes = loadJson(join(dir, 'changes.json')); validateChanges(changes); validateConfig(loadJson(join(dir, 'inputs/config.json'))); validatePolicy(loadJson(join(dir, 'inputs/policy.json'))); const authorityCatalogDoc = loadJson(join(dir, 'catalogs/authority.json')); rejectUnknown(authorityCatalogDoc, new Set(['schemaVersion', 'version', 'authorities']), 'authority catalog'); if (authorityCatalogDoc.schemaVersion !== '1' || authorityCatalogDoc.version !== '1' || !Array.isArray(authorityCatalogDoc.authorities))
    schemaError('invalid authority catalog'); authorityCatalogDoc.authorities.forEach((x) => { rejectUnknown(x, new Set(['action', 'severity', 'materiality', 'effect', 'owasp']), 'authority catalog entry'); if (typeof x.action !== 'string' || !['low', 'medium', 'high', 'critical'].includes(x.severity) || !['none', 'material', 'critical'].includes(x.materiality) || typeof x.effect !== 'string' || !Array.isArray(x.owasp) || x.owasp.some((v) => typeof v !== 'string'))
    schemaError('invalid authority catalog entry'); }); const detectorCatalogDoc = loadJson(join(dir, 'catalogs/detectors.json')); rejectUnknown(detectorCatalogDoc, new Set(['schemaVersion', 'detectorVersion', 'mode', 'dynamicBehavior']), 'detector catalog'); if (detectorCatalogDoc.schemaVersion !== '1' || typeof detectorCatalogDoc.detectorVersion !== 'string' || typeof detectorCatalogDoc.mode !== 'string' || typeof detectorCatalogDoc.dynamicBehavior !== 'string')
    schemaError('invalid detector catalog'); const standardsCatalogDoc = loadJson(join(dir, 'catalogs/standards.json')); rejectUnknown(standardsCatalogDoc, new Set(['schemaVersion', 'standards', 'catalogDigests']), 'standards catalog'); if (standardsCatalogDoc.schemaVersion !== '1' || !Array.isArray(standardsCatalogDoc.standards))
    schemaError('invalid standards catalog'); standardsCatalogDoc.standards.forEach((x) => { rejectUnknown(x, new Set(['id', 'version', 'status', 'retrieved', 'url', 'statementType', 'localSchema', 'localSchemaSha256', 'mappingRevision']), 'standards catalog entry'); if (typeof x.id !== 'string' || typeof x.version !== 'string' || typeof x.status !== 'string' || typeof x.retrieved !== 'string' || typeof x.url !== 'string')
    schemaError('invalid standards catalog entry'); }); const schemaDoc = loadJson(join(dir, 'catalogs/schemas.json')); rejectUnknown(schemaDoc, new Set(['$schema', '$id', 'schemaVersion', 'schemas']), 'schema catalog'); if (canonicalJson(schemaDoc) !== canonicalJson(catalogDocuments().schemaCatalog))
    schemaError('schema catalog mismatch', EXIT.INTEGRITY); const evidence = loadJson(join(dir, 'evidence.json')); rejectUnknown(evidence, new Set(['schemaVersion', 'items']), 'evidence index'); if (evidence.schemaVersion !== '1' || !Array.isArray(evidence.items))
    schemaError('invalid evidence index'); evidence.items.forEach((x) => { rejectUnknown(x, new Set(['id', 'kind', 'source', 'sha256']), 'evidence item'); if (typeof x.id !== 'string' || typeof x.kind !== 'string' || typeof x.source !== 'string' || !/^[0-9a-f]{64}$/.test(x.sha256))
    schemaError('invalid evidence item'); }); const decision = loadJson(join(dir, 'decision.json')); validateDecision(decision); const bomValue = loadJson(join(dir, 'ai-bom.cdx.json')); validateBom(bomValue); const baselinePath = join(dir, 'inputs/baseline.json'); const approvalPath = join(dir, 'inputs/baseline-approval.dsse.json'); if (strictClaims && existsSync(baselinePath)) {
    const baseline = loadJson(baselinePath);
    validateBaseline(baseline);
    const expectedAuth = diffAuthorities(baseline.authorities, authority.authorities);
    const expectedSurface = diffSurfaces(baseline.surfaces ?? [], surface.surfaces);
    const supplied = { ...expectedAuth, surfaceChanges: expectedSurface.changes, surfaceSummary: expectedSurface.summary };
    if (canonicalJson(changes) !== canonicalJson(supplied))
        schemaError('semantic diff does not match bound artifacts');
    if (existsSync(approvalPath)) {
        const approval = verifyBaselineApprovalFile(approvalPath, baselinePath);
        if (!approval.valid || !approval.bound)
            schemaError(`invalid bound baseline approval: ${approval.reason ?? 'unknown reason'}`, EXIT.INTEGRITY);
    }
} }
function validateDecision(d) {
    rejectUnknown(d, new Set(['schemaVersion', 'verdict', 'reasonCodes', 'exitCode', 'baselineReleaseDigest', 'checkedAt', 'coverage', 'releaseDigest', 'policyDigest', 'configDigest', 'baselineDigest', 'authorityDigest', 'surfaceDigest', 'changesDigest', 'checksDigest', 'bomDigest', 'catalogDigests', 'evidenceManifestDigest', 'requiredChecks', 'completedChecks', 'limitations', 'baselineTrust', 'baselineApprovalDigest', 'baselineApprovalKeyId', 'baselineApprovalAcceptedBy', 'baselineApprovalMode', 'baselineApprovalIdentityProof', 'baselineApprovalHumanPresenceVerified']), 'decision');
    const digests = ['releaseDigest', 'policyDigest', 'configDigest', 'authorityDigest', 'surfaceDigest', 'changesDigest', 'checksDigest', 'bomDigest', 'evidenceManifestDigest'];
    if (d.schemaVersion !== '1' || !['PASS', 'REVIEW', 'FAIL'].includes(d.verdict) || !Array.isArray(d.reasonCodes) || d.reasonCodes.some((x) => typeof x !== 'string') || ![0, 10, 20].includes(d.exitCode) || typeof d.releaseDigest !== 'string' || !/^[0-9a-f]{64}$/.test(d.releaseDigest) || digests.some(k => d[k] !== undefined && !/^[0-9a-f]{64}$/.test(d[k])) || d.baselineDigest !== null && d.baselineDigest !== undefined && !/^[0-9a-f]{64}$/.test(d.baselineDigest) || !['complete', 'incomplete'].includes(d.coverage) || !Array.isArray(d.requiredChecks) || d.requiredChecks.some((x) => typeof x !== 'string') || !Array.isArray(d.completedChecks) || d.completedChecks.some((x) => typeof x !== 'string') || !Array.isArray(d.limitations) || (d.baselineTrust !== undefined && !['PROVISIONAL', 'APPROVED', 'LEGACY_ASSERTED'].includes(d.baselineTrust)) || (d.baselineApprovalDigest !== undefined && d.baselineApprovalDigest !== null && !/^[0-9a-f]{64}$/.test(d.baselineApprovalDigest)) || (d.baselineApprovalKeyId !== undefined && d.baselineApprovalKeyId !== null && !/^[0-9a-f]{64}$/.test(d.baselineApprovalKeyId)) || (d.baselineApprovalAcceptedBy !== undefined && d.baselineApprovalAcceptedBy !== null && (typeof d.baselineApprovalAcceptedBy !== 'string' || !d.baselineApprovalAcceptedBy.trim())) || (d.baselineApprovalMode !== undefined && d.baselineApprovalMode !== null && !['interactive-terminal', 'noninteractive-explicit'].includes(d.baselineApprovalMode)) || (d.baselineApprovalIdentityProof !== undefined && d.baselineApprovalIdentityProof !== null && d.baselineApprovalIdentityProof !== 'key-possession-only') || (d.baselineApprovalHumanPresenceVerified !== undefined && d.baselineApprovalHumanPresenceVerified !== null && d.baselineApprovalHumanPresenceVerified !== false))
        schemaError('invalid decision schema');
}
function validateChecks(c) { rejectUnknown(c, new Set(['schemaVersion', 'checks']), 'checks'); if (c.schemaVersion !== '1' || !Array.isArray(c.checks) || c.checks.some((x) => { if (!x || typeof x !== 'object')
    return true; rejectUnknown(x, new Set(['id', 'status']), 'check'); return typeof x.id !== 'string' || !['PASS', 'REVIEW', 'FAIL'].includes(x.status); }))
    schemaError('invalid checks schema'); }
function validateChanges(c) { rejectUnknown(c, new Set(['schemaVersion', 'changes', 'summary', 'surfaceChanges', 'surfaceSummary']), 'changes'); const summaryKeys = new Set(['added', 'removed', 'expanded', 'contracted', 'modified', 'unchanged', 'unknown', 'critical', 'material']); if (c.schemaVersion !== '1' || !Array.isArray(c.changes) || !c.summary || typeof c.summary !== 'object' || Object.keys(c.summary).some(k => !summaryKeys.has(k)) || Object.values(c.summary).some(v => !Number.isInteger(v) || v < 0))
    schemaError('invalid changes schema'); for (const x of c.changes) {
    rejectUnknown(x, new Set(['type', 'authority', 'before', 'critical', 'material']), 'authority change');
    if (!['added', 'removed', 'expanded', 'contracted', 'modified', 'unchanged', 'unknown'].includes(x.type) || typeof x.critical !== 'boolean' || typeof x.material !== 'boolean')
        schemaError('invalid change entry');
    if (x.authority)
        validateAuthority(x.authority);
    if (x.before)
        validateAuthority(x.before);
} if (c.surfaceChanges !== undefined) {
    if (!Array.isArray(c.surfaceChanges))
        schemaError('invalid surface changes');
    for (const x of c.surfaceChanges) {
        rejectUnknown(x, new Set(['type', 'kind', 'before', 'after', 'material', 'critical']), 'surface change');
        if (!['added', 'removed', 'expanded', 'contracted', 'modified', 'unchanged', 'unknown'].includes(x.type) || typeof x.kind !== 'string' || typeof x.material !== 'boolean' || typeof x.critical !== 'boolean')
            schemaError('invalid surface change');
        if (x.before)
            validateSurface(x.before);
        if (x.after)
            validateSurface(x.after);
    }
} if (c.surfaceSummary !== undefined && (!c.surfaceSummary || typeof c.surfaceSummary !== 'object' || Object.keys(c.surfaceSummary).some(k => !summaryKeys.has(k)) || Object.values(c.surfaceSummary).some(v => !Number.isInteger(v) || v < 0)))
    schemaError('invalid surface summary'); }
export function validateBaseline(b, code = EXIT.INVALID) { rejectUnknown(b, new Set(['schemaVersion', 'releaseDigest', 'authorities', 'surfaces', 'authorityManifestDigest', 'surfaceManifestDigest', 'evidenceManifestDigest', 'policyVersion', 'authorityTaxonomyVersion', 'canonicalization', 'acceptedBy', 'acceptanceLabel', 'acceptedAt', 'supersedesBaselineDigest', 'trustMode', 'configDigest', 'policyDigest', 'catalogDigests', 'detectorVersion', 'toolBuildDigest']), 'baseline', code); if (!b || b.schemaVersion !== '1' || typeof b.releaseDigest !== 'string' || !/^[0-9a-f]{64}$/.test(b.releaseDigest) || !Array.isArray(b.authorities) || !Array.isArray(b.surfaces) || typeof b.acceptedBy !== 'string' || !b.acceptedBy.trim() || typeof b.acceptanceLabel !== 'string' || !b.acceptanceLabel.trim() || (b.supersedesBaselineDigest !== undefined && b.supersedesBaselineDigest !== null && !/^[0-9a-f]{64}$/.test(b.supersedesBaselineDigest)) || (b.trustMode !== undefined && !['signed-approval-v1', 'legacy-asserted-v1'].includes(b.trustMode)) || b.authorityTaxonomyVersion !== AUTH_TAXONOMY || b.canonicalization !== CANONICALIZATION || b.policyVersion !== 1 || !/^[0-9a-f]{64}$/.test(b.authorityManifestDigest) || !/^[0-9a-f]{64}$/.test(b.surfaceManifestDigest) || !/^[0-9a-f]{64}$/.test(b.evidenceManifestDigest) || typeof b.configDigest !== 'string' || !/^[0-9a-f]{64}$/.test(b.configDigest) || typeof b.policyDigest !== 'string' || !/^[0-9a-f]{64}$/.test(b.policyDigest) || !b.catalogDigests || typeof b.catalogDigests.authority !== 'string' || typeof b.catalogDigests.detectors !== 'string' || typeof b.catalogDigests.standards !== 'string' || typeof b.catalogDigests.schemas !== 'string' || !['literal-authority-v2', 'node-runtime-contract-v1'].includes(b.detectorVersion) || b.toolBuildDigest !== TOOL.buildDigest)
    schemaError('incompatible baseline schema', code); b.authorities.forEach((authority) => validateAuthority(authority, code)); b.surfaces.forEach(validateSurface); if (authorityDigest(b.authorities) !== b.authorityManifestDigest)
    schemaError('baseline authority manifest digest mismatch', EXIT.INTEGRITY); if (surfaceDigest(b.surfaces) !== b.surfaceManifestDigest)
    schemaError('baseline surface manifest digest mismatch', EXIT.INTEGRITY); }
function baselineConfigDigest(value) { if (value && typeof value === 'object' && !Array.isArray(value)) {
    const { authorities: _authorities, ...normalized } = value;
    return HASH(Buffer.from(`${canonicalJson(normalized)}\n`));
} return HASH(Buffer.from(`${canonicalJson(value)}\n`)); }
const COMPATIBLE_LEGACY_SCHEMA_CATALOG_DIGESTS = new Set(['61e04e506451775c3a480990dfca7754919a1626036abe29100057c8992d5b54', '467e7f5b660ed2afed77744def87b6a3e2fb783632f2a3370f11c85a36ea454b', 'cfdde163986611c3712528b21ff86fa91c18e2ed4fff4bdf23ad15e4c91117d8', '1910cb3e6b00fb944b563c86f8b188c834bfaa687a4c4ba38de4bce3524f765c', 'fca5005d4d6c003449055fa600033ed0b9b0113b9023470b43a4efe367b59b89']);
export function validateBaselineCompatibility(b, currentPolicy, currentConfig) { validateBaseline(b); const current = catalogDocuments().digests; const catalogsCompatible = b.catalogDigests?.authority === current.authority && b.catalogDigests?.detectors === current.detectors && b.catalogDigests?.standards === current.standards && (b.catalogDigests?.schemas === current.schemas || COMPATIBLE_LEGACY_SCHEMA_CATALOG_DIGESTS.has(b.catalogDigests?.schemas)); if (!catalogsCompatible || !['literal-authority-v2', 'node-runtime-contract-v1'].includes(b.detectorVersion) || b.toolBuildDigest !== TOOL.buildDigest)
    schemaError('baseline catalog or tool version is stale', EXIT.REVIEW); const digestJson = (value) => HASH(Buffer.from(`${canonicalJson(value)}\n`)); if (currentPolicy && b.policyDigest !== digestJson(currentPolicy))
    schemaError('baseline policy is stale', EXIT.REVIEW); if (currentConfig && b.configDigest !== baselineConfigDigest(currentConfig))
    schemaError('baseline config is stale', EXIT.REVIEW); }
function manifestDigest(manifest) { const normalized = { ...manifest, manifestDigest: '', files: manifest.files.map((x) => x.path === 'decision.json' ? { ...x, sha256: '', size: 0 } : x) }; return HASH(bytes(normalized)); }
function schemaIdFor(path) { const base = path.split('/').pop() ?? path; if (path === 'catalogs/schemas.json')
    return 'https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/schema-catalog.v1.json'; const map = { 'release-index.json': 'release-index.v1.schema.json', 'surface.json': 'surface.v1.schema.json', 'authority.json': 'authority.v1.schema.json', 'coverage.json': 'coverage.v1.schema.json', 'changes.json': 'changes.v1.schema.json', 'checks.json': 'checks.v1.schema.json', 'ai-bom.cdx.json': 'cyclonedx-1.7.1.schema.json', 'evidence.json': 'evidence.v1.schema.json', 'decision.json': 'decision.v1.schema.json', 'config.json': 'config.v1.schema.json', 'policy.json': 'policy.v1.schema.json', 'baseline.json': 'baseline.v1.schema.json', 'baseline-approval.dsse.json': 'dsse-envelope.v1.schema.json', 'schemas.json': 'schema-catalog.v1.schema.json', 'standards.json': 'standards-catalog.v1.schema.json', 'catalogs/authority.json': 'authority-catalog.v1.schema.json', 'catalogs/detectors.json': 'detectors-catalog.v1.schema.json', 'catalogs/standards.json': 'standards-catalog.v1.schema.json' }; const file = map[path] ?? map[base] ?? 'evidence.v1.schema.json'; return `https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/schemas/${file}`; }
function manifestFor(out, releaseDigest, placeholderDecision = false) { const files = []; let sawDecision = false; const collect = (dir) => { for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, ent.name);
    if (ent.isDirectory())
        collect(p);
    else if (ent.name !== 'evidence-manifest.json' && ent.name !== 'attestation.dsse.json') {
        const path = relative(out, p).split(sep).join('/');
        const schemaId = schemaIdFor(path);
        if (path === 'decision.json') {
            sawDecision = true;
            files.push(placeholderDecision ? { path, sha256: '', size: 0, mediaType: 'application/json', schemaId, role: 'evidence' } : { path, sha256: HASH(readFileSync(p)), size: statSync(p).size, mediaType: 'application/json', schemaId, role: 'evidence' });
        }
        else
            files.push({ path, sha256: HASH(readFileSync(p)), size: statSync(p).size, mediaType: 'application/json', schemaId, role: p.includes('/inputs/') ? 'input' : p.includes('/catalogs/') ? 'catalog' : 'evidence' });
    }
} }; collect(out); if (!sawDecision && placeholderDecision)
    files.push({ path: 'decision.json', sha256: '', size: 0, mediaType: 'application/json', schemaId: schemaIdFor('decision.json'), role: 'evidence' }); files.sort((a, b) => Buffer.from(a.path).compare(Buffer.from(b.path))); const m = { schemaVersion: '1', algorithm: 'sha256', excludes: ['evidence-manifest.json', 'attestation.dsse.json'], releaseDigest, files, manifestDigest: '' }; m.manifestDigest = manifestDigest(m); return m; }
export function makeEvidencePackage(result, out, config, policy, decision, baseline, diff, options = {}) {
    validateConfig(config);
    validatePolicy(policy);
    assertSafePath(out);
    if (existsSync(out) && (!lstatSync(out).isDirectory() || readdirSync(out).length > 0))
        throw Object.assign(new Error('evidence output already exists; refusing overwrite'), { exitCode: EXIT.INVALID });
    const noClobber = options.noClobber === true;
    const put = (path, value) => { if (noClobber) {
        writeJsonNoClobber(path, value);
        options.onCreate?.(path);
    }
    else
        writeJson(path, value); };
    if (!noClobber)
        ensureDir(out);
    else if (!existsSync(out))
        throw Object.assign(new Error('evidence output was lost during initialization'), { exitCode: EXIT.INTEGRITY });
    if (!lstatSync(out).isDirectory() || lstatSync(out).isSymbolicLink())
        throw Object.assign(new Error('evidence output is unsafe'), { exitCode: EXIT.INVALID });
    for (const child of ['inputs', 'catalogs', 'evidence']) {
        const childPath = join(out, child);
        if (noClobber) {
            try {
                mkdirSync(childPath, { mode: 0o700 });
            }
            catch (error) {
                if (error?.code === 'EEXIST')
                    throw Object.assign(new Error(`evidence target appeared during initialization: ${childPath}`), { cause: error, exitCode: EXIT.INTEGRITY });
                throw error;
            }
            options.onCreate?.(childPath);
        }
        else
            ensureDir(childPath);
    }
    const cats = catalogDocuments();
    const authorityChanges = diff ?? diffAuthorities(baseline?.authorities ?? [], result.authorities);
    const surfaceChanges = diffSurfaces(baseline?.surfaces ?? [], result.surfaces);
    const changes = { ...authorityChanges, surfaceChanges: authorityChanges.surfaceChanges ?? surfaceChanges.changes, surfaceSummary: authorityChanges.surfaceSummary ?? surfaceChanges.summary };
    put(join(out, 'release-index.json'), result.release);
    put(join(out, 'surface.json'), { schemaVersion: '1', surfaces: result.surfaces });
    put(join(out, 'authority.json'), authorityDoc(result.authorities));
    put(join(out, 'coverage.json'), result.coverage);
    put(join(out, 'changes.json'), changes);
    put(join(out, 'checks.json'), { schemaVersion: '1', checks: [{ id: 'static-discovery', status: result.coverage.complete ? 'PASS' : 'REVIEW' }, { id: 'authority-manifest-integrity', status: 'PASS' }, { id: 'release-index-integrity', status: 'PASS' }, { id: 'schema-catalog-integrity', status: 'PASS' }] });
    put(join(out, 'ai-bom.cdx.json'), bom(result));
    put(join(out, 'inputs/config.json'), redactEvidenceValue(config));
    put(join(out, 'inputs/policy.json'), policy);
    if (baseline)
        put(join(out, 'inputs/baseline.json'), baseline);
    if (options.baselineApproval)
        put(join(out, 'inputs/baseline-approval.dsse.json'), options.baselineApproval);
    put(join(out, 'catalogs/authority.json'), cats.authority);
    put(join(out, 'catalogs/detectors.json'), cats.detectors);
    put(join(out, 'catalogs/standards.json'), cats.standards);
    put(join(out, 'catalogs/schemas.json'), cats.schemaCatalog);
    const items = [];
    for (const s of result.surfaces) {
        const item = { id: s.id, kind: s.kind, source: s.source, sha256: s.evidence.sha256 };
        items.push(item);
        put(join(out, 'evidence', `${s.id}.json`), s);
    }
    put(join(out, 'evidence.json'), { schemaVersion: '1', items });
    const configDigest = HASH(readFileSync(join(out, 'inputs/config.json')));
    const policyDigest = HASH(readFileSync(join(out, 'inputs/policy.json')));
    const baselineDigest = baseline ? HASH(readFileSync(join(out, 'inputs/baseline.json'))) : null;
    const artifactDigest = (name) => HASH(readFileSync(join(out, name)));
    const approvalDigest = options.baselineApproval ? artifactDigest('inputs/baseline-approval.dsse.json') : null;
    const finalDecision = { schemaVersion: '1', verdict: decision?.verdict ?? 'REVIEW', reasonCodes: decision?.reasonCodes ?? ['baseline.missing'], exitCode: decision?.exitCode ?? EXIT.REVIEW, baselineReleaseDigest: decision?.baselineReleaseDigest ?? baseline?.releaseDigest ?? null, checkedAt: 'deterministic', coverage: decision?.coverage ?? (result.coverage.complete ? 'complete' : 'incomplete'), releaseDigest: result.release.releaseDigest, policyDigest, configDigest, baselineDigest, authorityDigest: artifactDigest('authority.json'), surfaceDigest: artifactDigest('surface.json'), changesDigest: artifactDigest('changes.json'), checksDigest: artifactDigest('checks.json'), bomDigest: artifactDigest('ai-bom.cdx.json'), catalogDigests: cats.digests, evidenceManifestDigest: null, requiredChecks: ['static-discovery', 'authority-manifest-integrity', 'release-index-integrity', 'schema-catalog-integrity'], completedChecks: result.coverage.complete ? ['static-discovery', 'authority-manifest-integrity', 'release-index-integrity', 'schema-catalog-integrity'] : ['authority-manifest-integrity', 'release-index-integrity', 'schema-catalog-integrity'], limitations: result.coverage.gaps, ...(decision?.baselineTrust ? { baselineTrust: decision.baselineTrust, baselineApprovalDigest: approvalDigest, baselineApprovalKeyId: decision.baselineApprovalKeyId ?? null, baselineApprovalAcceptedBy: decision.baselineApprovalAcceptedBy ?? null, baselineApprovalMode: decision.baselineApprovalMode ?? null, baselineApprovalIdentityProof: decision.baselineApprovalIdentityProof ?? null, baselineApprovalHumanPresenceVerified: decision.baselineApprovalHumanPresenceVerified ?? null } : {}) };
    const firstManifest = manifestFor(out, result.release.releaseDigest, true);
    finalDecision.evidenceManifestDigest = firstManifest.manifestDigest;
    put(join(out, 'decision.json'), finalDecision);
    const finalManifest = manifestFor(out, result.release.releaseDigest);
    put(join(out, 'evidence-manifest.json'), finalManifest);
    return { output: out };
}
export function baselineFromEvidence(path) { const dir = statSync(path).isDirectory() ? path : dirname(path); verifyEvidenceManifest(dir); const authority = loadJson(join(dir, 'authority.json')); const surface = loadJson(join(dir, 'surface.json')); const release = loadJson(join(dir, 'release-index.json')); const manifest = loadJson(join(dir, 'evidence-manifest.json')); const policy = loadJson(join(dir, 'inputs/policy.json')); const config = loadJson(join(dir, 'inputs/config.json')); const coverage = loadJson(join(dir, 'coverage.json')); const cats = catalogDocuments(); validatePolicy(policy); validateConfig(config); authority.authorities.forEach(validateAuthority); surface.surfaces.forEach(validateSurface); if (canonicalJson(authorityDoc(authority.authorities)) !== canonicalJson(authority))
    schemaError('authority manifest does not match artifact', EXIT.INTEGRITY); if (canonicalJson(surfaceDoc(surface.surfaces)) !== canonicalJson(surface))
    schemaError('surface manifest does not match artifact', EXIT.INTEGRITY); return { schemaVersion: '1', releaseDigest: release.releaseDigest, authorities: authority.authorities, surfaces: surface.surfaces, authorityManifestDigest: authorityDigest(authority.authorities), surfaceManifestDigest: surfaceDigest(surface.surfaces), evidenceManifestDigest: manifest.manifestDigest, policyVersion: policy.version, authorityTaxonomyVersion: AUTH_TAXONOMY, canonicalization: CANONICALIZATION, acceptedBy: 'local-user', acceptanceLabel: 'accepted', configDigest: baselineConfigDigest(config), policyDigest: HASH(readFileSync(join(dir, 'inputs/policy.json'))), catalogDigests: cats.digests, detectorVersion: coverage.detectorVersion, toolBuildDigest: TOOL.buildDigest }; }
export function createBaseline(evidence, path, acceptedBy, supersedesBaselineDigest = null, noClobber = false) { const b = { ...evidence, acceptedBy, acceptedAt: 'deterministic', supersedesBaselineDigest }; validateBaseline(b); if (noClobber)
    writeJsonNoClobber(path, b);
else
    writeJson(path, b); }
export function verifyEvidenceManifest(dir, strictClaims = false) {
    dir = resolve(dir);
    assertSafePath(dir);
    if (!existsSync(dir) || !lstatSync(dir).isDirectory() || lstatSync(dir).isSymbolicLink() || !existsSync(join(dir, 'evidence-manifest.json')) || lstatSync(join(dir, 'evidence-manifest.json')).isSymbolicLink())
        schemaError('evidence package is unavailable');
    const manifest = loadJson(join(dir, 'evidence-manifest.json'));
    rejectUnknown(manifest, new Set(['schemaVersion', 'algorithm', 'excludes', 'releaseDigest', 'files', 'manifestDigest']), 'evidence manifest');
    if (manifest.schemaVersion !== '1' || manifest.algorithm !== 'sha256' || !Array.isArray(manifest.files) || !/^[0-9a-f]{64}$/.test(manifest.manifestDigest))
        schemaError('invalid evidence manifest');
    for (const item of manifest.files) {
        rejectUnknown(item, new Set(['path', 'sha256', 'size', 'mediaType', 'schemaId', 'role']), 'manifest entry');
        if (typeof item.path !== 'string' || isAbsolute(item.path) || item.path.split('/').includes('..') || !/^[0-9a-f]{64}$/.test(item.sha256) || !Number.isInteger(item.size) || item.size < 0 || item.mediaType !== 'application/json' || typeof item.schemaId !== 'string' || !['input', 'catalog', 'evidence'].includes(item.role))
            schemaError('invalid evidence manifest entry');
        const file = resolve(dir, item.path);
        assertSafePath(file);
        if (!inside(dir, file) || !existsSync(file) || lstatSync(file).isSymbolicLink() || HASH(readFileSync(file)) !== item.sha256 || statSync(file).size !== item.size)
            schemaError(`evidence tamper detected: ${item.path}`);
    }
    const listed = new Set(manifest.files.map((x) => String(x.path)));
    const discovered = [];
    const walk = (base) => { for (const ent of readdirSync(base, { withFileTypes: true })) {
        const pth = join(base, ent.name);
        const rel = relative(dir, pth).split(sep).join('/');
        if (ent.isDirectory())
            walk(pth);
        else if (ent.name !== 'evidence-manifest.json' && ent.name !== 'attestation.dsse.json')
            discovered.push(rel);
    } };
    walk(dir);
    if (discovered.some(x => !listed.has(x)) || [...listed].some((x) => !discovered.includes(x)))
        schemaError('evidence manifest file set mismatch');
    if (manifestDigest(manifest) !== manifest.manifestDigest)
        schemaError('evidence manifest digest mismatch');
    const required = ['release-index.json', 'surface.json', 'authority.json', 'decision.json', 'coverage.json', 'checks.json', 'ai-bom.cdx.json', 'evidence.json', 'changes.json', 'inputs/config.json', 'inputs/policy.json', 'catalogs/authority.json', 'catalogs/detectors.json', 'catalogs/standards.json', 'catalogs/schemas.json'];
    for (const name of required)
        if (!manifest.files.some((x) => x.path === name))
            schemaError(`missing required evidence artifact: ${name}`);
    validateArtifactDocs(dir, strictClaims);
}
export function dssePae(type, body) { const typeBytes = Buffer.isBuffer(type) ? type : Buffer.from(type); const bodyBytes = Buffer.isBuffer(body) ? body : Buffer.from(body); const sp = Buffer.from(' '); return Buffer.concat([Buffer.from('DSSEv1'), sp, Buffer.from(String(typeBytes.length)), sp, typeBytes, sp, Buffer.from(String(bodyBytes.length)), sp, bodyBytes]); }
const pae = dssePae;
function keyId(pubPem) { return HASH(createPublicKey(pubPem).export({ format: 'der', type: 'spki' })); }
function strictB64(value) { if (typeof value !== 'string' || value.length === 0 || /[^A-Za-z0-9+/_=-]/.test(value) || /[+/].*[-_]|[-_].*[+/]/.test(value))
    throw new Error('invalid canonical base64'); const url = /[-_]/.test(value); const normalized = value.replaceAll('-', '+').replaceAll('_', '/'); if (normalized.length % 4 === 1 || /=/.test(normalized.slice(0, -2)))
    throw new Error('invalid canonical base64'); const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4); if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(padded))
    throw new Error('invalid canonical base64'); const b = Buffer.from(padded, 'base64'); const canonical = b.toString('base64'); const expected = url ? canonical.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '') : canonical; if (value !== expected && value !== (url ? expected + '='.repeat((4 - expected.length % 4) % 4) : canonical))
    throw new Error('non-canonical base64'); return b; }
const BASELINE_APPROVAL_TYPE = 'application/vnd.avpax.baseline-approval.v1+json';
const BASELINE_APPROVAL_STATEMENT = 'https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/baseline-approval/v1';
function privateSigningKey(path, passphrase) {
    if (!passphrase)
        throw Object.assign(new Error('passphrase required for baseline approval'), { exitCode: EXIT.INVALID });
    assertSafePath(path);
    if (!existsSync(path))
        throw Object.assign(new Error(`approval private key unavailable: ${path}`), { exitCode: EXIT.INCOMPLETE });
    const st = lstatSync(path);
    if (st.isSymbolicLink() || !st.isFile() || (st.mode & 0o077))
        throw Object.assign(new Error('approval private key must be regular and mode 0600'), { exitCode: EXIT.INVALID });
    const privateKey = createPrivateKey({ key: readFileSync(path), format: 'pem', passphrase });
    const publicKey = createPublicKey(privateKey).export({ type: 'spki', format: 'pem' }).toString();
    return { privateKey, publicKey, keyId: keyId(publicKey) };
}
function validateBaselineApprovalPayload(payload) {
    rejectUnknown(payload, new Set(['schemaVersion', 'type', 'baselineDigest', 'releaseDigest', 'policyDigest', 'acceptedBy', 'acceptanceLabel', 'approvalMode', 'identityProof', 'humanPresenceVerified', 'approvedAt', 'approverKeyId', 'approverPublicKey', 'supersedesApprovalDigest']), 'baseline approval payload', EXIT.INTEGRITY);
    const digest = (value) => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
    if (payload.schemaVersion !== '1' || payload.type !== BASELINE_APPROVAL_STATEMENT || !digest(payload.baselineDigest) || !digest(payload.releaseDigest) || !digest(payload.policyDigest) || typeof payload.acceptedBy !== 'string' || !payload.acceptedBy.trim() || payload.acceptedBy.length > 256 || typeof payload.acceptanceLabel !== 'string' || !payload.acceptanceLabel.trim() || payload.acceptanceLabel.length > 256 || !['interactive-terminal', 'noninteractive-explicit'].includes(payload.approvalMode) || payload.identityProof !== 'key-possession-only' || payload.humanPresenceVerified !== false || typeof payload.approvedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(payload.approvedAt) || !digest(payload.approverKeyId) || typeof payload.approverPublicKey !== 'string' || payload.approverPublicKey.length > 16384 || (payload.supersedesApprovalDigest !== null && !digest(payload.supersedesApprovalDigest)))
        schemaError('invalid baseline approval payload', EXIT.INTEGRITY);
    let publicId;
    try {
        publicId = keyId(payload.approverPublicKey);
    }
    catch {
        schemaError('invalid baseline approval public key', EXIT.INTEGRITY);
    }
    if (publicId !== payload.approverKeyId)
        schemaError('baseline approval key identifier mismatch', EXIT.INTEGRITY);
    return payload;
}
export function createBaselineApprovalEnvelope(baselinePath, privatePath, passphrase, acceptedBy, acceptanceLabel, approvalMode, supersedesApprovalDigest = null) {
    assertSafePath(baselinePath);
    const baseline = loadJson(baselinePath);
    validateBaseline(baseline);
    const baselineDigest = HASH(readFileSync(baselinePath));
    if (!acceptedBy.trim() || acceptedBy.length > 256 || !acceptanceLabel.trim() || acceptanceLabel.length > 256)
        throw Object.assign(new Error('approver label and acceptance label must be non-empty and at most 256 characters'), { exitCode: EXIT.INVALID });
    if (!['interactive-terminal', 'noninteractive-explicit'].includes(approvalMode))
        throw Object.assign(new Error('invalid approval mode'), { exitCode: EXIT.INVALID });
    if (supersedesApprovalDigest !== null && !/^[0-9a-f]{64}$/.test(supersedesApprovalDigest))
        throw Object.assign(new Error('invalid superseded approval digest'), { exitCode: EXIT.INVALID });
    const signer = privateSigningKey(privatePath, passphrase);
    const payload = { schemaVersion: '1', type: BASELINE_APPROVAL_STATEMENT, baselineDigest, releaseDigest: baseline.releaseDigest, policyDigest: baseline.policyDigest, acceptedBy: acceptedBy.trim(), acceptanceLabel: acceptanceLabel.trim(), approvalMode, identityProof: 'key-possession-only', humanPresenceVerified: false, approvedAt: new Date().toISOString(), approverKeyId: signer.keyId, approverPublicKey: signer.publicKey, supersedesApprovalDigest };
    const body = bytes(payload);
    const type = Buffer.from(BASELINE_APPROVAL_TYPE);
    const envelope = { payloadType: BASELINE_APPROVAL_TYPE, payload: body.toString('base64'), signatures: [{ keyid: signer.keyId, sig: sign(null, pae(type, body), signer.privateKey).toString('base64') }] };
    return { envelope, payload, publicKey: signer.publicKey, keyId: signer.keyId };
}
export function baselineApprovalPublicKeyId(publicKeyPath) {
    assertSafePath(publicKeyPath);
    if (!existsSync(publicKeyPath))
        throw Object.assign(new Error(`trusted approver key unavailable: ${publicKeyPath}`), { exitCode: EXIT.INCOMPLETE });
    const st = lstatSync(publicKeyPath);
    if (st.isSymbolicLink() || !st.isFile())
        throw Object.assign(new Error('trusted approver key must be a regular file'), { exitCode: EXIT.INTEGRITY });
    return keyId(readFileSync(publicKeyPath, 'utf8'));
}
export function verifyBaselineApprovalFile(approvalPath, baselinePath, trustedPublicKeyPath) {
    try {
        assertSafePath(approvalPath);
        assertSafePath(baselinePath);
        if (!existsSync(approvalPath))
            return { valid: false, bound: false, reason: 'baseline approval is missing' };
        const st = lstatSync(approvalPath);
        if (st.isSymbolicLink() || !st.isFile())
            return { valid: false, bound: false, reason: 'baseline approval must be a regular file' };
        const approvalBytes = readFileSync(approvalPath);
        const envelope = loadJson(approvalPath);
        rejectUnknown(envelope, new Set(['payloadType', 'payload', 'signatures']), 'baseline approval envelope', EXIT.INTEGRITY);
        if (envelope.payloadType !== BASELINE_APPROVAL_TYPE || !Array.isArray(envelope.signatures) || envelope.signatures.length !== 1)
            return { valid: false, bound: false, reason: 'invalid baseline approval DSSE envelope' };
        const signature = envelope.signatures[0];
        rejectUnknown(signature, new Set(['keyid', 'sig']), 'baseline approval signature', EXIT.INTEGRITY);
        const body = strictB64(envelope.payload);
        const parsed = new StrictJsonParser(body.toString('utf8')).parse();
        const payload = validateBaselineApprovalPayload(parsed);
        if (typeof signature.keyid !== 'string' || signature.keyid !== payload.approverKeyId || typeof signature.sig !== 'string')
            return { valid: false, bound: false, reason: 'baseline approval signature metadata mismatch' };
        const publicKey = createPublicKey(payload.approverPublicKey);
        if (!verify(null, pae(Buffer.from(BASELINE_APPROVAL_TYPE), body), publicKey, strictB64(signature.sig)))
            return { valid: false, bound: false, reason: 'baseline approval signature verification failed' };
        if (trustedPublicKeyPath) {
            const trustedId = baselineApprovalPublicKeyId(trustedPublicKeyPath);
            if (trustedId !== payload.approverKeyId)
                return { valid: false, bound: false, reason: 'baseline approval was not signed by the trusted approver key' };
        }
        const baseline = loadJson(baselinePath);
        validateBaseline(baseline);
        const baselineDigest = HASH(readFileSync(baselinePath));
        const bound = payload.baselineDigest === baselineDigest && payload.releaseDigest === baseline.releaseDigest && payload.policyDigest === baseline.policyDigest;
        return { valid: true, bound, ...(bound ? {} : { reason: 'baseline approval does not bind the current baseline' }), approvalDigest: HASH(approvalBytes), baselineDigest: payload.baselineDigest, approverKeyId: payload.approverKeyId, acceptedBy: payload.acceptedBy, acceptanceLabel: payload.acceptanceLabel, approvalMode: payload.approvalMode, identityProof: payload.identityProof, humanPresenceVerified: payload.humanPresenceVerified, approverPublicKey: payload.approverPublicKey };
    }
    catch (error) {
        return { valid: false, bound: false, reason: error instanceof Error ? error.message : String(error) };
    }
}
export function generateKeyPair(out, passphrase, name = process.env.AVPAX_KEY_NAME ?? 'ed25519') { if (!passphrase)
    throw Object.assign(new Error('passphrase required via --passphrase or AVPAX_KEY_PASSPHRASE'), { exitCode: EXIT.INVALID }); if (!/^[A-Za-z0-9._-]+$/.test(name))
    throw Object.assign(new Error('unsafe key name'), { exitCode: EXIT.INVALID }); out = resolve(out); assertSafePath(out); if (existsSync(out) && lstatSync(out).isSymbolicLink())
    throw Object.assign(new Error('refusing symlink key directory'), { exitCode: EXIT.INVALID }); ensureDir(out); const paths = [`${name}-private.pem`, `${name}-public.pem`, `${name}-keyid.txt`]; if (paths.some(p => existsSync(join(out, p))))
    throw Object.assign(new Error('key files already exist; refusing overwrite'), { exitCode: EXIT.INVALID }); const kp = generateKeyPairSync('ed25519'); const priv = kp.privateKey.export({ type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase }); const pub = kp.publicKey.export({ type: 'spki', format: 'pem' }); const fingerprint = keyId(pub); safeWrite(join(out, paths[0]), priv, 0o600); safeWrite(join(out, paths[1]), pub, 0o644); safeWrite(join(out, paths[2]), `${fingerprint}\n`, 0o644); return fingerprint; }
export function signEvidence(dir, privatePath, passphrase) { if (!passphrase)
    throw Object.assign(new Error('passphrase required for signing'), { exitCode: EXIT.INVALID }); verifyEvidenceManifest(dir); assertSafePath(privatePath); const st = lstatSync(privatePath); if (st.isSymbolicLink() || !st.isFile() || (st.mode & 0o077))
    throw Object.assign(new Error('private key must be regular and mode 0600'), { exitCode: EXIT.INVALID }); const statement = createStatement(dir); const body = bytes(statement); const type = Buffer.from('application/vnd.in-toto+json'); const priv = createPrivateKey({ key: readFileSync(privatePath), format: 'pem', passphrase }); const pub = createPublicKey(priv).export({ type: 'spki', format: 'pem' }).toString(); safeWrite(join(dir, 'attestation.dsse.json'), `${canonicalJson({ payloadType: type.toString(), payload: body.toString('base64'), signatures: [{ keyid: keyId(pub), sig: sign(null, pae(type, body), priv).toString('base64') }] })}\n`); }
function createStatement(dir) { verifyEvidenceManifest(dir); const p = (name) => HASH(readFileSync(join(dir, name))); const decision = loadJson(join(dir, 'decision.json')); const baseline = existsSync(join(dir, 'inputs/baseline.json')) ? { sha256: p('inputs/baseline.json') } : null; const cats = { authority: p('catalogs/authority.json'), detectors: p('catalogs/detectors.json'), standards: p('catalogs/standards.json'), schemas: p('catalogs/schemas.json') }; return { _type: 'https://in-toto.io/Statement/v1', subject: [{ name: 'release-index.json', digest: { sha256: loadJson(join(dir, 'release-index.json')).releaseDigest } }], predicateType: 'https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/attestation/v1/predicate.schema.json', predicate: { evidenceManifest: { sha256: loadJson(join(dir, 'evidence-manifest.json')).manifestDigest }, decision: { verdict: decision.verdict, sha256: p('decision.json') }, baseline, policy: { sha256: p('inputs/policy.json') }, config: { sha256: p('inputs/config.json') }, catalogs: { ...cats }, artifacts: { releaseIndex: p('release-index.json'), surface: p('surface.json'), authority: p('authority.json'), coverage: p('coverage.json'), changes: p('changes.json'), checks: p('checks.json'), bom: p('ai-bom.cdx.json'), evidence: p('evidence.json') }, coverage: { complete: decision.coverage === 'complete', limitations: decision.limitations }, checks: loadJson(join(dir, 'checks.json')).checks.map((c) => c.id), tool: TOOL, standards: loadJson(join(dir, 'catalogs/standards.json')).standards.map((s) => `${s.id}@${s.version}`) } }; }
function validatePredicate(predicate) { rejectUnknown(predicate, new Set(['evidenceManifest', 'decision', 'baseline', 'policy', 'config', 'catalogs', 'artifacts', 'coverage', 'checks', 'tool', 'standards']), 'attestation predicate'); for (const k of ['evidenceManifest', 'policy', 'config']) {
    rejectUnknown(predicate[k], new Set(['sha256']), `attestation ${k}`);
} rejectUnknown(predicate.decision, new Set(['verdict', 'sha256']), 'attestation decision'); rejectUnknown(predicate.catalogs, new Set(['authority', 'detectors', 'standards', 'schemas']), 'attestation catalogs'); rejectUnknown(predicate.artifacts, new Set(['releaseIndex', 'surface', 'authority', 'coverage', 'changes', 'checks', 'bom', 'evidence']), 'attestation artifacts'); rejectUnknown(predicate.coverage, new Set(['complete', 'limitations']), 'attestation coverage'); rejectUnknown(predicate.tool, new Set(['name', 'version', 'buildDigest']), 'attestation tool'); if (predicate.baseline !== null) {
    rejectUnknown(predicate.baseline, new Set(['sha256']), 'attestation baseline');
} if (!predicate.evidenceManifest || !/^[0-9a-f]{64}$/.test(predicate.evidenceManifest.sha256) || !predicate.decision || !['PASS', 'REVIEW', 'FAIL'].includes(predicate.decision.verdict) || !/^[0-9a-f]{64}$/.test(predicate.decision.sha256) || (predicate.baseline !== null && (!predicate.baseline || !/^[0-9a-f]{64}$/.test(predicate.baseline.sha256))) || !predicate.policy || !/^[0-9a-f]{64}$/.test(predicate.policy.sha256) || !predicate.config || !/^[0-9a-f]{64}$/.test(predicate.config.sha256) || !predicate.catalogs || !['authority', 'detectors', 'standards', 'schemas'].every(k => /^[0-9a-f]{64}$/.test(predicate.catalogs[k])) || !predicate.artifacts || !['releaseIndex', 'surface', 'authority', 'coverage', 'changes', 'checks', 'bom', 'evidence'].every(k => /^[0-9a-f]{64}$/.test(predicate.artifacts[k])) || !predicate.coverage || typeof predicate.coverage.complete !== 'boolean' || !Array.isArray(predicate.coverage.limitations) || !Array.isArray(predicate.checks) || predicate.checks.some((x) => typeof x !== 'string') || !predicate.tool || canonicalJson(predicate.tool) !== canonicalJson(TOOL) || !Array.isArray(predicate.standards))
    throw new Error('invalid attestation predicate'); }
export function verifyAttestationFile(file, publicPath, evidenceDir, subjectPath) {
    try {
        assertSafePath(file);
        const pubPaths = Array.isArray(publicPath) ? publicPath : [publicPath];
        if (!pubPaths.length)
            throw new Error('trusted public key is required');
        pubPaths.forEach(assertSafePath);
        const env = loadJson(file);
        rejectUnknown(env, new Set(['payloadType', 'payload', 'signatures']), 'DSSE envelope');
        if (env.payloadType !== 'application/vnd.in-toto+json' || !Array.isArray(env.signatures) || env.signatures.length < 1)
            return { valid: false, reason: 'invalid DSSE envelope' };
        const body = strictB64(env.payload);
        const trusted = pubPaths.map(p => createPublicKey(readFileSync(p, 'utf8')));
        const good = env.signatures.some((s) => trusted.some(pub => { try {
            return s && typeof s.sig === 'string' && verify(null, pae(Buffer.from(env.payloadType), body), pub, strictB64(s.sig));
        }
        catch {
            return false;
        } }));
        if (!good)
            return { valid: false, reason: 'signature verification failed' };
        const statement = new StrictJsonParser(body.toString('utf8')).parse();
        if (statement._type !== 'https://in-toto.io/Statement/v1' || !Array.isArray(statement.subject) || statement.subject.length !== 1 || statement.subject[0]?.name !== 'release-index.json' || statement.predicateType !== 'https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/attestation/v1/predicate.schema.json')
            return { valid: false, reason: 'invalid in-toto Statement' };
        const releaseDigest = statement.subject[0]?.digest?.sha256;
        if (typeof releaseDigest !== 'string' || !/^[0-9a-f]{64}$/.test(releaseDigest))
            return { valid: false, reason: 'missing release digest' };
        validatePredicate(statement.predicate);
        const dir = evidenceDir ? resolve(evidenceDir) : (existsSync(join(dirname(file), 'evidence-manifest.json')) ? dirname(file) : '');
        if (!dir || !existsSync(dir))
            return { valid: false, reason: 'evidence package is required' };
        assertSafePath(dir);
        verifyEvidenceManifest(dir, true);
        const p = (name) => HASH(readFileSync(join(dir, name)));
        const release = loadJson(join(dir, 'release-index.json'));
        const authority = loadJson(join(dir, 'authority.json'));
        const baseline = existsSync(join(dir, 'inputs/baseline.json')) ? loadJson(join(dir, 'inputs/baseline.json')) : null;
        const policy = loadJson(join(dir, 'inputs/policy.json'));
        const config = loadJson(join(dir, 'inputs/config.json'));
        const coverage = loadJson(join(dir, 'coverage.json'));
        const changes = loadJson(join(dir, 'changes.json'));
        const checks = loadJson(join(dir, 'checks.json'));
        const decision = loadJson(join(dir, 'decision.json'));
        const cats = catalogDocuments();
        validateBaselineIfPresent(baseline);
        validatePolicy(policy);
        validateConfig(config);
        authority.authorities.forEach(validateAuthority);
        if (canonicalJson(loadJson(join(dir, 'catalogs/authority.json'))) !== canonicalJson(cats.authority) || canonicalJson(loadJson(join(dir, 'catalogs/detectors.json'))) !== canonicalJson(cats.detectors) || canonicalJson(loadJson(join(dir, 'catalogs/standards.json'))) !== canonicalJson(cats.standards) || canonicalJson(loadJson(join(dir, 'catalogs/schemas.json'))) !== canonicalJson(cats.schemaCatalog))
            return { valid: false, reason: 'immutable catalog mismatch' };
        if (release.releaseDigest !== releaseDigest || p('release-index.json') !== statement.predicate.artifacts.releaseIndex || loadJson(join(dir, 'evidence-manifest.json')).manifestDigest !== statement.predicate.evidenceManifest.sha256 || p('decision.json') !== statement.predicate.decision.sha256 || decision.verdict !== statement.predicate.decision.verdict || (baseline ? p('inputs/baseline.json') : null) !== (statement.predicate.baseline?.sha256 ?? null) || p('inputs/policy.json') !== statement.predicate.policy.sha256 || p('inputs/config.json') !== statement.predicate.config.sha256 || p('catalogs/authority.json') !== statement.predicate.catalogs.authority || p('catalogs/detectors.json') !== statement.predicate.catalogs.detectors || p('catalogs/standards.json') !== statement.predicate.catalogs.standards || p('catalogs/schemas.json') !== statement.predicate.catalogs.schemas || p('surface.json') !== statement.predicate.artifacts.surface || p('authority.json') !== statement.predicate.artifacts.authority || p('coverage.json') !== statement.predicate.artifacts.coverage || p('changes.json') !== statement.predicate.artifacts.changes || p('checks.json') !== statement.predicate.artifacts.checks || p('ai-bom.cdx.json') !== statement.predicate.artifacts.bom || p('evidence.json') !== statement.predicate.artifacts.evidence || canonicalJson(checks.checks.map((c) => c.id)) !== canonicalJson(statement.predicate.checks) || statement.predicate.coverage.complete !== (coverage.complete === true) || canonicalJson(statement.predicate.standards) !== canonicalJson(loadJson(join(dir, 'catalogs/standards.json')).standards.map((s) => `${s.id}@${s.version}`)))
            return { valid: false, reason: 'attestation predicate binding mismatch' };
        const currentSurfaces = loadJson(join(dir, 'surface.json')).surfaces;
        const result = { release, surfaces: currentSurfaces, authorities: authority.authorities, coverage, summary: {}, files: {} };
        const surfaceDiff = diffSurfaces(baseline?.surfaces ?? [], currentSurfaces);
        const recomputedDiff = { ...diffAuthorities(baseline?.authorities ?? [], authority.authorities), surfaceChanges: surfaceDiff.changes, surfaceSummary: surfaceDiff.summary };
        if (canonicalJson(recomputedDiff) !== canonicalJson(changes))
            return { valid: false, reason: 'semantic diff does not match evidence' };
        if (baseline)
            validateBaselineCompatibility(baseline, policy, config);
        let expected = policyDecision(result, recomputedDiff, baseline, policy, p('inputs/policy.json'));
        if (decision.baselineTrust) {
            if (!['PROVISIONAL', 'APPROVED', 'LEGACY_ASSERTED'].includes(decision.baselineTrust))
                return { valid: false, reason: 'invalid baseline trust state' };
            let trust = { baselineTrust: decision.baselineTrust };
            const approvalPath = join(dir, 'inputs/baseline-approval.dsse.json');
            if (decision.baselineTrust === 'APPROVED') {
                if (!baseline || !existsSync(approvalPath))
                    return { valid: false, reason: 'approved decision is missing its baseline approval' };
                const approval = verifyBaselineApprovalFile(approvalPath, join(dir, 'inputs/baseline.json'));
                if (!approval.valid || !approval.bound)
                    return { valid: false, reason: approval.reason ?? 'invalid baseline approval' };
                trust = { baselineTrust: 'APPROVED', approvalDigest: approval.approvalDigest, approverKeyId: approval.approverKeyId, acceptedBy: approval.acceptedBy, approvalMode: approval.approvalMode, identityProof: approval.identityProof, humanPresenceVerified: approval.humanPresenceVerified };
            }
            else if (existsSync(approvalPath))
                return { valid: false, reason: 'non-approved decision unexpectedly contains a baseline approval' };
            else if (decision.baselineTrust === 'PROVISIONAL')
                trust = { baselineTrust: 'PROVISIONAL', reasonCode: decision.reasonCodes.includes('baseline.approval-stale') ? 'baseline.approval-stale' : 'baseline.approval-required' };
            expected = applyBaselineTrust(expected, trust);
        }
        const expectedDecision = { schemaVersion: '1', verdict: expected.verdict, reasonCodes: expected.reasonCodes, exitCode: expected.exitCode, baselineReleaseDigest: expected.baselineReleaseDigest, checkedAt: 'deterministic', coverage: expected.coverage, releaseDigest: release.releaseDigest, policyDigest: p('inputs/policy.json'), configDigest: p('inputs/config.json'), baselineDigest: baseline ? p('inputs/baseline.json') : null, authorityDigest: p('authority.json'), surfaceDigest: p('surface.json'), changesDigest: p('changes.json'), checksDigest: p('checks.json'), bomDigest: p('ai-bom.cdx.json'), catalogDigests: cats.digests, evidenceManifestDigest: loadJson(join(dir, 'evidence-manifest.json')).manifestDigest, requiredChecks: ['static-discovery', 'authority-manifest-integrity', 'release-index-integrity', 'schema-catalog-integrity'], completedChecks: coverage.complete ? ['static-discovery', 'authority-manifest-integrity', 'release-index-integrity', 'schema-catalog-integrity'] : ['authority-manifest-integrity', 'release-index-integrity', 'schema-catalog-integrity'], limitations: coverage.gaps, ...(expected.baselineTrust ? { baselineTrust: expected.baselineTrust, baselineApprovalDigest: expected.baselineTrust === 'APPROVED' ? p('inputs/baseline-approval.dsse.json') : null, baselineApprovalKeyId: expected.baselineApprovalKeyId ?? null, baselineApprovalAcceptedBy: expected.baselineApprovalAcceptedBy ?? null, baselineApprovalMode: expected.baselineApprovalMode ?? null, baselineApprovalIdentityProof: expected.baselineApprovalIdentityProof ?? null, baselineApprovalHumanPresenceVerified: expected.baselineApprovalHumanPresenceVerified ?? null } : {}) };
        if (canonicalJson(expectedDecision) !== canonicalJson(decision))
            return { valid: false, reason: 'decision semantics do not match evidence' };
        if (subjectPath) {
            assertSafePath(subjectPath);
            validateConfig(config);
            if (scanProject(subjectPath, config).release.releaseDigest !== releaseDigest)
                return { valid: false, reason: 'subject release does not match attestation' };
        }
        return { valid: true, releaseDigest };
    }
    catch (e) {
        return { valid: false, reason: e instanceof Error ? e.message : String(e) };
    }
}
function validateBaselineIfPresent(b, code = EXIT.INVALID) { if (b)
    validateBaseline(b, code); }
//# sourceMappingURL=index.js.map