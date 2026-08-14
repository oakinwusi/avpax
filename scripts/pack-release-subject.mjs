import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const packDir = mkdtempSync(join(tmpdir(), 'avpax-release-pack-'));
const r = spawnSync('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', packDir], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, npm_config_cache: join(packDir, 'npm-cache') } });
if (r.status !== 0) throw new Error(r.stderr || 'npm pack failed'); const data = JSON.parse(r.stdout); const file = data[0]?.filename; if (!file) throw new Error('npm pack did not produce a tarball'); console.log(join(packDir, file));
