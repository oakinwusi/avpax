import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

// Only generated build output is removed. Never clean a caller's project.
const dist = resolve('dist');
if (existsSync(dist)) rmSync(dist, { recursive: true, force: true });
