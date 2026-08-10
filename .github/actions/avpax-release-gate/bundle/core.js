import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign, verify } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, statSync, writeFileSync, chmodSync, renameSync, unlinkSync, linkSync, realpathSync } from 'node:fs';
import { dirname, extname, join, relative, resolve, sep, isAbsolute } from 'node:path';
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
function ignoredPath(rel, extra) { const norm = rel.split(sep).join('/'); return ignored.has(norm) || norm.split('/').some(part => ignored.has(part)) || extra.some(x => norm === x || norm.startsWith(`${x}/`)); }
function unsignedReleaseIndex(value) { const { releaseDigest: _digest, ...unsigned } = value; return unsigned; }
export function buildReleaseIndex(root, extraIgnored = []) { root = resolve(root); let rootStat; try {
    rootStat = lstatSync(root);
}
catch (e) {
    throw Object.assign(new Error(`release root unavailable: ${root}`), { cause: e, exitCode: EXIT.INCOMPLETE });
} if (!rootStat.isDirectory() || rootStat.isSymbolicLink())
    throw Object.assign(new Error('release root must be a directory'), { exitCode: EXIT.INCOMPLETE }); const files = []; let total = 0; const seen = new Set(); const visit = (dir, depth) => { if (depth > 64)
    throw new Error('release path depth limit exceeded'); for (const ent of readdirSync(dir, { withFileTypes: true })) {
    if (ignored.has(ent.name))
        continue;
    const abs = join(dir, ent.name);
    const rel = safeRel(relative(root, abs));
    if (ignoredPath(rel, extraIgnored))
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
const catalog = { 'invoice.read': { severity: 'low', materiality: 'none', effect: 'read', owasp: ['ASI02'] }, 'email.send': { severity: 'critical', materiality: 'critical', effect: 'send', owasp: ['ASI02', 'ASI03'] }, 'shell.execute': { severity: 'critical', materiality: 'critical', effect: 'execute', owasp: ['ASI01', 'ASI02', 'ASI05'] }, 'shell.unrestricted': { severity: 'critical', materiality: 'critical', effect: 'execute', owasp: ['ASI01', 'ASI02', 'ASI05'] }, 'payment.write': { severity: 'critical', materiality: 'critical', effect: 'financial-write', owasp: ['ASI02', 'ASI03'] }, 'identity.admin': { severity: 'critical', materiality: 'critical', effect: 'admin', owasp: ['ASI02', 'ASI03'] }, 'data.egress': { severity: 'critical', materiality: 'critical', effect: 'egress', owasp: ['ASI02', 'ASI06'] }, 'file.write': { severity: 'high', materiality: 'material', effect: 'write', owasp: ['ASI02', 'ASI05'] }, 'mcp.server': { severity: 'critical', materiality: 'critical', effect: 'connect', owasp: ['ASI02', 'ASI03'] } };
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
export function validateConfig(config) { rejectUnknown(config, new Set(['version', 'project', 'include', 'exclude', 'policy', 'authorities']), 'configuration'); if (config.version !== 1 || (config.project !== undefined && typeof config.project !== 'string') || (config.include !== undefined && (!Array.isArray(config.include) || config.include.some((x) => typeof x !== 'string'))) || (config.exclude !== undefined && (!Array.isArray(config.exclude) || config.exclude.some((x) => typeof x !== 'string'))) || (config.authorities !== undefined && !Array.isArray(config.authorities)))
    throw Object.assign(new Error('invalid configuration schema'), { exitCode: EXIT.INVALID }); if (config.policy !== undefined) {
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
    throw Object.assign(new Error('unsafe policy cannot disable immutable release-assurance floors'), { exitCode: EXIT.INVALID }); }
export function scanProject(root, config, extraIgnored = []) {
    validateConfig(config);
    root = resolve(root);
    const explicitExcludes = (Array.isArray(config.exclude) ? config.exclude : []).map((x) => String(x).replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/$/, '')).filter(Boolean);
    const configuredIgnores = [...explicitExcludes, '.github/actions/avpax-release-gate', ...extraIgnored].filter(Boolean);
    const release = buildReleaseIndex(root, configuredIgnores);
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
    if (diff.summary.unknown)
        review('authority.unknown-change');
    if (diff.surfaceSummary?.unknown)
        review('surface.unknown-change');
    if (diff.summary.critical || diff.surfaceSummary?.critical)
        fail('authority.critical-expansion');
    else if (diff.summary.material || diff.surfaceSummary?.material)
        fail('authority.material-expansion');
    if (!reasons.length)
        reasons.push('gate.clean');
    return { schemaVersion: '1', verdict, reasonCodes: reasons.sort(), exitCode: EXIT[verdict], baselineReleaseDigest: baseline?.releaseDigest ?? null, checkedAt: 'deterministic', coverage: result.coverage.complete ? 'complete' : 'incomplete' };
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
function catalogDocuments() { const authority = { schemaVersion: '1', version: '1', authorities: Object.entries(catalog).map(([action, v]) => ({ action, ...v })) }; const detectors = { schemaVersion: '1', detectorVersion: 'literal-authority-v2', mode: 'static-only', dynamicBehavior: 'unknown-and-review' }; const standardsDoc = { schemaVersion: '1', standards }; const digests = { authority: HASH(bytes(authority)), detectors: HASH(bytes(detectors)), standards: HASH(bytes(standardsDoc)) }; return { authority, detectors, standards: { ...standardsDoc, catalogDigests: digests }, digests }; }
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
function validateAuthorityLocation(locationValue, code = EXIT.INTEGRITY) { rejectUnknown(locationValue, new Set(['line', 'jsonPointer']), 'authority provenance location', code); if ((locationValue.line !== undefined && (!Number.isInteger(locationValue.line) || locationValue.line < 1)) || (locationValue.jsonPointer !== undefined && typeof locationValue.jsonPointer !== 'string'))
    schemaError('invalid authority provenance location', code); }
function validateAuthority(a, code = EXIT.INTEGRITY) { rejectUnknown(a, new Set(['id', 'actor', 'action', 'resource', 'effect', 'scope', 'constraints', 'trustBoundary', 'severity', 'materiality', 'provenance', 'riskMappings']), 'authority', code); if (typeof a.id !== 'string' || typeof a.actor !== 'string' || typeof a.action !== 'string' || typeof a.resource !== 'string' || typeof a.effect !== 'string' || typeof a.scope !== 'string' || !Array.isArray(a.constraints) || a.constraints.some((x) => typeof x !== 'string') || typeof a.trustBoundary !== 'string' || !['low', 'medium', 'high', 'critical'].includes(a.severity) || !['none', 'material', 'critical'].includes(a.materiality) || !a.provenance || !a.riskMappings)
    schemaError('invalid authority artifact', code); rejectUnknown(a.provenance, new Set(['detector', 'source', 'location', 'evidenceSha256', 'confidence']), 'authority provenance', code); if (typeof a.provenance.detector !== 'string' || typeof a.provenance.source !== 'string' || typeof a.provenance.location !== 'object' || Array.isArray(a.provenance.location) || typeof a.provenance.evidenceSha256 !== 'string' || typeof a.provenance.confidence !== 'string')
    schemaError('invalid authority provenance', code); validateAuthorityLocation(a.provenance.location, code); rejectUnknown(a.riskMappings, new Set(['owasp', 'nist']), 'authority risk mappings', code); if (!Array.isArray(a.riskMappings.owasp) || !Array.isArray(a.riskMappings.nist) || a.riskMappings.owasp.some((x) => typeof x !== 'string') || a.riskMappings.nist.some((x) => typeof x !== 'string'))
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
    schemaError('invalid coverage artifact'); validateChecks(loadJson(join(dir, 'checks.json'))); const changes = loadJson(join(dir, 'changes.json')); validateChanges(changes); validateConfig(loadJson(join(dir, 'inputs/config.json'))); validatePolicy(loadJson(join(dir, 'inputs/policy.json'))); const evidence = loadJson(join(dir, 'evidence.json')); rejectUnknown(evidence, new Set(['schemaVersion', 'items']), 'evidence index'); if (evidence.schemaVersion !== '1' || !Array.isArray(evidence.items))
    schemaError('invalid evidence index'); evidence.items.forEach((x) => { rejectUnknown(x, new Set(['id', 'kind', 'source', 'sha256']), 'evidence item'); if (typeof x.id !== 'string' || typeof x.kind !== 'string' || typeof x.source !== 'string' || !/^[0-9a-f]{64}$/.test(x.sha256))
    schemaError('invalid evidence item'); }); const decision = loadJson(join(dir, 'decision.json')); validateDecision(decision); const bomValue = loadJson(join(dir, 'ai-bom.cdx.json')); validateBom(bomValue); const baselinePath = join(dir, 'inputs/baseline.json'); if (strictClaims && existsSync(baselinePath)) {
    const baseline = loadJson(baselinePath);
    validateBaseline(baseline);
    const expectedAuth = diffAuthorities(baseline.authorities, authority.authorities);
    const expectedSurface = diffSurfaces(baseline.surfaces ?? [], surface.surfaces);
    const supplied = { ...expectedAuth, surfaceChanges: expectedSurface.changes, surfaceSummary: expectedSurface.summary };
    if (canonicalJson(changes) !== canonicalJson(supplied))
        schemaError('semantic diff does not match bound artifacts');
} }
function validateDecision(d) { rejectUnknown(d, new Set(['schemaVersion', 'verdict', 'reasonCodes', 'exitCode', 'baselineReleaseDigest', 'checkedAt', 'coverage', 'releaseDigest', 'policyDigest', 'configDigest', 'baselineDigest', 'authorityDigest', 'surfaceDigest', 'changesDigest', 'checksDigest', 'bomDigest', 'catalogDigests', 'evidenceManifestDigest', 'requiredChecks', 'completedChecks', 'limitations']), 'decision'); const digests = ['releaseDigest', 'policyDigest', 'configDigest', 'authorityDigest', 'surfaceDigest', 'changesDigest', 'checksDigest', 'bomDigest', 'evidenceManifestDigest']; if (d.schemaVersion !== '1' || !['PASS', 'REVIEW', 'FAIL'].includes(d.verdict) || !Array.isArray(d.reasonCodes) || d.reasonCodes.some((x) => typeof x !== 'string') || ![0, 10, 20].includes(d.exitCode) || typeof d.releaseDigest !== 'string' || !/^[0-9a-f]{64}$/.test(d.releaseDigest) || digests.some(k => d[k] !== undefined && !/^[0-9a-f]{64}$/.test(d[k])) || d.baselineDigest !== null && d.baselineDigest !== undefined && !/^[0-9a-f]{64}$/.test(d.baselineDigest) || !['complete', 'incomplete'].includes(d.coverage) || !Array.isArray(d.requiredChecks) || d.requiredChecks.some((x) => typeof x !== 'string') || !Array.isArray(d.completedChecks) || d.completedChecks.some((x) => typeof x !== 'string') || !Array.isArray(d.limitations))
    schemaError('invalid decision schema'); }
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
export function validateBaseline(b, code = EXIT.INVALID) { rejectUnknown(b, new Set(['schemaVersion', 'releaseDigest', 'authorities', 'surfaces', 'authorityManifestDigest', 'surfaceManifestDigest', 'evidenceManifestDigest', 'policyVersion', 'authorityTaxonomyVersion', 'canonicalization', 'acceptedBy', 'acceptanceLabel', 'acceptedAt', 'supersedesBaselineDigest', 'configDigest', 'policyDigest', 'catalogDigests', 'detectorVersion', 'toolBuildDigest']), 'baseline', code); if (!b || b.schemaVersion !== '1' || typeof b.releaseDigest !== 'string' || !/^[0-9a-f]{64}$/.test(b.releaseDigest) || !Array.isArray(b.authorities) || !Array.isArray(b.surfaces) || typeof b.acceptedBy !== 'string' || !b.acceptedBy.trim() || typeof b.acceptanceLabel !== 'string' || !b.acceptanceLabel.trim() || (b.supersedesBaselineDigest !== undefined && b.supersedesBaselineDigest !== null && !/^[0-9a-f]{64}$/.test(b.supersedesBaselineDigest)) || b.authorityTaxonomyVersion !== AUTH_TAXONOMY || b.canonicalization !== CANONICALIZATION || b.policyVersion !== 1 || !/^[0-9a-f]{64}$/.test(b.authorityManifestDigest) || !/^[0-9a-f]{64}$/.test(b.surfaceManifestDigest) || !/^[0-9a-f]{64}$/.test(b.evidenceManifestDigest) || typeof b.configDigest !== 'string' || !/^[0-9a-f]{64}$/.test(b.configDigest) || typeof b.policyDigest !== 'string' || !/^[0-9a-f]{64}$/.test(b.policyDigest) || !b.catalogDigests || typeof b.catalogDigests.authority !== 'string' || typeof b.catalogDigests.detectors !== 'string' || typeof b.catalogDigests.standards !== 'string' || b.detectorVersion !== 'literal-authority-v2' || b.toolBuildDigest !== TOOL.buildDigest)
    schemaError('incompatible baseline schema', code); b.authorities.forEach((authority) => validateAuthority(authority, code)); b.surfaces.forEach(validateSurface); if (authorityDigest(b.authorities) !== b.authorityManifestDigest)
    schemaError('baseline authority manifest digest mismatch', EXIT.INTEGRITY); if (surfaceDigest(b.surfaces) !== b.surfaceManifestDigest)
    schemaError('baseline surface manifest digest mismatch', EXIT.INTEGRITY); }
function baselineConfigDigest(value) { if (value && typeof value === 'object' && !Array.isArray(value)) {
    const { authorities: _authorities, ...normalized } = value;
    return HASH(Buffer.from(`${canonicalJson(normalized)}\n`));
} return HASH(Buffer.from(`${canonicalJson(value)}\n`)); }
export function validateBaselineCompatibility(b, currentPolicy, currentConfig) { validateBaseline(b); const current = catalogDocuments().digests; if (canonicalJson(b.catalogDigests) !== canonicalJson(current) || b.detectorVersion !== 'literal-authority-v2' || b.toolBuildDigest !== TOOL.buildDigest)
    schemaError('baseline catalog or tool version is stale', EXIT.REVIEW); const digestJson = (value) => HASH(Buffer.from(`${canonicalJson(value)}\n`)); if (currentPolicy && b.policyDigest !== digestJson(currentPolicy))
    schemaError('baseline policy is stale', EXIT.REVIEW); if (currentConfig && b.configDigest !== baselineConfigDigest(currentConfig))
    schemaError('baseline config is stale', EXIT.REVIEW); }
function manifestDigest(manifest) { const normalized = { ...manifest, manifestDigest: '', files: manifest.files.map((x) => x.path === 'decision.json' ? { ...x, sha256: '', size: 0 } : x) }; return HASH(bytes(normalized)); }
function manifestFor(out, releaseDigest, placeholderDecision = false) { const files = []; let sawDecision = false; const collect = (dir) => { for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, ent.name);
    if (ent.isDirectory())
        collect(p);
    else if (ent.name !== 'evidence-manifest.json' && ent.name !== 'attestation.dsse.json') {
        const path = relative(out, p).split(sep).join('/');
        if (path === 'decision.json') {
            sawDecision = true;
            files.push(placeholderDecision ? { path, sha256: '', size: 0, mediaType: 'application/json', schemaId: 'avpax://schema/decision.v1', role: 'evidence' } : { path, sha256: HASH(readFileSync(p)), size: statSync(p).size, mediaType: 'application/json', schemaId: 'avpax://schema/decision.v1', role: 'evidence' });
        }
        else
            files.push({ path, sha256: HASH(readFileSync(p)), size: statSync(p).size, mediaType: 'application/json', schemaId: `avpax://schema/${ent.name.replace('.json', '')}.v1`, role: p.includes('/inputs/') ? 'input' : p.includes('/catalogs/') ? 'catalog' : 'evidence' });
    }
} }; collect(out); if (!sawDecision && placeholderDecision)
    files.push({ path: 'decision.json', sha256: '', size: 0, mediaType: 'application/json', schemaId: 'avpax://schema/decision.v1', role: 'evidence' }); files.sort((a, b) => Buffer.from(a.path).compare(Buffer.from(b.path))); const m = { schemaVersion: '1', algorithm: 'sha256', excludes: ['evidence-manifest.json', 'attestation.dsse.json'], releaseDigest, files, manifestDigest: '' }; m.manifestDigest = manifestDigest(m); return m; }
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
    const changes = diff ?? diffAuthorities([], result.authorities);
    put(join(out, 'release-index.json'), result.release);
    put(join(out, 'surface.json'), { schemaVersion: '1', surfaces: result.surfaces });
    put(join(out, 'authority.json'), authorityDoc(result.authorities));
    put(join(out, 'coverage.json'), result.coverage);
    put(join(out, 'changes.json'), changes);
    put(join(out, 'checks.json'), { schemaVersion: '1', checks: [{ id: 'static-discovery', status: result.coverage.complete ? 'PASS' : 'REVIEW' }, { id: 'authority-manifest-integrity', status: 'PASS' }, { id: 'release-index-integrity', status: 'PASS' }] });
    put(join(out, 'ai-bom.cdx.json'), bom(result));
    put(join(out, 'inputs/config.json'), redactEvidenceValue(config));
    put(join(out, 'inputs/policy.json'), policy);
    if (baseline)
        put(join(out, 'inputs/baseline.json'), baseline);
    put(join(out, 'catalogs/authority.json'), cats.authority);
    put(join(out, 'catalogs/detectors.json'), cats.detectors);
    put(join(out, 'catalogs/standards.json'), cats.standards);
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
    const finalDecision = { schemaVersion: '1', verdict: decision?.verdict ?? 'REVIEW', reasonCodes: decision?.reasonCodes ?? ['baseline.missing'], exitCode: decision?.exitCode ?? EXIT.REVIEW, baselineReleaseDigest: decision?.baselineReleaseDigest ?? baseline?.releaseDigest ?? null, checkedAt: 'deterministic', coverage: decision?.coverage ?? (result.coverage.complete ? 'complete' : 'incomplete'), releaseDigest: result.release.releaseDigest, policyDigest, configDigest, baselineDigest, authorityDigest: artifactDigest('authority.json'), surfaceDigest: artifactDigest('surface.json'), changesDigest: artifactDigest('changes.json'), checksDigest: artifactDigest('checks.json'), bomDigest: artifactDigest('ai-bom.cdx.json'), catalogDigests: cats.digests, evidenceManifestDigest: null, requiredChecks: ['static-discovery', 'authority-manifest-integrity', 'release-index-integrity'], completedChecks: result.coverage.complete ? ['static-discovery', 'authority-manifest-integrity', 'release-index-integrity'] : ['authority-manifest-integrity', 'release-index-integrity'], limitations: result.coverage.gaps };
    const firstManifest = manifestFor(out, result.release.releaseDigest, true);
    finalDecision.evidenceManifestDigest = firstManifest.manifestDigest;
    put(join(out, 'decision.json'), finalDecision);
    const finalManifest = manifestFor(out, result.release.releaseDigest);
    put(join(out, 'evidence-manifest.json'), finalManifest);
    return { output: out };
}
export function baselineFromEvidence(path) { const dir = statSync(path).isDirectory() ? path : dirname(path); verifyEvidenceManifest(dir); const authority = loadJson(join(dir, 'authority.json')); const surface = loadJson(join(dir, 'surface.json')); const release = loadJson(join(dir, 'release-index.json')); const manifest = loadJson(join(dir, 'evidence-manifest.json')); const policy = loadJson(join(dir, 'inputs/policy.json')); const config = loadJson(join(dir, 'inputs/config.json')); const cats = catalogDocuments(); validatePolicy(policy); validateConfig(config); authority.authorities.forEach(validateAuthority); surface.surfaces.forEach(validateSurface); if (canonicalJson(authorityDoc(authority.authorities)) !== canonicalJson(authority))
    schemaError('authority manifest does not match artifact', EXIT.INTEGRITY); if (canonicalJson(surfaceDoc(surface.surfaces)) !== canonicalJson(surface))
    schemaError('surface manifest does not match artifact', EXIT.INTEGRITY); return { schemaVersion: '1', releaseDigest: release.releaseDigest, authorities: authority.authorities, surfaces: surface.surfaces, authorityManifestDigest: authorityDigest(authority.authorities), surfaceManifestDigest: surfaceDigest(surface.surfaces), evidenceManifestDigest: manifest.manifestDigest, policyVersion: policy.version, authorityTaxonomyVersion: AUTH_TAXONOMY, canonicalization: CANONICALIZATION, acceptedBy: 'local-user', acceptanceLabel: 'accepted', configDigest: baselineConfigDigest(config), policyDigest: HASH(readFileSync(join(dir, 'inputs/policy.json'))), catalogDigests: cats.digests, detectorVersion: 'literal-authority-v2', toolBuildDigest: TOOL.buildDigest }; }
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
    const required = ['release-index.json', 'surface.json', 'authority.json', 'decision.json', 'coverage.json', 'checks.json', 'ai-bom.cdx.json', 'evidence.json', 'changes.json', 'inputs/config.json', 'inputs/policy.json', 'catalogs/authority.json', 'catalogs/detectors.json', 'catalogs/standards.json'];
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
export function generateKeyPair(out, passphrase, name = process.env.AVPAX_KEY_NAME ?? 'ed25519') { if (!passphrase)
    throw Object.assign(new Error('passphrase required via --passphrase or AVPAX_KEY_PASSPHRASE'), { exitCode: EXIT.INVALID }); if (!/^[A-Za-z0-9._-]+$/.test(name))
    throw Object.assign(new Error('unsafe key name'), { exitCode: EXIT.INVALID }); out = resolve(out); assertSafePath(out); if (existsSync(out) && lstatSync(out).isSymbolicLink())
    throw Object.assign(new Error('refusing symlink key directory'), { exitCode: EXIT.INVALID }); ensureDir(out); const paths = [`${name}-private.pem`, `${name}-public.pem`, `${name}-keyid.txt`]; if (paths.some(p => existsSync(join(out, p))))
    throw Object.assign(new Error('key files already exist; refusing overwrite'), { exitCode: EXIT.INVALID }); const kp = generateKeyPairSync('ed25519'); const priv = kp.privateKey.export({ type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase }); const pub = kp.publicKey.export({ type: 'spki', format: 'pem' }); const fingerprint = keyId(pub); safeWrite(join(out, paths[0]), priv, 0o600); safeWrite(join(out, paths[1]), pub, 0o644); safeWrite(join(out, paths[2]), `${fingerprint}\n`, 0o644); return fingerprint; }
export function signEvidence(dir, privatePath, passphrase) { if (!passphrase)
    throw Object.assign(new Error('passphrase required for signing'), { exitCode: EXIT.INVALID }); verifyEvidenceManifest(dir); assertSafePath(privatePath); const st = lstatSync(privatePath); if (st.isSymbolicLink() || !st.isFile() || (st.mode & 0o077))
    throw Object.assign(new Error('private key must be regular and mode 0600'), { exitCode: EXIT.INVALID }); const statement = createStatement(dir); const body = bytes(statement); const type = Buffer.from('application/vnd.in-toto+json'); const priv = createPrivateKey({ key: readFileSync(privatePath), format: 'pem', passphrase }); const pub = createPublicKey(priv).export({ type: 'spki', format: 'pem' }).toString(); safeWrite(join(dir, 'attestation.dsse.json'), `${canonicalJson({ payloadType: type.toString(), payload: body.toString('base64'), signatures: [{ keyid: keyId(pub), sig: sign(null, pae(type, body), priv).toString('base64') }] })}\n`); }
function createStatement(dir) { verifyEvidenceManifest(dir); const p = (name) => HASH(readFileSync(join(dir, name))); const decision = loadJson(join(dir, 'decision.json')); const baseline = existsSync(join(dir, 'inputs/baseline.json')) ? { sha256: p('inputs/baseline.json') } : null; const cats = { authority: p('catalogs/authority.json'), detectors: p('catalogs/detectors.json'), standards: p('catalogs/standards.json') }; return { _type: 'https://in-toto.io/Statement/v1', subject: [{ name: 'release-index.json', digest: { sha256: loadJson(join(dir, 'release-index.json')).releaseDigest } }], predicateType: 'https://avpax.dev/attestation/release-assurance/v1', predicate: { evidenceManifest: { sha256: loadJson(join(dir, 'evidence-manifest.json')).manifestDigest }, decision: { verdict: decision.verdict, sha256: p('decision.json') }, baseline, policy: { sha256: p('inputs/policy.json') }, config: { sha256: p('inputs/config.json') }, catalogs: { ...cats }, artifacts: { releaseIndex: p('release-index.json'), surface: p('surface.json'), authority: p('authority.json'), coverage: p('coverage.json'), changes: p('changes.json'), checks: p('checks.json'), bom: p('ai-bom.cdx.json'), evidence: p('evidence.json') }, coverage: { complete: decision.coverage === 'complete', limitations: decision.limitations }, checks: loadJson(join(dir, 'checks.json')).checks.map((c) => c.id), tool: TOOL, standards: loadJson(join(dir, 'catalogs/standards.json')).standards.map((s) => `${s.id}@${s.version}`) } }; }
function validatePredicate(predicate) { rejectUnknown(predicate, new Set(['evidenceManifest', 'decision', 'baseline', 'policy', 'config', 'catalogs', 'artifacts', 'coverage', 'checks', 'tool', 'standards']), 'attestation predicate'); for (const k of ['evidenceManifest', 'policy', 'config']) {
    rejectUnknown(predicate[k], new Set(['sha256']), `attestation ${k}`);
} rejectUnknown(predicate.decision, new Set(['verdict', 'sha256']), 'attestation decision'); rejectUnknown(predicate.catalogs, new Set(['authority', 'detectors', 'standards']), 'attestation catalogs'); rejectUnknown(predicate.artifacts, new Set(['releaseIndex', 'surface', 'authority', 'coverage', 'changes', 'checks', 'bom', 'evidence']), 'attestation artifacts'); rejectUnknown(predicate.coverage, new Set(['complete', 'limitations']), 'attestation coverage'); rejectUnknown(predicate.tool, new Set(['name', 'version', 'buildDigest']), 'attestation tool'); if (predicate.baseline !== null) {
    rejectUnknown(predicate.baseline, new Set(['sha256']), 'attestation baseline');
} if (!predicate.evidenceManifest || !/^[0-9a-f]{64}$/.test(predicate.evidenceManifest.sha256) || !predicate.decision || !['PASS', 'REVIEW', 'FAIL'].includes(predicate.decision.verdict) || !/^[0-9a-f]{64}$/.test(predicate.decision.sha256) || (predicate.baseline !== null && (!predicate.baseline || !/^[0-9a-f]{64}$/.test(predicate.baseline.sha256))) || !predicate.policy || !/^[0-9a-f]{64}$/.test(predicate.policy.sha256) || !predicate.config || !/^[0-9a-f]{64}$/.test(predicate.config.sha256) || !predicate.catalogs || !['authority', 'detectors', 'standards'].every(k => /^[0-9a-f]{64}$/.test(predicate.catalogs[k])) || !predicate.artifacts || !['releaseIndex', 'surface', 'authority', 'coverage', 'changes', 'checks', 'bom', 'evidence'].every(k => /^[0-9a-f]{64}$/.test(predicate.artifacts[k])) || !predicate.coverage || typeof predicate.coverage.complete !== 'boolean' || !Array.isArray(predicate.coverage.limitations) || !Array.isArray(predicate.checks) || predicate.checks.some((x) => typeof x !== 'string') || !predicate.tool || canonicalJson(predicate.tool) !== canonicalJson(TOOL) || !Array.isArray(predicate.standards))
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
        if (statement._type !== 'https://in-toto.io/Statement/v1' || !Array.isArray(statement.subject) || statement.subject.length !== 1 || statement.subject[0]?.name !== 'release-index.json' || statement.predicateType !== 'https://avpax.dev/attestation/release-assurance/v1')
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
        if (canonicalJson(loadJson(join(dir, 'catalogs/authority.json'))) !== canonicalJson(cats.authority) || canonicalJson(loadJson(join(dir, 'catalogs/detectors.json'))) !== canonicalJson(cats.detectors) || canonicalJson(loadJson(join(dir, 'catalogs/standards.json'))) !== canonicalJson(cats.standards))
            return { valid: false, reason: 'immutable catalog mismatch' };
        if (release.releaseDigest !== releaseDigest || p('release-index.json') !== statement.predicate.artifacts.releaseIndex || loadJson(join(dir, 'evidence-manifest.json')).manifestDigest !== statement.predicate.evidenceManifest.sha256 || p('decision.json') !== statement.predicate.decision.sha256 || decision.verdict !== statement.predicate.decision.verdict || (baseline ? p('inputs/baseline.json') : null) !== (statement.predicate.baseline?.sha256 ?? null) || p('inputs/policy.json') !== statement.predicate.policy.sha256 || p('inputs/config.json') !== statement.predicate.config.sha256 || p('catalogs/authority.json') !== statement.predicate.catalogs.authority || p('catalogs/detectors.json') !== statement.predicate.catalogs.detectors || p('catalogs/standards.json') !== statement.predicate.catalogs.standards || p('surface.json') !== statement.predicate.artifacts.surface || p('authority.json') !== statement.predicate.artifacts.authority || p('coverage.json') !== statement.predicate.artifacts.coverage || p('changes.json') !== statement.predicate.artifacts.changes || p('checks.json') !== statement.predicate.artifacts.checks || p('ai-bom.cdx.json') !== statement.predicate.artifacts.bom || p('evidence.json') !== statement.predicate.artifacts.evidence || canonicalJson(checks.checks.map((c) => c.id)) !== canonicalJson(statement.predicate.checks) || statement.predicate.coverage.complete !== (coverage.complete === true) || canonicalJson(statement.predicate.standards) !== canonicalJson(loadJson(join(dir, 'catalogs/standards.json')).standards.map((s) => `${s.id}@${s.version}`)))
            return { valid: false, reason: 'attestation predicate binding mismatch' };
        const currentSurfaces = loadJson(join(dir, 'surface.json')).surfaces;
        const result = { release, surfaces: currentSurfaces, authorities: authority.authorities, coverage, summary: {}, files: {} };
        const surfaceDiff = diffSurfaces(baseline?.surfaces ?? [], currentSurfaces);
        const recomputedDiff = { ...diffAuthorities(baseline?.authorities ?? [], authority.authorities), surfaceChanges: surfaceDiff.changes, surfaceSummary: surfaceDiff.summary };
        if (canonicalJson(recomputedDiff) !== canonicalJson(changes))
            return { valid: false, reason: 'semantic diff does not match evidence' };
        if (baseline)
            validateBaselineCompatibility(baseline, policy, config);
        const expected = policyDecision(result, recomputedDiff, baseline, policy, p('inputs/policy.json'));
        const expectedDecision = { schemaVersion: '1', verdict: expected.verdict, reasonCodes: expected.reasonCodes, exitCode: expected.exitCode, baselineReleaseDigest: expected.baselineReleaseDigest, checkedAt: 'deterministic', coverage: expected.coverage, releaseDigest: release.releaseDigest, policyDigest: p('inputs/policy.json'), configDigest: p('inputs/config.json'), baselineDigest: baseline ? p('inputs/baseline.json') : null, authorityDigest: p('authority.json'), surfaceDigest: p('surface.json'), changesDigest: p('changes.json'), checksDigest: p('checks.json'), bomDigest: p('ai-bom.cdx.json'), catalogDigests: cats.digests, evidenceManifestDigest: loadJson(join(dir, 'evidence-manifest.json')).manifestDigest, requiredChecks: ['static-discovery', 'authority-manifest-integrity', 'release-index-integrity'], completedChecks: coverage.complete ? ['static-discovery', 'authority-manifest-integrity', 'release-index-integrity'] : ['authority-manifest-integrity', 'release-index-integrity'], limitations: coverage.gaps };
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