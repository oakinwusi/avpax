import { spawnSync } from 'node:child_process';
export function spawnFileSync(file, args, options = {}) { const r = spawnSync(file, args, { ...options, encoding: options.encoding ?? 'utf8' }); if (r.status !== 0) throw new Error(String(r.stderr || r.stdout || `${file} failed`)); return r.stdout; }
