import { spawnSync } from 'node:child_process';
const r = spawnSync('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', '/private/tmp'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
if (r.status !== 0) throw new Error(r.stderr || 'npm pack failed'); const data = JSON.parse(r.stdout); const file = data[0]?.filename; if (!file) throw new Error('npm pack did not produce a tarball'); console.log(`/private/tmp/${file}`);
