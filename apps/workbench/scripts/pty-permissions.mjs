// Restores the execute permission on node-pty's spawn-helper.
//
// node-pty starts a terminal's shell on macOS and Linux through a small program,
// spawn-helper, that ships inside its prebuilds. npm can install it without the
// execute bit, and then every terminal fails with "posix_spawnp failed". The root
// package's postinstall runs this file, so an install puts the permission back.
//
// It only adds execute permission (the same bits as read) to files named
// spawn-helper inside node-pty's own directory, does nothing on Windows, and never
// fails an install: if anything goes wrong it prints a warning and exits 0.
import { chmodSync, existsSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Makes every spawn-helper under `ptyRoot` executable and returns the paths it
 * changed. Looks in prebuilds/<platform>/ and build/Release/, the two places
 * node-pty loads its native files from.
 */
export function ensureSpawnHelperExecutable(ptyRoot, platform = process.platform) {
  if (platform === 'win32') return [];
  const candidates = [join(ptyRoot, 'build', 'Release', 'spawn-helper')];
  const prebuilds = join(ptyRoot, 'prebuilds');
  if (existsSync(prebuilds)) {
    for (const entry of readdirSync(prebuilds, { withFileTypes: true })) {
      if (entry.isDirectory()) candidates.push(join(prebuilds, entry.name, 'spawn-helper'));
    }
  }
  const changed = [];
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    const stat = statSync(file);
    if (!stat.isFile()) continue;
    const mode = stat.mode & 0o777;
    const wanted = mode | ((mode & 0o444) >> 2);
    if (wanted !== mode) {
      chmodSync(file, wanted);
      changed.push(file);
    }
  }
  return changed;
}

/** node-pty's directory as the workbench resolves it, or undefined when it is not installed. */
export function findPtyRoot() {
  const require = createRequire(new URL('../package.json', import.meta.url));
  try {
    return dirname(require.resolve('node-pty/package.json'));
  } catch {
    return undefined;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    const root = findPtyRoot();
    const changed = root ? ensureSpawnHelperExecutable(root) : [];
    if (changed.length > 0) console.log(`Made node-pty's spawn-helper executable (${changed.length} file(s)).`);
  } catch (error) {
    console.warn(`Could not check node-pty's spawn-helper permission: ${error.message}`);
  }
}
