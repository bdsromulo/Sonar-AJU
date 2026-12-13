// Constrói o bundle desktop e abre o aplicativo Electron localmente.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const electronBin = require('electron');

const build = spawnSync(process.execPath, ['scripts/build-desktop.mjs'], { stdio: 'inherit' });
if (build.status !== 0) process.exit(build.status ?? 1);

const args = ['.', ...process.argv.slice(2)];
const app = spawnSync(electronBin, args, { stdio: 'inherit' });
process.exit(app.status ?? 0);
