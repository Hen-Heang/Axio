// Starts the workbench on the loopback interface with a fresh access secret.
//
// The secret lives only in this process tree's environment and in the link below.
// Opening the link exchanges it for a cookie; a restarted workbench has a new secret,
// so an old link or cookie stops working. Nothing here binds anything other than
// 127.0.0.1, and the secret is never written to a file.
//
//   node scripts/launch.mjs <dev|start> [--build-if-needed] [--no-open]
//
// --build-if-needed  rebuild core and the workbench only when a source is newer than
//                    the last build (start mode). Needs to run under `npm run`.
// --no-open          print the link instead of opening the browser on it. The same as
//                    setting AX_WORKBENCH_NO_OPEN=1.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [mode, ...flags] = process.argv.slice(2);
const known = new Set(['--build-if-needed', '--no-open']);
if ((mode !== 'dev' && mode !== 'start') || flags.some(flag => !known.has(flag))) {
  console.error('Usage: node scripts/launch.mjs <dev|start> [--build-if-needed] [--no-open]');
  process.exit(2);
}
const buildIfNeeded = flags.includes('--build-if-needed');
const openBrowser = !flags.includes('--no-open') && process.env.AX_WORKBENCH_NO_OPEN !== '1';

const port = Number(process.env.AX_WORKBENCH_PORT ?? 4317);
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  console.error('AX_WORKBENCH_PORT must be an integer between 1024 and 65535.');
  process.exit(2);
}

const appRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = join(appRoot, '..', '..');
const origin = `http://127.0.0.1:${port}`;

// ── Is something already listening? ────────────────────────────────────────

/** 'workbench', 'other' or 'free', judged from what /unlock answers without a secret. */
async function probe() {
  try {
    const response = await fetch(`${origin}/unlock`, { redirect: 'manual', signal: AbortSignal.timeout(1500) });
    const text = await response.text().catch(() => '');
    return response.status === 403 && /running (Axio|workbench)/.test(text) ? 'workbench' : 'other';
  } catch {
    return 'free';
  }
}

const before = await probe();
if (before === 'workbench') {
  console.log(`\nAxio is already running at ${origin}.`);
  console.log('Use the link it printed when it started; every run has its own secret.');
  console.log('To start a fresh one, stop that one first (Ctrl+C in its terminal).\n');
  process.exit(0);
}
if (before === 'other') {
  console.error(`Port ${port} is in use by something else. Set AX_WORKBENCH_PORT to another port.`);
  process.exit(1);
}

// ── Build only when something changed ───────────────────────────────────────

const SKIP = new Set(['node_modules', '.next', 'dist', 'test-results', 'e2e', 'tests', '.turbo']);

function newest(path) {
  if (!existsSync(path)) return 0;
  const info = statSync(path);
  if (!info.isDirectory()) return info.mtimeMs;
  let latest = 0;
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    latest = Math.max(latest, newest(join(path, entry.name)));
  }
  return latest;
}

function builtAt(path) {
  return existsSync(path) ? statSync(path).mtimeMs : 0;
}

function npmRun(workspace) {
  const npm = process.env.npm_execpath;
  if (!npm) {
    console.error('A rebuild is needed, but this was not started through npm. Run `npm run workbench` from the repository root.');
    process.exit(1);
  }
  console.log(`Building ${workspace}…`);
  const result = spawnSync(process.execPath, [npm, 'run', 'build', '--workspace', workspace], { cwd: repoRoot, stdio: 'inherit' });
  if (result.status !== 0) {
    console.error(`Building ${workspace} failed.`);
    process.exit(result.status ?? 1);
  }
}

if (mode === 'start' && buildIfNeeded) {
  const coreSources = Math.max(
    newest(join(repoRoot, 'harness', 'core')), newest(join(repoRoot, 'harness', 'config')), newest(join(repoRoot, 'harness', 'schemas')),
    newest(join(repoRoot, 'harness', 'skills')), newest(join(repoRoot, 'harness', 'agents')), newest(join(repoRoot, 'harness', 'index.ts')),
  );
  const coreBuilt = builtAt(join(repoRoot, 'harness', 'dist', 'index.js'));
  const coreRebuilt = coreSources > coreBuilt;
  if (coreRebuilt) npmRun('@ax-harness/core');

  const appSources = Math.max(
    ...['app', 'components', 'lib', 'proxy.ts', 'next.config.ts', 'package.json', 'postcss.config.mjs'].map(name => newest(join(appRoot, name))),
  );
  const appBuilt = builtAt(join(appRoot, '.next', 'BUILD_ID'));
  if (coreRebuilt || appSources > appBuilt) npmRun('@ax-harness/workbench');
  else if (!coreRebuilt) console.log('Build is up to date.');
}

// ── Start ───────────────────────────────────────────────────────────────────

const nextBin = createRequire(join(appRoot, 'package.json')).resolve('next/dist/bin/next');
const token = randomBytes(32).toString('hex');
const link = `${origin}/unlock?token=${token}`;

const child = spawn(process.execPath, [nextBin, mode, '--hostname', '127.0.0.1', '--port', String(port)], {
  cwd: appRoot,
  stdio: 'inherit',
  env: { ...process.env, AX_WORKBENCH_TOKEN: token, NEXT_TELEMETRY_DISABLED: '1' },
});

console.log(`\nAxio (${mode}) — open this link to unlock it for this run:\n\n  ${link}\n`);

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', code => process.exit(code ?? 0));

/** Opens the link with the platform's own URL handler, without a shell. */
function open(url) {
  const [file, args] = process.platform === 'win32'
    ? [join(process.env.SystemRoot ?? 'C:\\Windows', 'explorer.exe'), [url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  const opener = spawn(file, args, { stdio: 'ignore', detached: true, windowsHide: true });
  opener.on('error', () => console.log('Could not open a browser; open the link above yourself.'));
  opener.unref();
}

if (openBrowser) {
  // Wait until the server answers, then open the link once.
  for (let attempt = 0; attempt < 120; attempt += 1) {
    await new Promise(resolve => setTimeout(resolve, 500));
    if (child.exitCode !== null) break;
    if ((await probe()) === 'workbench') {
      open(link);
      break;
    }
  }
}
