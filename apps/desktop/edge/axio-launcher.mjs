// Axio desktop launcher (Edge app window). Windows. Experimental, temporary: the
// Tauri shell in apps/desktop/src-tauri is the intended long-term desktop app.
//
//   node axio-launcher.mjs            open Axio (start it if needed)
//   node axio-launcher.mjs --stop     stop the Axio this launcher started
//   node axio-launcher.mjs --status   print whether it is running (no secret)
//   --no-build                        never rebuild; use the existing production build
//
// One launcher per records folder stays running (hidden) while Axio runs. It starts
// the unchanged `npm run axio` launcher with --no-open, reads the per-run secret from
// that child's output (never logged, never written), and opens Edge in an app window
// on a one-time handoff address that sets Axio's cookie. The secret is in no command
// line, URL, shortcut, history entry or log. A second click reaches the running
// launcher through a per-user named pipe and focuses the window instead of starting
// anything. See docs/axio-desktop-edge.md.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { homedir, userInfo } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AXIO_REFUSAL, allDescendants, createHandoff, progressFrom, expandEnv, listenersFrom, mergePath, redact, regValue, tokenFrom } from './lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..', '..');
const env = process.env;
const args = process.argv.slice(2);
const action = args.includes('--stop') ? 'stop' : args.includes('--status') ? 'status' : 'open';
const noBuild = args.includes('--no-build');

const port = Number(env.AX_WORKBENCH_PORT ?? 4317);
const origin = `http://127.0.0.1:${port}`;
const local = env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local');
const dataHome = resolve(env.AX_WORKBENCH_HOME && isAbsolute(env.AX_WORKBENCH_HOME) ? env.AX_WORKBENCH_HOME : join(local, 'ax-workbench'));
const stateDir = env.AXIO_LAUNCHER_STATE && isAbsolute(env.AXIO_LAUNCHER_STATE) ? env.AXIO_LAUNCHER_STATE : join(local, 'ax-workbench-desktop');
const profileDir = env.AXIO_EDGE_PROFILE && isAbsolute(env.AXIO_EDGE_PROFILE) ? env.AXIO_EDGE_PROFILE : join(stateDir, 'edge-profile');
const logFile = join(stateDir, 'launcher.log');
// One launcher per person and records folder: this is also the records lock.
const pipe = `\\\\.\\pipe\\axio-launcher-${createHash('sha256').update(`${userInfo().username}|${dataHome.toLowerCase()}`).digest('hex').slice(0, 20)}`;
// Tests only: a stand-in for launch.mjs, and Edge's DevTools port for inspection.
const launchScript = env.AXIO_LAUNCHER_TEST === '1' && env.AXIO_LAUNCH_SCRIPT ? env.AXIO_LAUNCH_SCRIPT : join(repo, 'apps', 'workbench', 'scripts', 'launch.mjs');
const devtools = env.AXIO_LAUNCHER_TEST === '1' && env.AXIO_EDGE_DEVTOOLS === '1';

mkdirSync(stateDir, { recursive: true });

function log(message) {
  try {
    if (existsSync(logFile) && statSync(logFile).size > 2 * 1024 * 1024) renameSync(logFile, `${logFile}.1`);
    appendFileSync(logFile, `${new Date().toISOString()} ${redact(message)}\n`);
  } catch {
    // Logging never stops Axio.
  }
}

// ── Windows helpers (no visible window, no shell, values passed by environment) ──

function powershell(script, extra = {}, { wait = true } = {}) {
  const file = join(env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const argv = ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script];
  if (!wait) {
    const child = spawn(file, argv, { env: { ...env, ...extra }, stdio: 'ignore', windowsHide: true, detached: true });
    child.unref();
    return '';
  }
  const result = spawnSync(file, argv, { env: { ...env, ...extra }, encoding: 'utf8', windowsHide: true, timeout: 10 * 60_000 });
  return `${result.stdout ?? ''}`.trim();
}

/** A message box in front of other windows. Returns 'Yes', 'No' or 'OK'. */
function ask(text, buttons = 'OK', icon = 'Information') {
  // Tests only: the answer is read from a file, so a run can answer No, then Yes.
  if (env.AXIO_LAUNCHER_TEST === '1' && env.AXIO_LAUNCHER_ANSWER_FILE) {
    const answer = existsSync(env.AXIO_LAUNCHER_ANSWER_FILE) ? readFileSync(env.AXIO_LAUNCHER_ANSWER_FILE, 'utf8').trim() : 'OK';
    log(`asked (${buttons}): ${text.split('\n')[0]} → ${answer}`);
    return answer;
  }
  return powershell(
    "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.MessageBox]::Show($env:AXIO_TEXT, 'Axio', $env:AXIO_BUTTONS, $env:AXIO_ICON, 'Button1', 'DefaultDesktopOnly').ToString()",
    { AXIO_TEXT: text, AXIO_BUTTONS: buttons, AXIO_ICON: icon },
  ) || 'OK';
}

function regQuery(key, name) {
  const result = spawnSync('reg', ['query', key, name ? '/v' : '/ve', ...(name ? [name] : [])], { encoding: 'utf8', windowsHide: true });
  return result.status === 0 ? regValue(result.stdout, name ?? '\\(Default\\)') : null;
}

/** PATH re-read from the registry, so a shortcut launch finds tools installed since sign-in. */
function freshPath() {
  const machine = regQuery('HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment', 'Path');
  const user = regQuery('HKCU\\Environment', 'Path');
  return mergePath(machine && expandEnv(machine), user && expandEnv(user), env.PATH ?? env.Path ?? '');
}

function edgePath() {
  const registered = regQuery('HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\msedge.exe')
    ?? regQuery('HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\msedge.exe');
  const candidates = [
    registered,
    join(env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    join(env.ProgramFiles ?? 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  ];
  return candidates.find(path => path && existsSync(path)) ?? null;
}

/** Whether the listener on our port is our child or one of its descendants. */
function ownedByUs(rootPid) {
  const netstat = spawnSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8', windowsHide: true }).stdout ?? '';
  const pids = listenersFrom(netstat, port);
  if (!pids.length) return false;
  const csv = powershell('Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId | ForEach-Object { "$($_.ProcessId),$($_.ParentProcessId)" }');
  const rows = csv.split(/\r?\n/).map(line => line.split(',').map(Number)).map(([pid, parent]) => ({ pid, parent }));
  return allDescendants(pids, rootPid, rows);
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
    // One JSON line each way; the launcher answers, then closes.
    const socket = connect({ path: pipe, allowHalfOpen: true });
    let data = '';
    socket.setEncoding('utf8');
    socket.on('connect', () => socket.write(`${JSON.stringify(message)}\n`));
    socket.on('data', chunk => { data += chunk; });
    socket.on('end', () => socket.end());
    socket.on('close', () => { try { resolvePromise(JSON.parse(data)); } catch { resolvePromise(null); } });
    socket.on('error', error => {
      if (env.AXIO_LAUNCHER_TEST === '1') console.error(`pipe: ${error.code ?? error.message}`);
      resolvePromise(null);
    });
    socket.setTimeout(15_000, () => { socket.destroy(); resolvePromise(null); });
  });
}

/** Brings the Axio window forward. Run by the process the click started, which may. */
function focus(pid) {
  return powershell('(New-Object -ComObject WScript.Shell).AppActivate([int]$env:AXIO_PID)', { AXIO_PID: String(pid) }) === 'True';
}

// ── The resident launcher ───────────────────────────────────────────────────

const state = { state: 'starting', message: 'Starting the local server…', percent: 4, building: false, detail: '' };
let secret = null;
let server = null; // the launch.mjs child
let browser = null; // the Edge process for our profile, when we know it
let stopping = false;

const handoff = createHandoff({ status: () => state, secret: () => secret, target: origin });

function openWindow() {
  const edge = edgePath();
  if (!edge) {
    ask('Microsoft Edge was not found. Axio needs Edge (WebView) for its window.\n\nYou can still use Axio in any browser with `npm run axio`.', 'OK', 'Error');
    return false;
  }
  const argv = [
    `--app=${handoff.issue()}`,
    `--user-data-dir=${profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1440,900',
    ...(devtools ? ['--remote-debugging-port=0'] : []),
  ];
  const child = spawn(edge, argv, { stdio: 'ignore', windowsHide: false });
  log(`edge started (pid ${child.pid})`);
  const startedAt = Date.now();
  child.on('exit', () => {
    // A quick exit means an Edge for this profile was already running and took the
    // window; the long-lived one is the browser we watch.
    if (Date.now() - startedAt < 5_000 && browser && browser !== child) return;
    if (browser === child) onWindowsClosed();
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

/** Ends our server and everything it started (terminals, assistant runs). Ours only. */
async function stopServer(reason) {
  if (stopping) return;
  stopping = true;
  log(`stopping: ${reason}`);
  if (server && server.exitCode === null) {
    spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { windowsHide: true });
    await new Promise(done => (server.exitCode !== null ? done() : server.once('exit', done)));
  }
  secret = null;
  await handoff.close();
  log('stopped');
  process.exit(0);
}

async function onWindowsClosed() {
  if (stopping) return;
  browser = null;
  const work = await runningWork();
  if (!work.terminals && !work.turns) return stopServer('the Axio window was closed');
  const answer = ask(
    `The Axio window is closed, but ${describe(work)} still running.\n\nYes: stop them and quit Axio.\nNo: keep Axio running in the background. Open Axio again from its shortcut, or use "Stop Axio" later.`,
    'YesNo',
    'Warning',
  );
  if (answer === 'Yes') return stopServer('closed, stop confirmed');
  log('window closed; kept running for active work');
}

async function onPipe(socket) {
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
    const reply = (body) => socket.end(JSON.stringify(body));
    if (message.action === 'status') return reply({ running: true, state: state.state, port, browser: browser?.pid ?? null });
    if (message.action === 'open') return reply({ ok: true, browser: browser && browser.exitCode === null ? browser.pid : null });
    if (message.action === 'new-window') return reply({ ok: openWindow() });
    if (message.action === 'stop') {
      const work = await runningWork();
      if (work.terminals || work.turns) {
        const answer = ask(`${describe(work)} still running in Axio.\n\nStop them and quit Axio?`, 'YesNo', 'Warning');
        if (answer !== 'Yes') return reply({ stopped: false });
      }
      reply({ stopped: true });
      if (browser && browser.exitCode === null) spawnSync('taskkill', ['/PID', String(browser.pid)], { windowsHide: true });
      return stopServer('Stop Axio');
    }
    reply({ error: 'unknown' });
  });
  socket.on('error', () => {});
}

async function becomeResident() {
  const pipeServer = createServer({ allowHalfOpen: true }, onPipe);
  const listening = await new Promise(done => {
    pipeServer.once('error', () => done(false));
    pipeServer.listen(pipe, () => done(true));
  });
  if (!listening) return false;
  log(`launcher started (pid ${process.pid}, port ${port})`);

  const before = await probe();
  if (before !== 'free') {
    log(`port ${port} busy: ${before}`);
    ask(before === 'axio'
      ? `Axio is already running on port ${port}, started from a terminal (npm run axio).\n\nUse the window or link from that terminal, or stop it there (Ctrl+C) and open Axio again from this shortcut. Two Axio servers must not share the same records.`
      : `Port ${port} is in use by another program. Axio did not start, and nothing was stopped.\n\nClose that program, or set AX_WORKBENCH_PORT to another port.`,
    'OK', before === 'axio' ? 'Information' : 'Error');
    process.exit(1);
  }

  await handoff.listen();
  // The window opens at once on the loading page; it continues to Axio when ready.
  if (!openWindow()) process.exit(1);

  const npmCli = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  server = spawn(process.execPath, [launchScript, 'start', ...(noBuild ? [] : ['--build-if-needed']), '--no-open'], {
    cwd: repo,
    env: { ...env, PATH: freshPath(), ...(existsSync(npmCli) ? { npm_execpath: npmCli } : {}) },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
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
          // Progress only moves forward, so a late line never sends the bar back.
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
      ask(`Axio's server stopped unexpectedly. Your records are kept; open terminals and running turns ended.\n\nLog: ${logFile}`, 'OK', 'Error');
    }
    secret = null;
    // Leave the loading page able to show the reason for a moment, then exit.
    setTimeout(async () => { await handoff.close(); process.exit(1); }, 15_000);
  });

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

if (process.platform !== 'win32') {
  console.error('The Edge launcher is for Windows. Use `npm run axio` elsewhere.');
  process.exit(1);
}

for (let attempt = 0; attempt < 3; attempt += 1) {
  const reply = await request({ action: action === 'open' ? 'open' : action });
  if (reply) {
    if (action === 'status') console.log(JSON.stringify(reply));
    if (action === 'open') {
      // Focus the existing window; open a new one only if there is none to focus.
      if (!(reply.browser && focus(reply.browser))) await request({ action: 'new-window' });
    }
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
