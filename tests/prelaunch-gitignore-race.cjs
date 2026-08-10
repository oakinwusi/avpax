const fs = require('node:fs');
const { syncBuiltinESMExports } = require('node:module');
const mode = process.env.AVPAX_GITIGNORE_RACE_MODE;
const marker = Buffer.from(process.env.AVPAX_GITIGNORE_RACE_MARKER_B64 || '', 'base64');
const original = { linkSync: fs.linkSync, renameSync: fs.renameSync, writeFileSync: fs.writeFileSync, chmodSync: fs.chmodSync };
let injected = false;
fs.renameSync = (source, target) => {
  if (!injected && mode === 'before-rename' && String(target).includes('.avpax-backup-') && String(source).endsWith('.gitignore')) {
    injected = true;
    const path = String(target).replace(/\.avpax-backup-[^/]+$/, '');
    original.writeFileSync(path, marker, { mode: 0o600 });
    original.chmodSync(path, 0o600);
  }
  return original.renameSync(source, target);
};
fs.linkSync = (source, target) => {
  if (!injected && mode === 'after-move' && String(target).endsWith('/.gitignore')) {
    injected = true;
    original.writeFileSync(target, marker, { flag: 'wx', mode: 0o600 });
    original.chmodSync(target, 0o600);
  }
  return original.linkSync(source, target);
};
syncBuiltinESMExports();
