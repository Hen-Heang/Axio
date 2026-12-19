import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { lstat } from 'node:fs/promises';
import { basename, isAbsolute, win32 } from 'node:path';
import { isIdentifier } from '@ax-harness/core';
import { forgetActivity, prepareActivity } from './activity';
import { checkpointDir } from './checkpoints';
import { BUILD_TITLE, prepareBuild } from './build-terminal';
import { clientEnvironment, type Environment } from './providers/process';
import { checkProjectRoot, ROOT_REASONS } from './roots';
import type { WorkbenchStore } from './store';

/*
 * Terminals inside a task: a real shell in a pseudoterminal (node-pty: ConPTY on
 * Windows), started on the person's click in the task's registered project root, and
 * typed into by the person. This is shell execution by design, allowed by AGENTS.md
 * only in this shape:
 *
 * - The program is the person's own shell, chosen here: PowerShell 7 when installed,
 *   else Windows PowerShell 5.1; `$SHELL` (zsh or bash) as a login shell elsewhere. A
 *   request supplies no program, argument, folder or environment, only keystrokes for
 *   a terminal that already exists, and a size.
 * - The folder is the project's root, checked again at start (it must still exist and
 *   lie outside Axio's own records). A shell can still `cd` anywhere: this is not a
 *   sandbox, and it runs with all of the person's rights.
 * - The workbench token and API keys are removed from the environment, as for the AI
 *   client, so a command typed here cannot call Axio's API or bill an API account.
 * - Nothing is written to disk. Output is kept in memory, bounded, only to redraw a
 *   terminal when its page opens again; it is gone when the terminal closes.
 * - At most four terminals per task and twelve in all. Closing one ends its whole
 *   process tree, and every terminal ends when Axio stops.
 * - Build in a terminal (Personal only, decision of 2026-12-19): after the person
 *   approved an implementation session, one terminal of the task may run their own
 *   interactive `claude` instead of a shell (createBuild). The program, its one argument
 *   (the implementation prompt the server renders) and the folder are chosen here and
 *   in build-terminal.ts; no permission flag is passed, so Claude Code asks before each
 *   edit and command. Axio types nothing into it. It counts against the same limits.
 */

export const MAX_PER_TASK = 4;
export const MAX_TOTAL = 12;
/** Output kept per terminal for redrawing it; older output is dropped. */
export const SCROLLBACK_BYTES = 512 * 1024;
/** One input request: a paste larger than this is refused rather than split. */
export const MAX_INPUT_BYTES = 16 * 1024;
export const COLS = { min: 10, max: 500 };
/** A terminal's name, as the person renames it. */
export const MAX_TITLE = 60;
export const ROWS = { min: 3, max: 200 };

/** The primary device-attributes query, and the answer xterm.js gives to it. */
const DA1_QUERY = /\x1b\[0?c/;
const DA1_ANSWER = '\x1b[?1;2c';
/** What ConPTY sends before its query: a window op and two mode switches. */
const STARTUP_MODES = /\x1b\[(?:1t|\?1004h|\?9001h)/g;

const ID = /^term-[0-9a-f]{12}$/;
export function isTerminalId(value: unknown): value is string {
  return typeof value === 'string' && ID.test(value);
}

export interface TerminalInfo {
  id: string;
  taskId: string;
  /** `build`: the person's own Claude Code after an approved implementation; `shell` otherwise. */
  kind: 'shell' | 'build';
  title: string;
  cwd: string;
  status: 'running' | 'exited';
  exitCode: number | null;
  /** True when the person stopped it; its exit code then says nothing about a command. */
  stopped: boolean;
  createdAt: string;
  /** When the shell exited or was stopped; null while it runs. Orders recently stopped sessions. */
  endedAt: string | null;
}

export type TerminalMessage = { type: 'data'; data: string } | { type: 'exit'; exitCode: number | null };

/** What a task's event feed carries: every terminal of the task, as one stream. */
export type TaskTerminalEvent =
  | { type: 'opened'; terminal: TerminalInfo }
  | { type: 'data'; id: string; data: string }
  | { type: 'exit'; id: string; exitCode: number | null; stopped: boolean }
  | { type: 'renamed'; id: string; title: string }
  | { type: 'closed'; id: string };

/** The part of a node-pty process the manager uses, so tests can supply their own. */
export interface PtyProcess {
  readonly pid: number;
  onData(listener: (data: string) => void): unknown;
  onExit(listener: (event: { exitCode: number; signal?: number }) => void): unknown;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
}

/*
 * What the browser's terminal sends by itself, never typed by the person: focus in/out
 * (CSI I, CSI O), mouse reports while Claude Code tracks the mouse (SGR CSI < b;x;y M/m:
 * pointing or clicking types nothing), cursor position reports (CSI n;m R), device attribute replies
 * (CSI ? … c, CSI > … c), mode reports (CSI ? … $ y) and OSC replies such as colours.
 * Claude Code asks for these, and a reconnecting view answers them again from the replay.
 */
const AUTOMATIC = /\x1b\[[IO]|\x1b\[<\d+;\d+;\d+[Mm]|\x1b\[\d+;\d+R|\x1b\[[?>][\d;]*c|\x1b\[\?[\d;]*\$y|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;

/** Whether terminal input holds anything the person typed (keys, paste, arrows, Escape). */
export function personTyped(data: string): boolean {
  return data.replace(AUTOMATIC, '').length > 0;
}

export type PtySpawn = (file: string, args: string[], options: { cwd: string; cols: number; rows: number; env: Record<string, string> }) => PtyProcess;

export interface ShellChoice { file: string; args: string[]; name: string }

type Exists = (path: string) => Promise<boolean>;
const exists: Exists = async path => {
  try {
    await lstat(path);
    return true;
  } catch {
    return false;
  }
};

/**
 * The shell a terminal runs. Browser and unit tests may substitute a script through
 * AX_WORKBENCH_TERMINAL_SHELL, honoured only when the process is marked as a test run.
 */
export async function chooseShell(platform: NodeJS.Platform, env: Environment, check: Exists = exists): Promise<ShellChoice | null> {
  const override = env['AX_WORKBENCH_TERMINAL_SHELL'];
  if (override && env['AX_WORKBENCH_TEST'] === '1') {
    return isAbsolute(override) && await check(override) ? { file: process.execPath, args: [override], name: 'Test shell' } : null;
  }
  if (platform === 'win32') {
    // Windows paths follow Windows rules whatever machine runs this, so a test on macOS or Linux sees what Windows would.
    for (const dir of (env['PATH'] ?? env['Path'] ?? '').split(win32.delimiter).filter(item => item && win32.isAbsolute(item))) {
      const pwsh = win32.join(dir, 'pwsh.exe');
      if (await check(pwsh)) return { file: pwsh, args: ['-NoLogo'], name: 'PowerShell 7' };
    }
    const system = win32.join(env['SystemRoot'] ?? env['SYSTEMROOT'] ?? 'C:\\Windows', 'System32');
    const powershell = win32.join(system, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    return await check(powershell) ? { file: powershell, args: ['-NoLogo'], name: 'PowerShell' } : null;
  }
  const preferred = env['SHELL'];
  const candidates = [preferred && isAbsolute(preferred) ? preferred : null, platform === 'darwin' ? '/bin/zsh' : '/bin/bash', '/bin/sh'];
  for (const file of candidates) {
    if (file && await check(file)) return { file, args: ['-l'], name: basename(file) };
  }
  return null;
}

/**
 * A name the person typed: control characters removed, whitespace collapsed, trimmed,
 * at most MAX_TITLE characters. Null when nothing is left.
 */
export function cleanTitle(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  return [...text].slice(0, MAX_TITLE).join('').trim();
}

function clamp(value: unknown, range: { min: number; max: number }, fallback: number): number {
  const number = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.min(range.max, Math.max(range.min, number));
}

interface Terminal {
  info: TerminalInfo;
  pty: PtyProcess;
  chunks: string[];
  bytes: number;
  listeners: Set<(message: TerminalMessage) => void>;
  /** When the person last typed in it (ms): a follow-up is never sent over their input. */
  lastInput?: number;
  /** Follow-ups Axio delivered, by the client's request id: a repeated request is not resent. */
  delivered?: Map<string, number>;
}

export type TerminalResult<T> = { ok: true; value: T } | { ok: false; status: number; error: string };

export interface TerminalManagerOptions {
  env?: Environment;
  platform?: NodeJS.Platform;
  spawn?: PtySpawn;
  check?: Exists;
  /**
   * Ends a terminal's process tree before its pseudoterminal is closed. `now` is set when
   * Axio itself is exiting, so nothing may be left for later.
   */
  killTree?: (pid: number, now: boolean) => void;
}

/**
 * Ends everything a shell started, not only the shell, so a dev server or a `nohup` job
 * does not outlive the terminal that was its only stop control.
 *
 * - Windows: `taskkill /T /F` on the shell, synchronously and before the pseudoconsole
 *   closes; once the shell is gone its children can no longer be found as a tree.
 * - Elsewhere: node-pty makes the shell a session and process-group leader, so the whole
 *   group gets SIGHUP (as a closing terminal sends), then SIGKILL a second later for
 *   anything that ignored it. A program that started its own session (a daemon) has
 *   left the group and is not reached; that is what daemons are for.
 */
function defaultKillTree(pid: number, now: boolean): void {
  if (process.platform === 'win32') {
    try {
      const taskkill = win32.join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'taskkill.exe');
      spawnSync(taskkill, ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, timeout: 5000 });
    } catch {
      // Nothing left to end.
    }
    return;
  }
  const signalGroup = (signal: NodeJS.Signals) => {
    try {
      process.kill(-pid, signal);
    } catch {
      // The group is already empty.
    }
  };
  if (now) {
    signalGroup('SIGKILL');
    return;
  }
  signalGroup('SIGHUP');
  setTimeout(() => signalGroup('SIGKILL'), 1000).unref();
}

/**
 * On Windows, node-pty 1.1 keeps a terminal's pipes and its output worker open after
 * the process has ended, so a server that opens terminals all day would collect them.
 * Once the last output has had time to arrive, they are closed here. The fields are
 * node-pty's own; if a later version renames them this does nothing.
 *
 * Terminals use the ConPTY that node-pty ships (useConptyDll). With the one built into
 * Windows, a shell that exits on its own leaves its console host running, because
 * node-pty forgets the pseudoconsole before it can be closed; and ending one runs a
 * helper that fails on recent Node. Both were seen on Windows 11 with Node 26.
 */
function releaseWindowsHandles(pty: unknown): void {
  const agent = (pty as { _agent?: { _conoutSocketWorker?: { dispose?: () => void }; _inSocket?: { destroy?: () => void }; _outSocket?: { destroy?: () => void } } })._agent;
  if (!agent) return;
  try {
    agent._conoutSocketWorker?.dispose?.();
  } catch {
    // Already disposed.
  }
  for (const socket of [agent._inSocket, agent._outSocket]) {
    try {
      socket?.destroy?.();
    } catch {
      // Already closed.
    }
  }
}

let ptyModule: Promise<PtySpawn> | null = null;
/** node-pty is native and loaded only when the first terminal opens. */
function loadPty(): Promise<PtySpawn> {
  ptyModule ??= import('node-pty').then(module => ((file, args, options) => {
    const windows = process.platform === 'win32';
    const pty = module.spawn(file, args, { name: 'xterm-256color', ...(windows ? { useConptyDll: true } : {}), ...options });
    if (windows) {
      pty.onExit(() => {
        setTimeout(() => releaseWindowsHandles(pty), 500).unref();
      });
    }
    return pty;
  }) as PtySpawn);
  return ptyModule;
}

export class TerminalManager {
  private readonly terminals = new Map<string, Terminal>();
  private readonly feeds = new Map<string, Set<(event: TaskTerminalEvent) => void>>();
  /**
   * Terminals being started: counted against the limits from the moment the limits are
   * checked, because choosing a shell and loading node-pty wait, and requests that
   * arrive meanwhile must not all see room for themselves.
   */
  private readonly starting = new Map<string, number>();
  private startingTotal = 0;
  /** Tasks whose build terminal is being started: one Claude Code per task. */
  private readonly buildStarting = new Set<string>();
  private readonly env: Environment;
  private readonly platform: NodeJS.Platform;

  constructor(private readonly store: WorkbenchStore, private readonly options: TerminalManagerOptions = {}) {
    this.env = options.env ?? process.env;
    this.platform = options.platform ?? process.platform;
  }

  list(taskId: string): TerminalInfo[] {
    return [...this.terminals.values()].filter(item => item.info.taskId === taskId).map(item => ({ ...item.info }));
  }

  /** Every terminal, of every task, oldest first. */
  listAll(): TerminalInfo[] {
    return [...this.terminals.values()].map(item => ({ ...item.info }));
  }

  get size(): number {
    return this.terminals.size;
  }

  /** Opens the person's shell in the task's project root. */
  create(taskId: unknown, size: { cols?: unknown; rows?: unknown } = {}): Promise<TerminalResult<TerminalInfo>> {
    return this.open(taskId, size, 'shell');
  }

  /**
   * Opens the person's own interactive Claude Code in the task's project root, with the
   * implementation prompt rendered by the server as its one argument. The caller (the
   * route) has already refused Work mode and Work projects.
   */
  createBuild(taskId: unknown, size: { cols?: unknown; rows?: unknown } = {}): Promise<TerminalResult<TerminalInfo>> {
    return this.open(taskId, size, 'build');
  }

  private async open(taskId: unknown, size: { cols?: unknown; rows?: unknown }, kind: 'shell' | 'build'): Promise<TerminalResult<TerminalInfo>> {
    if (!isIdentifier(taskId)) return { ok: false, status: 404, error: 'No such task.' };
    const task = await this.store.getTask(taskId);
    if (!task.ok) return { ok: false, status: task.error.code === 'not-found' ? 404 : 500, error: task.error.message };
    const project = await this.store.getProject(task.value.projectId);
    if (!project) return { ok: false, status: 404, error: 'The task project is no longer registered.' };
    const root = await checkProjectRoot(project.root, this.store.home);
    if (!root.ok) return { ok: false, status: 409, error: `The project folder is not available: ${ROOT_REASONS[root.reason]}` };
    // From the check to the end of this call nothing else can take the place reserved here.
    const startingHere = this.starting.get(taskId) ?? 0;
    if (this.list(taskId).length + startingHere >= MAX_PER_TASK) return { ok: false, status: 429, error: `A task can have ${MAX_PER_TASK} terminals. Close one first.` };
    if (this.terminals.size + this.startingTotal >= MAX_TOTAL) return { ok: false, status: 429, error: `Axio has ${MAX_TOTAL} terminals open. Close one first.` };
    if (kind === 'build' && (this.buildStarting.has(taskId) || this.list(taskId).some(item => item.kind === 'build' && item.status === 'running'))) {
      return { ok: false, status: 409, error: 'Claude Code is already open in a terminal for this task.' };
    }
    this.starting.set(taskId, startingHere + 1);
    this.startingTotal += 1;
    if (kind === 'build') this.buildStarting.add(taskId);
    try {
      return await this.start(taskId, root.root, size, kind, project.id);
    } finally {
      const left = (this.starting.get(taskId) ?? 1) - 1;
      if (left > 0) this.starting.set(taskId, left);
      else this.starting.delete(taskId);
      this.startingTotal -= 1;
      if (kind === 'build') this.buildStarting.delete(taskId);
    }
  }

  private async start(taskId: string, cwd: string, size: { cols?: unknown; rows?: unknown }, kind: 'shell' | 'build', projectId = ''): Promise<TerminalResult<TerminalInfo>> {
    let shell: ShellChoice | null;
    const id = `term-${randomBytes(6).toString('hex')}`;
    let activityFile: string | null = null;
    if (kind === 'build') {
      // Build activity: a hooks-only settings file and an events file for this terminal.
      let settingsPath: string | null = null;
      try {
        const files = await prepareActivity(this.store.home, id);
        settingsPath = files.settingsPath;
        activityFile = files.eventsPath;
      } catch {
        // Without them Claude Code still runs; its activity is then shown as unknown.
      }
      // Program and arguments from the server only: build-terminal.ts renders the prompt.
      const build = await prepareBuild(this.store, taskId, this.env, this.platform, settingsPath);
      if (!build.ok) return build;
      shell = build.value;
    } else {
      shell = await chooseShell(this.platform, this.env, this.options.check);
      if (!shell) return { ok: false, status: 503, error: 'No shell was found: install PowerShell, or set SHELL.' };
    }

    const env = Object.fromEntries(Object.entries(clientEnvironment(this.env)).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
    env['TERM'] = 'xterm-256color';
    env['AXIO_TERMINAL'] = '1';
    if (activityFile) {
      env['AXIO_ACTIVITY_FILE'] = activityFile;
      // Checkpoints (Personal): the relay copies each file Claude Code edits, before and
      // after, into this project's checkpoint folder in the data home.
      if (isIdentifier(projectId)) {
        env['AXIO_CHECKPOINT_DIR'] = checkpointDir(this.store.home, projectId);
        env['AXIO_PROJECT_ROOT'] = cwd;
        env['AXIO_TERMINAL_ID'] = id;
      }
    }
    const cols = clamp(size.cols, COLS, 100);
    const rows = clamp(size.rows, ROWS, 24);
    let pty: PtyProcess;
    try {
      const spawn = this.options.spawn ?? await loadPty();
      pty = spawn(shell.file, shell.args, { cwd, cols, rows, env });
    } catch (error) {
      const message = `${kind === 'build' ? 'Claude Code' : 'The shell'} could not be started: ${(error as Error).message}`;
      // npm can install node-pty's spawn-helper without execute permission, and then
      // every spawn fails this way. The root postinstall restores it.
      const reported = /posix_spawnp/.test(message) ? `${message.replace(/\.$/, '')}. Run npm install in the Axio folder to restore node-pty's spawn-helper permission, then try again.` : message;
      return { ok: false, status: 503, error: reported };
    }

    // Titles are chosen now, after the waits, so terminals started together still differ.
    const used = new Set(this.list(taskId).map(item => item.title));
    let number = 1;
    while (used.has(`${shell.name} ${number}`)) number += 1;
    const info: TerminalInfo = {
      id,
      taskId,
      kind,
      title: kind === 'build' ? BUILD_TITLE : `${shell.name} ${number}`,
      cwd,
      status: 'running',
      exitCode: null,
      stopped: false,
      createdAt: new Date().toISOString(),
      endedAt: null,
    };
    const terminal: Terminal = { info, pty, chunks: [], bytes: 0, listeners: new Set() };
    this.terminals.set(info.id, terminal);
    // ConPTY asks which terminal it is talking to (DA1, ESC [ c) when it starts, and
    // draws nothing until it hears back or about three seconds pass. The page may not be
    // attached yet, and a late answer would reach the shell as typed text, so the server
    // answers that first question itself, as xterm.js would, and keeps it off the screen.
    let startup = this.platform === 'win32';
    pty.onData(chunk => {
      let data = chunk;
      if (startup) {
        if (DA1_QUERY.test(data)) {
          data = data.replace(DA1_QUERY, '');
          startup = false;
          pty.write(DA1_ANSWER);
        } else if (data.replace(STARTUP_MODES, '').length > 0) {
          startup = false;
        }
        if (!data) return;
      }
      terminal.chunks.push(data);
      terminal.bytes += data.length;
      while (terminal.bytes > SCROLLBACK_BYTES && terminal.chunks.length > 1) terminal.bytes -= terminal.chunks.shift()!.length;
      for (const listener of terminal.listeners) listener({ type: 'data', data });
      this.emit(taskId, { type: 'data', id: info.id, data });
    });
    pty.onExit(event => {
      // A terminal that was closed or stopped has already said so.
      if (!this.terminals.has(info.id) || info.status === 'exited') return;
      info.status = 'exited';
      info.endedAt = new Date().toISOString();
      info.exitCode = typeof event.exitCode === 'number' ? event.exitCode : null;
      for (const listener of terminal.listeners) listener({ type: 'exit', exitCode: info.exitCode });
      this.emit(taskId, { type: 'exit', id: info.id, exitCode: info.exitCode, stopped: false });
    });
    this.emit(taskId, { type: 'opened', terminal: { ...info } });
    return { ok: true, value: { ...info } };
  }

  write(id: unknown, data: unknown): TerminalResult<null> {
    const terminal = this.find(id);
    if (!terminal) return { ok: false, status: 404, error: 'No such terminal.' };
    if (typeof data !== 'string' || data.length === 0) return { ok: false, status: 400, error: 'Send the typed text as `data`.' };
    if (Buffer.byteLength(data) > MAX_INPUT_BYTES) return { ok: false, status: 413, error: 'That is too much to send at once.' };
    if (terminal.info.status !== 'running') return { ok: false, status: 409, error: 'This terminal has exited.' };
    terminal.pty.write(data);
    if (personTyped(data)) terminal.lastInput = Date.now();
    return { ok: true, value: null };
  }

  /** Whether this follow-up request id was already typed into that Build terminal. */
  followUpDelivered(id: string, requestId: string): boolean {
    return this.terminals.get(id)?.delivered?.has(requestId) ?? false;
  }

  /** The task's running Build terminal (Claude Code), if any. */
  buildTerminal(taskId: string): { id: string; lastInput: number } | null {
    const found = [...this.terminals.values()].find(item => item.info.taskId === taskId && item.info.kind === 'build' && item.info.status === 'running');
    return found ? { id: found.info.id, lastInput: found.lastInput ?? 0 } : null;
  }

  /**
   * Types one follow-up message into a Build terminal's Claude Code prompt (AGENTS.md,
   * *Follow-ups*). Only a Build terminal, never a shell; the caller has checked that Claude
   * Code is ready for a message and that the person has not typed since its last answer.
   * The text is pasted as one block (bracketed paste) and submitted with Enter, so it is
   * never run as shell code and a newline inside it does not submit early. A request id
   * already delivered is not typed again.
   */
  deliverFollowUp(id: string, text: string, requestId: string): TerminalResult<{ repeated: boolean }> {
    const terminal = this.terminals.get(id);
    if (!terminal || terminal.info.kind !== 'build') return { ok: false, status: 404, error: 'No Claude Code terminal.' };
    if (terminal.info.status !== 'running') return { ok: false, status: 409, error: 'Claude Code has exited.' };
    terminal.delivered ??= new Map();
    if (terminal.delivered.has(requestId)) return { ok: true, value: { repeated: true } };
    if (Buffer.byteLength(text) > MAX_INPUT_BYTES) return { ok: false, status: 413, error: 'That message is too long.' };
    terminal.delivered.set(requestId, Date.now());
    if (terminal.delivered.size > 200) terminal.delivered.delete(terminal.delivered.keys().next().value!);
    // One line is typed as it is; several lines are pasted as one block, so a newline
    // inside does not submit early (Claude Code's prompt accepts bracketed paste).
    terminal.pty.write(text.includes('\n') ? `\x1b[200~${text}\x1b[201~` : text);
    // Enter on its own, a moment later, as a separate keystroke after the paste.
    setTimeout(() => { if (terminal.info.status === 'running') terminal.pty.write('\r'); }, 150);
    return { ok: true, value: { repeated: false } };
  }

  resize(id: unknown, cols: unknown, rows: unknown): TerminalResult<null> {
    const terminal = this.find(id);
    if (!terminal) return { ok: false, status: 404, error: 'No such terminal.' };
    if (terminal.info.status === 'running') {
      try {
        terminal.pty.resize(clamp(cols, COLS, 100), clamp(rows, ROWS, 24));
      } catch {
        // A process that is just exiting cannot be resized; harmless.
      }
    }
    return { ok: true, value: null };
  }

  /**
   * Ends the terminal's process tree but keeps it, with its output, until it is closed,
   * so what it printed can still be read. Stopping one that has exited changes nothing.
   */
  stop(id: unknown): TerminalResult<TerminalInfo> {
    const terminal = this.find(id);
    if (!terminal) return { ok: false, status: 404, error: 'No such terminal.' };
    if (terminal.info.status === 'running') {
      terminal.info.stopped = true;
      this.end(terminal, false);
      this.emit(terminal.info.taskId, { type: 'exit', id: terminal.info.id, exitCode: terminal.info.exitCode, stopped: true });
    }
    return { ok: true, value: { ...terminal.info } };
  }

  /** Gives a terminal the name the person chose. It is a label only: nothing runs. */
  rename(id: unknown, title: unknown): TerminalResult<TerminalInfo> {
    const terminal = this.find(id);
    if (!terminal) return { ok: false, status: 404, error: 'No such terminal.' };
    const clean = cleanTitle(title);
    if (!clean) return { ok: false, status: 400, error: `Send a name of 1 to ${MAX_TITLE} characters as \`title\`.` };
    terminal.info.title = clean;
    this.emit(terminal.info.taskId, { type: 'renamed', id: terminal.info.id, title: clean });
    return { ok: true, value: { ...terminal.info } };
  }

  /** Ends the terminal's process tree and forgets it, with its output. */
  close(id: unknown): TerminalResult<null> {
    const terminal = this.find(id);
    if (!terminal) return { ok: false, status: 404, error: 'No such terminal.' };
    this.terminals.delete(terminal.info.id);
    if (terminal.info.kind === 'build') void forgetActivity(this.store.home, terminal.info.id);
    this.end(terminal, false);
    this.emit(terminal.info.taskId, { type: 'closed', id: terminal.info.id });
    return { ok: true, value: null };
  }

  /**
   * Every terminal of a task as one feed: what each printed so far, then output, exits,
   * and terminals opened or closed (by this page or another). One feed per page, rather
   * than one connection per terminal, keeps a browser within its few connections per site.
   */
  subscribeTask(taskId: string, listener: (event: TaskTerminalEvent) => void): { terminals: { info: TerminalInfo; replay: string }[]; unsubscribe: () => void } {
    let feed = this.feeds.get(taskId);
    if (!feed) {
      feed = new Set();
      this.feeds.set(taskId, feed);
    }
    feed.add(listener);
    const terminals = [...this.terminals.values()]
      .filter(item => item.info.taskId === taskId)
      .map(item => ({ info: { ...item.info }, replay: item.chunks.join('') }));
    return {
      terminals,
      unsubscribe: () => {
        feed.delete(listener);
        if (feed.size === 0 && this.feeds.get(taskId) === feed) this.feeds.delete(taskId);
      },
    };
  }

  private emit(taskId: string, event: TaskTerminalEvent): void {
    for (const listener of this.feeds.get(taskId) ?? []) listener(event);
  }

  /** Output so far, then each new chunk and the exit. Null when there is no such terminal. */
  subscribe(id: unknown, listener: (message: TerminalMessage) => void): { replay: string; info: TerminalInfo; unsubscribe: () => void } | null {
    const terminal = this.find(id);
    if (!terminal) return null;
    terminal.listeners.add(listener);
    return { replay: terminal.chunks.join(''), info: { ...terminal.info }, unsubscribe: () => terminal.listeners.delete(listener) };
  }

  /** Ends every terminal; called when Axio stops. */
  closeAll(): void {
    const all = [...this.terminals.values()];
    this.terminals.clear();
    for (const terminal of all) this.end(terminal, true);
  }

  private find(id: unknown): Terminal | undefined {
    return isTerminalId(id) ? this.terminals.get(id) : undefined;
  }

  private end(terminal: Terminal, now: boolean): void {
    for (const listener of terminal.listeners) listener({ type: 'exit', exitCode: terminal.info.exitCode });
    terminal.listeners.clear();
    // Only a running shell's tree: once it has exited its process id may belong to an
    // unrelated program, so nothing is signalled by number any more.
    if (terminal.info.status === 'running') {
      (this.options.killTree ?? defaultKillTree)(terminal.pty.pid, now);
      try {
        terminal.pty.kill();
      } catch {
        // Already gone.
      }
      terminal.info.status = 'exited';
      terminal.info.endedAt = new Date().toISOString();
    }
  }
}
