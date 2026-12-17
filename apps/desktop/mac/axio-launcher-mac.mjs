// Axio desktop launcher for macOS (Chrome app window). Experimental, the macOS
// counterpart of apps/desktop/edge/axio-launcher.mjs; the Tauri shell remains the
// intended long-term desktop app.
//
//   node axio-launcher-mac.mjs            open Axio (start it if needed)
//   node axio-launcher-mac.mjs --stop     stop the Axio this launcher started
//   node axio-launcher-mac.mjs --status   print whether it is running (no secret)
//   --no-build                            never rebuild; use the existing production build
//
// One launcher per person and records folder stays running (no Dock icon) while
// Axio runs. It starts the unchanged `npm run axio` launcher with --no-open, reads the
// per-run secret from that child's output (never logged, never written), and opens
// Chrome (or Edge, or Chromium) in an app window with its own profile on a one-time
// handoff address that sets Axio's cookie. The secret is in no command line, URL,
// app bundle, history entry or log. A second click reaches the running launcher
// through a per-user Unix socket and opens the window again.
//
// Quitting the Axio window (Cmd+Q) stops Axio. Closing its last window does not, as
// on macOS generally; the next click opens it again. See docs/axio-desktop-mac.md.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, realpathSync, renameSync, statSync, unlinkSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { homedir, tmpdir, userInfo } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AXIO_REFUSAL, allDescendants, createHandoff, progressFrom, redact, tokenFrom } from '../edge/lib.mjs';
import { ENV_MARK, browserCandidates, dialogAnswer, pidsFrom, processRows, shellEnvFrom } from './lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..', '..');
const args = process.argv.slice(2);
const action = args.includes('--stop') ? 'stop' : args.includes('--status') ? 'status' : 'open';
const noBuild = args.includes('--no-build');

if (process.platform !== 'darwin') {
  console.error('This launcher is for macOS. On Windows use apps/desktop/edge/axio-launcher.mjs; elsewhere `npm run axio`.');
  process.exit(1);
}

/**
 * An app opened from Finder or the Dock gets launchd's bare environment, not the
 * person's shell. Their login shell supplies PATH (where node and npm live) and
 * Axio's own settings such as AX_WORKBENCH_PORT; nothing else is taken from it.
 */
function loginShellEnv() {
  if (process.env.AXIO_LAUNCHER_TEST === '1') return {};
  const shell = process.env.SHELL && isAbsolute(process.env.SHELL) ? process.env.SHELL : '/bin/zsh';
  const result = spawnSync(shell, ['-ilc', `printf '%s' '${ENV_MARK}'; /usr/bin/env -0; printf '%s' '${ENV_MARK}'`], {
    encoding: 'utf8', timeout: 15_000, stdio: ['ignore', 'pipe', 'ignore'],
  });
  return shellEnvFrom(result.stdout ?? '');
}

const env = { ...process.env, ...loginShellEnv() };
const port = Number(env.AX_WORKBENCH_PORT ?? 4317);
const origin = `http://127.0.0.1:${port}`;
const support = join(homedir(), 'Library', 'Application Support');
const dataHome = env.AX_WORKBENCH_HOME && isAbsolute(env.AX_WORKBENCH_HOME) ? resolve(env.AX_WORKBENCH_HOME) : 'default';
const stateDir = env.AXIO_LAUNCHER_STATE && isAbsolute(env.AXIO_LAUNCHER_STATE) ? env.AXIO_LAUNCHER_STATE : join(support, 'ax-workbench-desktop');
const profileDir = env.AXIO_BROWSER_PROFILE && isAbsolute(env.AXIO_BROWSER_PROFILE) ? env.AXIO_BROWSER_PROFILE : join(stateDir, 'browser-profile');
const logFile = join(stateDir, 'launcher.log');
// One launcher per person and records folder: this is also the records lock. The
// per-user temporary folder keeps the socket path short and private.
const socketPath = join(tmpdir(), `axio-launcher-${createHash('sha256').update(`${userInfo().username}|${dataHome}`).digest('hex').slice(0, 20)}.sock`);
const launchScript = env.AXIO_LAUNCHER_TEST === '1' && env.AXIO_LAUNCH_SCRIPT ? env.AXIO_LAUNCH_SCRIPT : join(repo, 'apps', 'workbench', 'scripts', 'launch.mjs');

mkdirSync(stateDir, { recursive: true });

function log(message) {
  try {
    if (existsSync(logFile) && statSync(logFile).size > 2 * 1024 * 1024) renameSync(logFile, `${logFile}.1`);
    appendFileSync(logFile, `${new Date().toISOString()} ${redact(message)}\n`);
  } catch {
    // Logging never stops Axio.
  }
}

// ── macOS helpers (no shell; text passed as an argument, never into a script) ──

/** A dialog in front of other windows. Returns 'Yes', 'No' or 'OK'. */
function ask(text, buttons = 'OK', icon = 'note') {
  if (env.AXIO_LAUNCHER_TEST === '1') {
    log(`asked (${buttons}): ${text.split('\n')[0]}`);
    return env.AXIO_LAUNCHER_ANSWER ?? 'OK';
  }
  const list = buttons === 'YesNo' ? '{"No", "Yes"}' : '{"OK"}';
  const fallback = buttons === 'YesNo' ? 'No' : 'OK';
  const result = spawnSync('/usr/bin/osascript', [
    '-e', 'on run argv',
    '-e', `display dialog (item 1 of argv) with title "Axio" buttons ${list} default button "${buttons === 'YesNo' ? 'Yes' : 'OK'}" with icon ${icon}`,
    '-e', 'end run',
    text,
  ], { encoding: 'utf8' });
  // Cancel or an error is the cautious answer.
  return dialogAnswer(result.stdout) ?? fallback;
}

function browserPath() {
  return browserCandidates(homedir()).find(path => existsSync(path)) ?? null;
}

/** npm's own script, so launch.mjs can rebuild when the build is out of date. */
function npmCli() {
  for (const folder of (env.PATH ?? '').split(':')) {
    const npm = join(folder, 'npm');
    if (folder && isAbsolute(folder) && existsSync(npm)) {
      try { return realpathSync(npm); } catch { /* next */ }
    }
  }
  return null;
}

/** Whether every listener on our port is our child or one of its descendants. */
function ownedByUs(rootPid) {
  const lsof = spawnSync('/usr/sbin/lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'], { encoding: 'utf8' }).stdout ?? '';
  const pids = pidsFrom(lsof);
  if (!pids.length) return false;
  const ps = spawnSync('/bin/ps', ['-A', '-o', 'pid=', '-o', 'ppid='], { encoding: 'utf8' }).stdout ?? '';
  return allDescendants(pids, rootPid, processRows(ps));
}

/** 'free', 'axio' (refuses without a secret, in Axio's words) or 'other'. */
async function probe() {
  try {
    const response = await fetch(`${origin}/unlock`, { redirect: 'manual', signal: AbortSignal.timeout(1500) });
    const text = await response.text().catch(() => '');
    return response.status === 403 && AXIO_REFUSAL.test(text) ? 'axio' : 'other';
  } catch {
    return 'free';
  }
}

// ── Asking a launcher that is already running ───────────────────────────────

function request(message) {
  return new Promise(resolvePromise => {
    const socket = connect({ path: socketPath, allowHalfOpen: true });
    let data = '';
    socket.setEncoding('utf8');
    socket.on('connect', () => socket.write(`${JSON.stringify(message)}\n`));
    socket.on('data', chunk => { data += chunk; });
    socket.on('end', () => socket.end());
    socket.on('close', () => { try { resolvePromise(JSON.parse(data)); } catch { resolvePromise(null); } });
    socket.on('error', () => resolvePromise(null));
    socket.setTimeout(15_000, () => { socket.destroy(); resolvePromise(null); });
  });
}

// ── The resident launcher ───────────────────────────────────────────────────

const state = { state: 'starting', message: 'Starting the local server…', percent: 4, building: false, detail: '' };
let secret = null;
let server = null; // the launch.mjs child, leader of its own process group
let browser = null; // the browser process for our profile, when we know it
let stopping = false;

const handoff = createHandoff({ status: () => state, secret: () => secret, target: origin });

function openWindow() {
  const binary = browserPath();
  if (!binary) {
    ask('Google Chrome was not found (nor Microsoft Edge or Chromium). Axio needs one of them for its window.\n\nYou can still use Axio in any browser with `npm run axio`.', 'OK', 'stop');
    return false;
  }
  const argv = [
    `--app=${handoff.issue()}`,
    `--user-data-dir=${profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1440,900',
  ];
  const child = spawn(binary, argv, { stdio: 'ignore' });
  log(`browser started (pid ${child.pid})`);
  const startedAt = Date.now();
  child.on('exit', () => {
    // A quick exit means the browser for this profile was already running and took
    // the window; the long-lived one is the browser we watch.
    if (Date.now() - startedAt < 5_000 && browser && browser !== child) return;
    if (browser === child) onBrowserQuit();
  });
  setTimeout(() => { if (child.exitCode === null) browser = child; }, 5_000);
  if (!browser) browser = child;
  return true;
}

async function runningWork() {
  let terminals = 0;
  let turns = 0;
  if (!secret) return { terminals, turns };
  for (const mode of ['work', 'personal']) {
    const headers = { cookie: `ax_workbench=${secret}; axio_mode=${mode}`, origin, accept: 'application/json' };
    try {
      const listed = await (await fetch(`${origin}/api/terminals`, { headers, signal: AbortSignal.timeout(4000) })).json();
      terminals += (listed.terminals ?? []).filter(item => item.status === 'running').length;
    } catch { /* not counted */ }
    try {
      const listed = await (await fetch(`${origin}/api/sessions`, { headers, signal: AbortSignal.timeout(4000) })).json();
      turns += (listed.sessions ?? []).filter(item => item.status === 'running' && item.provider !== 'manual').length;
    } catch { /* not counted */ }
  }
  return { terminals, turns };
}

function describe({ terminals, turns }) {
  const parts = [];
  if (terminals) parts.push(`${terminals} terminal${terminals === 1 ? '' : 's'}`);
  if (turns) parts.push(`${turns} assistant turn${turns === 1 ? '' : 's'}`);
  return parts.join(' and ');
}

/** Signals our server's process group (launch.mjs, Next and what they started). Ours only. */
function signalServer(signal) {
  try { process.kill(-server.pid, signal); } catch { /* already gone */ }
}

async function stopServer(reason) {
  if (stopping) return;
  stopping = true;
  log(`stopping: ${reason}`);
  if (server && server.exitCode === null) {
    // SIGTERM lets the server end its terminals; a stuck one is killed after 10 s.
    signalServer('SIGTERM');
    const killer = setTimeout(() => signalServer('SIGKILL'), 10_000);
    await new Promise(done => (server.exitCode !== null ? done() : server.once('exit', done)));
    clearTimeout(killer);
  }
  secret = null;
  await handoff.close();
  try { unlinkSync(socketPath); } catch { /* already gone */ }
  log('stopped');
  process.exit(0);
}

async function onBrowserQuit() {
  if (stopping) return;
  browser = null;
  const work = await runningWork();
  if (!work.terminals && !work.turns) return stopServer('the Axio window was quit');
  const answer = ask(
    `The Axio window is closed, but ${describe(work)} still running.\n\nYes: stop them and quit Axio.\nNo: keep Axio running in the background. Open Axio again from its app, or use Stop Axio later.`,
    'YesNo',
    'caution',
  );
  if (answer === 'Yes') return stopServer('quit, stop confirmed');
  log('window quit; kept running for active work');
}

async function onSocket(socket) {
  let data = '';
  let handled = false;
  socket.setTimeout(10_000, () => socket.destroy());
  socket.setEncoding('utf8');
  socket.on('data', async chunk => {
    data += chunk;
    if (handled || !data.includes('\n') || data.length > 4096) return;
    handled = true;
    let message = {};
    try { message = JSON.parse(data.slice(0, data.indexOf('\n'))); } catch { /* ignored */ }
    const reply = body => socket.end(JSON.stringify(body));
    if (message.action === 'status') return reply({ running: true, state: state.state, port, browser: browser?.pid ?? null });
    // The browser brings its existing window forward or opens one if all were closed.
    if (message.action === 'open') return reply({ ok: openWindow() });
    if (message.action === 'stop') {
      const work = await runningWork();
      if (work.terminals || work.turns) {
        const answer = ask(`${describe(work)} still running in Axio.\n\nStop them and quit Axio?`, 'YesNo', 'caution');
        if (answer !== 'Yes') return reply({ stopped: false });
      }
      reply({ stopped: true });
      if (browser && browser.exitCode === null) browser.kill('SIGTERM');
      return stopServer('Stop Axio');
    }
    reply({ error: 'unknown' });
  });
  socket.on('error', () => {});
}

/** Listens on the socket; a socket file left by a launcher that crashed is replaced. */
async function listenSocket() {
  const socketServer = createServer({ allowHalfOpen: true }, onSocket);
  const attempt = () => new Promise(done => {
    socketServer.once('error', error => done(error.code ?? 'error'));
    socketServer.listen(socketPath, () => done('ok'));
  });
  let result = await attempt();
  if (result === 'EADDRINUSE' && (await request({ action: 'status' })) === null) {
    try { unlinkSync(socketPath); } catch { /* raced */ }
    result = await attempt();
  }
  return result === 'ok';
}

async function becomeResident() {
  if (!(await listenSocket())) return false;
  log(`launcher started (pid ${process.pid}, port ${port})`);

  const before = await probe();
  if (before !== 'free') {
    log(`port ${port} busy: ${before}`);
    ask(before === 'axio'
      ? `Axio is already running on port ${port}, started from a terminal (npm run axio).\n\nUse the link from that terminal, or stop it there (Ctrl+C) and open Axio again from this app. Two Axio servers must not share the same records.`
      : `Port ${port} is in use by another program. Axio did not start, and nothing was stopped.\n\nClose that program, or set AX_WORKBENCH_PORT to another port.`,
    'OK', before === 'axio' ? 'note' : 'stop');
    try { unlinkSync(socketPath); } catch { /* already gone */ }
    process.exit(1);
  }

  await handoff.listen();
  // The window opens at once on the loading page; it continues to Axio when ready.
  if (!openWindow()) {
    try { unlinkSync(socketPath); } catch { /* already gone */ }
    process.exit(1);
  }

  const npm = npmCli();
  server = spawn(process.execPath, [launchScript, 'start', ...(noBuild ? [] : ['--build-if-needed']), '--no-open'], {
    cwd: repo,
    env: { ...env, ...(npm ? { npm_execpath: npm } : {}) },
    stdio: ['ignore', 'pipe', 'pipe'],
    // Its own process group, so stopping reaches Next and everything it started.
    detached: true,
  });
  log(`server launcher started (pid ${server.pid})`);
  let tail = [];
  const take = stream => {
    let buffered = '';
    stream.setEncoding('utf8');
    stream.on('data', chunk => {
      buffered += chunk;
      const lines = buffered.split(/\r?\n/);
      buffered = lines.pop() ?? '';
      for (const line of lines) {
        const found = tokenFrom(line);
        if (found) { secret = found; continue; } // never logged
        const step = progressFrom(line);
        if (step && state.state === 'starting') {
          state.message = step.message;
          state.percent = Math.max(state.percent ?? 0, step.percent);
          if ('building' in step) state.building = step.building;
        }
        if (line.trim()) {
          log(`server: ${line}`);
          tail = [...tail, redact(line)].slice(-6);
        }
      }
    });
  };
  take(server.stdout);
  take(server.stderr);
  server.on('exit', code => {
    if (stopping) return;
    log(`server exited (${code})`);
    state.state = 'failed';
    state.detail = `${tail.join('\n')}\n\nLog: ${logFile}`;
    if (secret) {
      ask(`Axio's server stopped unexpectedly. Your records are kept; open terminals and running turns ended.\n\nLog: ${logFile}`, 'OK', 'stop');
    }
    secret = null;
    setTimeout(async () => {
      await handoff.close();
      try { unlinkSync(socketPath); } catch { /* already gone */ }
      process.exit(1);
    }, 15_000);
  });
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => stopServer(`launcher got ${signal}`));

  // Ready when our own child answers on our port in Axio's words.
  const deadline = Date.now() + 15 * 60_000;
  while (Date.now() < deadline && server.exitCode === null) {
    if (secret && (await probe()) === 'axio' && ownedByUs(server.pid)) {
      state.state = 'ready';
      state.message = 'Ready';
      log('ready');
      return true;
    }
    await new Promise(done => setTimeout(done, 400));
  }
  if (server.exitCode === null) {
    state.state = 'failed';
    state.detail = `Axio did not start within 15 minutes.\n\n${tail.join('\n')}\n\nLog: ${logFile}`;
    log('startup timed out');
    await stopServer('startup timed out');
  }
  return true;
}

// ── Entry ───────────────────────────────────────────────────────────────────

for (let attempt = 0; attempt < 3; attempt += 1) {
  const reply = await request({ action });
  if (reply) {
    if (action === 'status') console.log(JSON.stringify(reply));
    process.exit(0);
  }
  if (action !== 'open') {
    if (action === 'status') console.log(JSON.stringify({ running: false }));
    else log('stop requested, but no launcher is running');
    process.exit(0);
  }
  if (await becomeResident()) break;
  // Another click won the race to become the launcher: ask it instead.
  await new Promise(done => setTimeout(done, 400));
}
