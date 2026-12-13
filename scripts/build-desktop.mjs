// Constrói o bundle estático do front com base relativa (./) para o aplicativo Electron.
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const viteBin = resolve('node_modules/vite/bin/vite.js');
const result = spawnSync(process.execPath, [viteBin, 'build'], {
  stdio: 'inherit',
  env: { ...process.env, SONAR_DESKTOP_BUILD: '1' }
});
process.exit(result.status ?? 1);
