// Creates (or with --remove deletes) the Axio apps for the macOS launcher:
//   ~/Applications/Axio.app        open Axio (start it if needed)
//   ~/Applications/Stop Axio.app   stop the Axio the launcher started
//
// An app holds only paths: this Node and the launcher script, plus an icon. No secret,
// port or address. Run it again after moving the repository or changing Node.
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appScript, infoPlist } from './lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const launcher = join(here, 'axio-launcher-mac.mjs');
const iconSource = join(here, '..', 'src-tauri', 'app-icon.png');
const folder = process.env.AXIO_APPS_DIR ?? join(homedir(), 'Applications');
const remove = process.argv.includes('--remove');
const MARK = 'Created by apps/desktop/mac/install-app.mjs';

if (process.platform !== 'darwin') {
  console.error('The Axio app is created on macOS only.');
  process.exit(1);
}

/**
 * This Node by a path that survives upgrades: a PATH entry that resolves to it (such
 * as Homebrew's /opt/homebrew/bin/node) rather than its versioned folder.
 */
function stableNode() {
  const real = realpathSync(process.execPath);
  for (const folder of (process.env.PATH ?? '').split(':')) {
    if (!folder.startsWith('/')) continue;
    const candidate = join(folder, 'node');
    try {
      if (realpathSync(candidate) === real) return candidate;
    } catch { /* not here */ }
  }
  return process.execPath;
}

/** An .icns from the 1024 px PNG, through an iconset (sips cannot write icns directly everywhere). */
function makeIcon(target) {
  if (!existsSync(iconSource)) return false;
  const work = mkdtempSync(join(tmpdir(), 'axio-icon-'));
  const set = join(work, 'axio.iconset');
  mkdirSync(set);
  try {
    for (const size of [16, 32, 128, 256, 512]) {
      for (const [scale, suffix] of [[1, ''], [2, '@2x']]) {
        const px = String(size * scale);
        const made = spawnSync('/usr/bin/sips', ['-z', px, px, iconSource, '--out', join(set, `icon_${size}x${size}${suffix}.png`)], { stdio: 'ignore' });
        if (made.status !== 0) return false;
      }
    }
    return spawnSync('/usr/bin/iconutil', ['-c', 'icns', set, '-o', target], { stdio: 'ignore' }).status === 0;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

const node = stableNode();
const apps = [
  { name: 'Axio', id: 'local.axio.launcher', args: [] },
  { name: 'Stop Axio', id: 'local.axio.launcher.stop', args: ['--stop'] },
];

/** Never replace or delete an app this script did not make. */
function ours(bundle) {
  const script = join(bundle, 'Contents', 'MacOS', 'axio');
  return existsSync(script) && readFileSync(script, 'utf8').includes(MARK);
}

for (const app of apps) {
  const bundle = join(folder, `${app.name}.app`);
  if (existsSync(bundle) && !ours(bundle)) {
    console.error(`${bundle} exists and was not made by this script; it was left alone.`);
    process.exitCode = 1;
    continue;
  }
  rmSync(bundle, { recursive: true, force: true });
  if (remove) {
    console.log(`Removed ${bundle}`);
    continue;
  }
  const contents = join(bundle, 'Contents');
  mkdirSync(join(contents, 'MacOS'), { recursive: true });
  mkdirSync(join(contents, 'Resources'), { recursive: true });
  const icon = makeIcon(join(contents, 'Resources', 'axio.icns')) ? 'axio.icns' : null;
  writeFileSync(join(contents, 'Info.plist'), infoPlist({ name: app.name, id: app.id, icon }));
  const script = join(contents, 'MacOS', 'axio');
  writeFileSync(script, appScript({ node, launcher, args: app.args }));
  chmodSync(script, 0o755);
  console.log(`Created ${bundle}${icon ? '' : ' (no icon)'}`);
}
if (!remove) console.log('\nOpen Axio from Launchpad, Spotlight or ~/Applications. Quit its window (Cmd+Q) to stop it.');
