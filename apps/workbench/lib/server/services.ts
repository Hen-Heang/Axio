import { spawn as nodeSpawn, spawnSync, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { createConnection } from 'node:net';
import { win32 } from 'node:path';
import { isIdentifier } from '@ax-harness/core';
import { ApprovalStore, approvalState, isActionId } from './actions/approvals';
import { resolveLaunch, type Launch } from './actions/command';
import { detectActions, type ActionKind } from './actions/detect';
import { clientEnvironment, killTree, type Environment } from './providers/process';
import { forgetDisplayGitReads } from './git-reads';
import { checkProjectRoot, sameRoot } from './roots';
import type { Readiness } from '../readiness';

export { parseReadiness, type Readiness } from '../readiness';
import type { WorkbenchStore } from './store';

/*
 * Project services and commands that Axio starts itself, by the person's decision of
 * 2026-12-17 (V2.7). Only an action the person approved for this project, with the
 * digest it had when approved, can start; the program and its arguments come from the
 * project's metadata (lib/server/actions), never from a request. Each runs in the
 * registered root checked again, with the token and API keys withheld, as its own
 * process group, so stopping it ends what it started and nothing else.
 *
 * Axio tracks only the processes it started (by the child it spawned). It never looks
 * up, signals or ends a process it did not start, and a port that is already taken is
 * reported, never freed. Output is kept in memory for the Logs view and never written
 * to disk. Everything ends when Axio stops.
 *
 * A running process is not a ready service: a service is "running" only once a port it
 * announced (or the port the person configured) accepts a connection.
 */

export type ServiceState = 'starting' | 'running' | 'unhealthy' | 'failed' | 'stopping' | 'stopped' | 'finished';

export const MIN_READY_TIMEOUT_MS = 5_000;
export const MAX_READY_TIMEOUT_MS = 15 * 60_000;

/** One GET on loopback; true when it answers with a status below 500. Redirects are not followed. */
export const defaultHttpProbe = (port: number, path: string): Promise<boolean> => new Promise(resolve => {
  const request = httpRequest({ host: '127.0.0.1', port, path, method: 'GET', timeout: 2000, headers: { 'user-agent': 'axio-readiness' } }, response => {
    response.resume();
    resolve((response.statusCode ?? 500) < 500);
  });
  request.once('timeout', () => { request.destroy(); resolve(false); });
  request.once('error', () => resolve(false));
  request.end();
});

export interface ServiceInfo {
  id: string;
  projectId: string;
  actionId: string;
  kind: ActionKind;
  label: string;
  display: string;
  /** A long-running service, or a command that finishes (test, build, lint). */
  service: boolean;
  state: ServiceState;
  /** The port, once confirmed by a connection; or the configured port while starting. */
  port: number | null;
  portConfirmed: boolean;
  url: string | null;
  /** How readiness is judged, and whether it has been. A process alone is never ready. */
  readiness: Readiness['kind'];
  ready: boolean;
  readyAt: string | null;
  startedAt: string;
  endedAt: string | null;
  exitCode: number | null;
  message: string | null;
}

interface Entry {
  info: ServiceInfo;
  child: ChildProcess | null;
  chunks: string[];
  bytes: number;
  stopRequested: boolean;
  candidates: Set<number>;
  timer: NodeJS.Timeout | null;
  readiness: Readiness;
  readyTimeoutMs: number;
  /** The folder it runs in: what it may have changed. */
  root: string;
  /** For log readiness: whether the text was seen, and the end of the output so far (text split across chunks). */
  logSeen: boolean;
  logTail: string;
}

export type ServiceResult<T> = { ok: true; value: T } | { ok: false; status: number; error: string; existing?: ServiceInfo; url?: string };

export type Probe = (port: number) => Promise<boolean>;
export type Spawner = (file: string, args: string[], options: SpawnOptions) => ChildProcess;

export interface ServiceManagerOptions {
  platform?: NodeJS.Platform;
  env?: Environment;
  spawn?: Spawner;
  probe?: Probe;
  httpProbe?: (port: number, path: string) => Promise<boolean>;
  kill?: (child: ChildProcess) => void;
  now?: () => Date;
  /** How long a service may take to answer on a port before it is called unhealthy. */
  readyTimeoutMs?: number;
  pollMs?: number;
  resolve?: typeof resolveLaunch;
}

export const MAX_ACTIVE = 8;
const MAX_ENDED = 20;
const MAX_LOG_BYTES = 512 * 1024;

/** A TCP connection to loopback: the readiness evidence, and the port-in-use check. */
export const defaultProbe: Probe = port => new Promise(resolve => {
  const socket = createConnection({ host: '127.0.0.1', port });
  const done = (open: boolean) => { socket.destroy(); resolve(open); };
  socket.setTimeout(800, () => done(false));
  socket.once('connect', () => done(true));
  socket.once('error', () => done(false));
});

const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007]*\u0007/g;
const URL_PORT = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d{2,5})/gi;
const SERVER_PORT = /(?:Tomcat|Netty|Jetty|Undertow)\s+started on port(?:\(s\))?:?\s*(\d{2,5})/gi;

/** Ports a line of output announces. */
export function announcedPorts(text: string): number[] {
  const ports: number[] = [];
  for (const pattern of [URL_PORT, SERVER_PORT]) {
    for (const match of text.matchAll(pattern)) {
      const port = Number(match[1]);
      if (port >= 1024 && port <= 65535) ports.push(port);
    }
  }
  return ports;
}

/**
 * The environment a project command starts with: the person's own, without Axio's token
 * and API keys (clientEnvironment), and without what belongs to the Axio server process
 * itself — its PORT and HOSTNAME, NODE_ENV, Next.js and npm lifecycle variables and
 * Axio's own settings — so `next dev` does not try Axio's port or run as production.
 */
export function serviceEnvironment(source: Environment): Record<string, string | undefined> {
  const env = clientEnvironment(source);
  for (const name of Object.keys(env)) {
    const upper = name.toUpperCase();
    if (['PORT', 'HOSTNAME', 'NODE_ENV', 'NODE_OPTIONS', 'SERVER_PORT', 'FORCE_COLOR', 'INIT_CWD'].includes(upper)
      || /^(__NEXT|NEXT_|TURBOPACK|NPM_|AX_WORKBENCH_)/.test(upper)) delete env[name];
  }
  return env;
}

export class ServiceManager {
  private readonly entries = new Map<string, Entry>();
  private readonly approvals: ApprovalStore;
  private readonly platform: NodeJS.Platform;
  private readonly env: Environment;
  private readonly spawn: Spawner;
  private readonly probe: Probe;
  private readonly httpProbe: (port: number, path: string) => Promise<boolean>;
  private readonly kill: (child: ChildProcess) => void;
  private readonly now: () => Date;
  private readonly readyTimeoutMs: number;
  private readonly pollMs: number;
  private readonly resolve: typeof resolveLaunch;
  /** Starts in progress, so two clicks cannot both pass the duplicate check. */
  private readonly pending = new Set<string>();

  constructor(private readonly store: WorkbenchStore, options: ServiceManagerOptions = {}) {
    this.approvals = new ApprovalStore(store.home);
    this.platform = options.platform ?? process.platform;
    this.env = options.env ?? process.env;
    this.spawn = options.spawn ?? nodeSpawn;
    this.probe = options.probe ?? defaultProbe;
    this.httpProbe = options.httpProbe ?? defaultHttpProbe;
    this.kill = options.kill ?? killTree;
    this.now = options.now ?? (() => new Date());
    this.readyTimeoutMs = options.readyTimeoutMs ?? 180_000;
    this.pollMs = options.pollMs ?? 1000;
    this.resolve = options.resolve ?? resolveLaunch;
  }

  get approvalStore(): ApprovalStore {
    return this.approvals;
  }

  list(): ServiceInfo[] {
    return [...this.entries.values()].map(entry => ({ ...entry.info })).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }

  get(id: string): ServiceInfo | undefined {
    const entry = this.entries.get(id);
    return entry ? { ...entry.info } : undefined;
  }

  logs(id: string): string | null {
    const entry = this.entries.get(id);
    return entry ? entry.chunks.join('') : null;
  }

  private active(): Entry[] {
    return [...this.entries.values()].filter(entry => isLive(entry.info.state));
  }

  /** Starts an approved action of a registered project. Nothing in the request chooses what runs. */
  async start(projectId: unknown, actionId: unknown, options: { readiness?: Readiness; readyTimeoutMs?: number } = {}): Promise<ServiceResult<ServiceInfo>> {
    if (!isIdentifier(projectId)) return { ok: false, status: 404, error: 'No such project.' };
    if (!isActionId(actionId)) return { ok: false, status: 404, error: 'No such action.' };
    const key = `${projectId}\u0000${actionId}`;
    const running = this.active().find(entry => entry.info.projectId === projectId && entry.info.actionId === actionId);
    if (running) return { ok: false, status: 409, error: 'This is already running.', existing: { ...running.info } };
    if (this.pending.has(key)) return { ok: false, status: 409, error: 'This is already starting.' };
    if (this.active().length + this.pending.size >= MAX_ACTIVE) {
      return { ok: false, status: 429, error: `At most ${MAX_ACTIVE} services and commands run at once. Stop one first.` };
    }
    this.pending.add(key);
    try {
      return await this.startChecked(projectId, actionId, options);
    } finally {
      this.pending.delete(key);
    }
  }

  private async startChecked(projectId: string, actionId: string, options: { readiness?: Readiness; readyTimeoutMs?: number }): Promise<ServiceResult<ServiceInfo>> {
    const project = await this.store.getProject(projectId);
    if (!project) return { ok: false, status: 404, error: 'No such project.' };
    const checked = await checkProjectRoot(project.root, this.store.home, this.platform);
    if (!checked.ok || !sameRoot(checked.root, project.root, this.platform)) {
      return { ok: false, status: 409, error: 'The project folder is missing or has moved. Check it under Projects.' };
    }
    const detection = await detectActions(checked.root, this.platform);
    const action = detection.actions.find(item => item.id === actionId);
    if (!action) return { ok: false, status: 409, error: 'The project no longer offers this command. Review its actions again.' };
    const approval = (await this.approvals.get(projectId)).approved[actionId];
    const state = approvalState(approval, action.digest);
    if (state !== 'approved') {
      return { ok: false, status: 409, error: state === 'changed' ? 'The command or its configuration changed since you approved it. Review it again.' : 'Approve this command before it runs.' };
    }
    const port = approval!.port;
    if (port !== null && await this.probe(port)) {
      return { ok: false, status: 409, error: `Port ${port} is already in use by another program. Axio did not start anything and did not stop that program.`, url: `http://localhost:${port}` };
    }
    const resolved = await this.resolve(action.program, checked.root, this.platform, this.env);
    if (!resolved.ok) return { ok: false, status: 409, error: resolved.error };

    const readiness = options.readiness ?? { kind: 'port' as const };
    const readyTimeoutMs = Math.min(MAX_READY_TIMEOUT_MS, Math.max(MIN_READY_TIMEOUT_MS, options.readyTimeoutMs ?? this.readyTimeoutMs));
    const id = `svc-${randomBytes(8).toString('hex')}`;
    const info: ServiceInfo = {
      id, projectId, actionId, kind: action.kind, label: action.label, display: action.display, service: action.service,
      state: action.service ? 'starting' : 'running', port, portConfirmed: false, url: null,
      readiness: readiness.kind, ready: false, readyAt: null,
      startedAt: this.now().toISOString(), endedAt: null, exitCode: null, message: null,
    };
    const entry: Entry = {
      info, child: null, chunks: [], bytes: 0, stopRequested: false, candidates: new Set(port === null ? [] : [port]), timer: null,
      readiness, readyTimeoutMs, logSeen: false, logTail: '', root: checked.root,
    };
    this.append(entry, `$ ${action.display}\n  in ${checked.root}\n\n`);
    this.entries.set(id, entry);
    this.trimEnded();
    this.launch(entry, resolved.launch, checked.root, port);
    return { ok: true, value: { ...entry.info } };
  }

  private launch(entry: Entry, launch: Launch, cwd: string, port: number | null): void {
    const env: Record<string, string | undefined> = { ...serviceEnvironment(this.env), NO_COLOR: '1' };
    if (port !== null && entry.info.service) {
      env['PORT'] = String(port);
      env['SERVER_PORT'] = String(port);
    }
    let child: ChildProcess;
    try {
      child = this.spawn(launch.file, launch.args, {
        cwd,
        env: env as NodeJS.ProcessEnv,
        stdio: ['ignore', 'pipe', 'pipe'],
        // Its own process group on macOS and Linux, so a stop reaches what it started.
        detached: this.platform !== 'win32',
        windowsHide: true,
        shell: false,
        ...(launch.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
      });
    } catch (error) {
      this.end(entry, 'failed', null, `It could not be started: ${(error as Error).message}`);
      return;
    }
    entry.child = child;
    const onData = (data: Buffer) => this.output(entry, data.toString('utf8'));
    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
    child.once('error', error => this.end(entry, 'failed', null, `It could not be started: ${error.message}`));
    child.once('exit', (code, signal) => this.exited(entry, code, signal));
    if (entry.info.service) this.watchReadiness(entry);
  }

  private output(entry: Entry, text: string): void {
    const clean = text.replace(ANSI, '');
    this.append(entry, clean);
    if (!entry.info.service) return;
    for (const port of announcedPorts(clean)) entry.candidates.add(port);
    if (entry.readiness.kind === 'log' && !entry.logSeen) {
      const seen = entry.logTail + clean;
      if (seen.includes(entry.readiness.text)) entry.logSeen = true;
      entry.logTail = seen.slice(-entry.readiness.text.length);
    }
  }

  private append(entry: Entry, text: string): void {
    entry.chunks.push(text);
    entry.bytes += Buffer.byteLength(text);
    while (entry.bytes > MAX_LOG_BYTES && entry.chunks.length > 1) entry.bytes -= Buffer.byteLength(entry.chunks.shift()!);
  }

  private watchReadiness(entry: Entry): void {
    const started = Date.now();
    // Read again after every await: a stop can arrive while a port is being probed.
    const watching = (): boolean => isLive(entry.info.state) && entry.info.state !== 'stopping';
    const markReady = () => {
      entry.info = { ...entry.info, ready: true, readyAt: this.now().toISOString(), state: entry.info.state === 'unhealthy' ? 'running' : entry.info.state, message: null };
    };
    const tick = async () => {
      entry.timer = null;
      if (!watching()) return;
      if (!entry.info.portConfirmed) {
        for (const port of entry.candidates) {
          if (await this.probe(port)) {
            if (!watching()) return;
            entry.info = { ...entry.info, state: 'running', port, portConfirmed: true, url: `http://localhost:${port}`, message: null };
            break;
          }
        }
      }
      if (!watching()) return;
      if (!entry.info.ready) {
        const readiness = entry.readiness;
        if (readiness.kind === 'port' && entry.info.portConfirmed) markReady();
        else if (readiness.kind === 'log' && entry.logSeen) markReady();
        else if (readiness.kind === 'http' && entry.info.portConfirmed && entry.info.port !== null && await this.httpProbe(entry.info.port, readiness.path)) {
          if (!watching()) return;
          markReady();
        }
      }
      // A log-ready worker may never open a port; anything else keeps looking for one.
      if (entry.info.ready && (entry.info.portConfirmed || entry.readiness.kind === 'log' || entry.readiness.kind === 'manual')) return;
      if (Date.now() - started > entry.readyTimeoutMs && !entry.info.ready && entry.info.message === null) {
        const why = entry.readiness.kind === 'manual' ? 'Waiting for you to confirm it is ready.'
          : entry.readiness.kind === 'http' && entry.info.portConfirmed ? `Port ${entry.info.port} answers, but ${entry.readiness.path} has not answered yet. Check its logs.`
            : entry.readiness.kind === 'log' ? `Its output has not shown "${entry.readiness.text}" yet. Check its logs.`
              : 'The process is running, but no port answered yet. Check its logs.';
        entry.info = { ...entry.info, state: entry.info.state === 'starting' ? 'unhealthy' : entry.info.state, message: why };
      }
      entry.timer = setTimeout(() => void tick(), this.pollMs);
      entry.timer.unref?.();
    };
    entry.timer = setTimeout(() => void tick(), this.pollMs);
    entry.timer.unref?.();
  }

  /** The person confirms a service with manual readiness is ready. Only for one Axio started. */
  confirmReady(id: string): ServiceResult<ServiceInfo> {
    const entry = this.entries.get(id);
    if (!entry) return { ok: false, status: 404, error: 'No such service.' };
    if (!isLive(entry.info.state) || entry.info.state === 'stopping') return { ok: false, status: 409, error: 'It is not running.' };
    if (!entry.info.ready) entry.info = { ...entry.info, ready: true, readyAt: this.now().toISOString(), message: null, state: entry.info.state === 'unhealthy' ? 'running' : entry.info.state };
    return { ok: true, value: { ...entry.info } };
  }

  private exited(entry: Entry, code: number | null, signal: NodeJS.Signals | null): void {
    if (entry.stopRequested) {
      this.end(entry, 'stopped', code, null);
    } else if (!entry.info.service) {
      this.end(entry, code === 0 ? 'finished' : 'failed', code, code === 0 ? null : `Exited with code ${code ?? signal}.`);
    } else {
      this.end(entry, 'failed', code, `The service exited on its own (${code === null ? `signal ${signal}` : `code ${code}`}). Check its logs.`);
    }
  }

  private end(entry: Entry, state: ServiceState, code: number | null, message: string | null): void {
    if (!isLive(entry.info.state)) return;
    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = null;
    entry.info = { ...entry.info, state, exitCode: code, endedAt: this.now().toISOString(), message, url: null, ready: false };
    // What it ran may have changed the working tree (a test writing a report, a build).
    forgetDisplayGitReads(entry.root);
    this.append(entry, `\n[${state}${code === null ? '' : `, exit code ${code}`}]\n`);
  }

  /** Stops a service Axio started: its whole process group. Nothing else is touched. */
  stop(id: string, now = false): ServiceResult<ServiceInfo> {
    const entry = this.entries.get(id);
    if (!entry) return { ok: false, status: 404, error: 'No such service.' };
    if (!isLive(entry.info.state)) return { ok: true, value: { ...entry.info } };
    entry.stopRequested = true;
    if (entry.timer) clearTimeout(entry.timer);
    entry.info = { ...entry.info, state: 'stopping' };
    if (entry.child) {
      if (now && entry.child.pid !== undefined) {
        // Axio is exiting: nothing may be left for a timer that will never fire.
        if (this.platform === 'win32') {
          const taskkill = win32.join(this.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'taskkill.exe');
          try { spawnSync(taskkill, ['/pid', String(entry.child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, timeout: 5000 }); } catch { /* already gone */ }
        } else {
          try { process.kill(-entry.child.pid, 'SIGKILL'); } catch { /* already gone */ }
        }
      } else {
        this.kill(entry.child);
      }
    } else {
      this.end(entry, 'stopped', null, null);
    }
    return { ok: true, value: { ...entry.info } };
  }

  async restart(id: string): Promise<ServiceResult<ServiceInfo>> {
    const entry = this.entries.get(id);
    if (!entry) return { ok: false, status: 404, error: 'No such service.' };
    const { projectId, actionId } = entry.info;
    if (isLive(entry.info.state)) {
      this.stop(id);
      const ended = await this.waitEnded(entry, 8000);
      if (!ended) return { ok: false, status: 409, error: 'It is still stopping. Try again in a moment.' };
    }
    // The same readiness it started with.
    return this.start(projectId, actionId, { readiness: entry.readiness, readyTimeoutMs: entry.readyTimeoutMs });
  }

  /** Waits until a service has ended (stopped, failed or finished), up to `timeoutMs`. */
  async waitStopped(id: string, timeoutMs: number): Promise<boolean> {
    const entry = this.entries.get(id);
    return entry ? this.waitEnded(entry, timeoutMs) : true;
  }

  private waitEnded(entry: Entry, timeoutMs: number): Promise<boolean> {
    return new Promise(resolve => {
      const started = Date.now();
      const check = () => {
        if (!isLive(entry.info.state)) return resolve(true);
        if (Date.now() - started > timeoutMs) return resolve(false);
        setTimeout(check, 100).unref?.();
      };
      check();
    });
  }

  /** Removes an ended entry and its logs from the list. */
  dismiss(id: string): boolean {
    const entry = this.entries.get(id);
    if (!entry || isLive(entry.info.state)) return false;
    return this.entries.delete(id);
  }

  private trimEnded(): void {
    const ended = [...this.entries.values()].filter(entry => !isLive(entry.info.state)).sort((a, b) => a.info.startedAt.localeCompare(b.info.startedAt));
    while (ended.length > MAX_ENDED) this.entries.delete(ended.shift()!.info.id);
  }

  /** When Axio stops: everything it started ends at once. */
  stopAll(): void {
    for (const entry of this.active()) this.stop(entry.info.id, true);
  }
}

export function isLive(state: ServiceState): boolean {
  return state === 'starting' || state === 'running' || state === 'unhealthy' || state === 'stopping';
}
