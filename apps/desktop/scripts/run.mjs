// npm run desktop:dev | desktop:build — runs the Tauri CLI with the mode set.
//   dev   the window starts `next dev` (hot reload) on a free port of its own
//   build the window starts the existing production build (`next start`)
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checks } from './check-prereqs.mjs';

const desktop = join(dirname(fileURLToPath(import.meta.url)), '..');
const command = process.argv[2];
if (command !== 'dev' && command !== 'build') {
  console.error('Usage: node scripts/run.mjs <dev|build>');
  process.exit(2);
}

const blocked = checks().filter((result) => result.required && !result.ok && !(command === 'dev' && result.name.startsWith('Axio production')));
if (blocked.length) {
  console.error('The desktop app cannot be built on this computer yet:');
  for (const { name, fix } of blocked) console.error(`  - ${name}: ${fix}`);
  console.error('\nRun `npm run desktop:check` for details. Nothing was installed.');
  process.exit(1);
}

const cli = join(desktop, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');
if (!existsSync(cli)) {
  console.error('The Tauri CLI is not installed: npm install --prefix apps/desktop');
  process.exit(1);
}
const env = { ...process.env, AXIO_DESKTOP_MODE: command === 'dev' ? 'dev' : 'start' };
const child = spawn(process.execPath, [cli, command], { cwd: desktop, env, stdio: 'inherit' });
child.on('exit', (code) => process.exit(code ?? 1));
