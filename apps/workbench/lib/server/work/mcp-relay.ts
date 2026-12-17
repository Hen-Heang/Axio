import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { clientEnvironment, killTree } from '../providers/process';
import { ProviderError } from './external-task';

/**
 * A minimal MCP client for one approved server: WE-ADP's `developer` MCP, reached
 * through the same `mcp-remote` relay the person's Claude Code already uses.
 *
 * Boundary (AGENTS.md, decision of 2026-12-17):
 * - Off until the person switches it on in Settings → Connections and enters the
 *   endpoint. The endpoint lives in Axio's data home, never in the repository.
 * - The program is fixed: this Node executable running npm's own `npx-cli.js` with
 *   `-y mcp-remote@<pinned> <endpoint>`. No shell, no request-supplied argument other
 *   than the validated endpoint, and the workbench token and API keys withheld.
 * - Only the read tools in READ_TOOLS can be called. `update_trd_status` and every
 *   other tool are refused by name before anything is sent.
 * - Axio never reads a credential: authorization is whatever mcp-remote already holds
 *   for this endpoint. When it is missing, the person authorizes once in their own
 *   Claude Code (`/mcp`), and Axio reports `auth-required` until then.
 * - The relay's stderr can contain authorization URLs, so it is never shown, logged
 *   or returned. Only a classification (auth needed / not reachable) leaves here.
 * - One relay at a time; it stops after IDLE_MS without a call and when Axio stops.
 */

export const MCP_REMOTE_PACKAGE = 'mcp-remote@0.1.37';
export const READ_TOOLS = ['list_my_trds', 'get_trd', 'get_trd_review'] as const;
export type ReadTool = (typeof READ_TOOLS)[number];

const PROTOCOL_VERSION = '2025-06-18';
const START_TIMEOUT_MS = 90_000;
const CALL_TIMEOUT_MS = 30_000;
const IDLE_MS = 3 * 60_000;
const MAX_LINE_BYTES = 4 * 1024 * 1024;
const STDERR_TAIL = 4096;

function isPrivateIPv4(host: string): boolean {
  const parts = host.split('.').map(Number);
  if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b] = parts as [number, number, number, number];
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/**
 * The endpoint is the only value that reaches the relay's argument vector, so it is
 * held to a narrow shape: http(s), a host name or IPv4 address, an optional port and a
 * plain path. No credentials, query or fragment. Plain http is accepted only for a
 * private or loopback IPv4 address, which is how an internal server is reached.
 */
export function validEndpoint(value: unknown): { ok: true; url: string; http: boolean } | { ok: false; error: string } {
  if (typeof value !== 'string' || value.length > 300) return { ok: false, error: 'Enter the MCP endpoint URL.' };
  const match = /^(https?):\/\/([A-Za-z0-9.-]{1,253})(?::(\d{1,5}))?(\/[A-Za-z0-9._~/-]*)?$/.exec(value.trim());
  if (!match) return { ok: false, error: 'Use a plain URL such as https://host/mcp, without credentials or a query.' };
  const [, scheme, host] = match as unknown as [string, string, string];
  if (scheme === 'http' && !isPrivateIPv4(host)) return { ok: false, error: 'Plain http is accepted only for a private or loopback IPv4 address. Use https.' };
  return { ok: true, url: value.trim(), http: scheme === 'http' };
}

/** npm's npx entry point next to this Node, so the relay starts without a shell. */
export function npxCli(execPath: string = process.execPath): string | null {
  const base = dirname(execPath);
  for (const candidate of [join(base, 'node_modules', 'npm', 'bin', 'npx-cli.js'), join(base, '..', 'lib', 'node_modules', 'npm', 'bin', 'npx-cli.js')]) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

export function relayArguments(cli: string, endpoint: { url: string; http: boolean }): string[] {
  return [cli, '-y', MCP_REMOTE_PACKAGE, endpoint.url, ...(endpoint.http ? ['--allow-http'] : [])];
}

/** The one gate every call goes through. */
export function assertReadTool(name: string): asserts name is ReadTool {
  if (!(READ_TOOLS as readonly string[]).includes(name)) {
    throw new ProviderError('missing-capability', `Axio does not call ${name}: only read tools are allowed.`);
  }
}

function classify(stderr: string): ProviderError {
  if (/authori[sz]|oauth|401|unauthori[sz]ed|token/i.test(stderr)) {
    return new ProviderError('auth-required', 'WE-ADP needs authorization. Open Claude Code, run /mcp and authorize the developer server once, then test again.');
  }
  if (/ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EHOSTUNREACH|ENETUNREACH|fetch failed/i.test(stderr)) {
    return new ProviderError('unavailable', 'The WE-ADP server is not reachable from this computer (company network or VPN?).');
  }
  return new ProviderError('unavailable', 'The WE-ADP relay stopped before answering.');
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

export interface RelayOptions {
  endpoint: { url: string; http: boolean };
  /** For tests: the program and arguments to run instead of the real relay. */
  command?: { file: string; args: string[] };
  /** For tests: shorter limits. */
  timeouts?: { startMs: number; callMs: number };
}

export class McpRelay {
  private child: ChildProcess | null = null;
  private starting: Promise<string[]> | null = null;
  private tools: string[] = [];
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private buffer = '';
  private stderr = '';
  private idle: NodeJS.Timeout | null = null;

  constructor(private readonly options: RelayOptions) {}

  get running(): boolean {
    return this.child !== null;
  }

  /** Starts the relay if needed and returns the tool names the server offers. */
  async connect(): Promise<string[]> {
    if (this.child && !this.starting) return this.tools;
    this.starting ??= this.start().finally(() => { this.starting = null; });
    return this.starting;
  }

  private async start(): Promise<string[]> {
    const command = this.options.command ?? (() => {
      const cli = npxCli();
      if (!cli) throw new ProviderError('unavailable', 'npm\'s npx was not found next to this Node installation.');
      return { file: process.execPath, args: relayArguments(cli, this.options.endpoint) };
    })();
    let child: ChildProcess;
    try {
      child = spawn(command.file, command.args, {
        env: clientEnvironment() as NodeJS.ProcessEnv,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        shell: false,
        detached: process.platform !== 'win32',
      });
    } catch {
      throw new ProviderError('unavailable', 'The WE-ADP relay could not be started.');
    }
    this.child = child;
    this.buffer = '';
    this.stderr = '';
    child.stdout!.setEncoding('utf8');
    child.stdout!.on('data', (chunk: string) => this.receive(chunk));
    child.stderr!.setEncoding('utf8');
    child.stderr!.on('data', (chunk: string) => { this.stderr = (this.stderr + chunk).slice(-STDERR_TAIL); });
    child.stdin!.on('error', () => { /* the relay may exit first */ });
    child.on('error', () => this.fail(new ProviderError('unavailable', 'The WE-ADP relay could not be started.')));
    child.on('close', () => {
      if (this.child === child) {
        this.child = null;
        this.tools = [];
      }
      this.fail(classify(this.stderr));
    });

    try {
      await this.request('initialize', {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: 'axio', version: '0.4.0' },
      }, this.options.timeouts?.startMs ?? START_TIMEOUT_MS);
      this.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
      const listed = await this.request('tools/list', {}, this.options.timeouts?.callMs ?? CALL_TIMEOUT_MS) as { tools?: { name?: unknown }[] };
      this.tools = (listed.tools ?? []).map(tool => tool.name).filter((name): name is string => typeof name === 'string');
      this.touch();
      return this.tools;
    } catch (error) {
      this.close();
      throw error;
    }
  }

  /** Calls one allowlisted read tool. The result is returned as the server sent it. */
  async call(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
    assertReadTool(name);
    const tools = await this.connect();
    if (!tools.includes(name)) throw new ProviderError('missing-capability', `The WE-ADP server does not offer ${name}.`);
    this.touch();
    return this.request('tools/call', { name, arguments: args }, this.options.timeouts?.callMs ?? CALL_TIMEOUT_MS, signal);
  }

  close(): void {
    if (this.idle) clearTimeout(this.idle);
    this.idle = null;
    const child = this.child;
    this.child = null;
    this.tools = [];
    if (child) killTree(child);
    this.fail(new ProviderError('unavailable', 'The WE-ADP relay was stopped.'));
  }

  private touch(): void {
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => this.close(), IDLE_MS);
    this.idle.unref();
  }

  private send(message: unknown): void {
    this.child?.stdin?.write(`${JSON.stringify(message)}\n`, 'utf8');
  }

  private request(method: string, params: unknown, timeoutMs: number, signal?: AbortSignal): Promise<unknown> {
    if (!this.child) return Promise.reject(new ProviderError('unavailable', 'The WE-ADP relay is not running.'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(method === 'initialize' && /authori[sz]|oauth/i.test(this.stderr)
          ? classify(this.stderr)
          : new ProviderError('timeout', 'WE-ADP did not answer in time.'));
      }, timeoutMs);
      timer.unref();
      this.pending.set(id, { resolve, reject, timer });
      signal?.addEventListener('abort', () => {
        const entry = this.pending.get(id);
        if (!entry) return;
        clearTimeout(entry.timer);
        this.pending.delete(id);
        entry.reject(new ProviderError('timeout', 'The request was cancelled.'));
      }, { once: true });
      this.send({ jsonrpc: '2.0', id, method, params });
    });
  }

  private receive(chunk: string): void {
    this.buffer += chunk;
    if (Buffer.byteLength(this.buffer) > MAX_LINE_BYTES) {
      this.buffer = '';
      this.fail(new ProviderError('invalid-response', 'WE-ADP sent a response larger than Axio accepts.'));
      return;
    }
    let newline = this.buffer.indexOf('\n');
    while (newline !== -1) {
      const line = this.buffer.slice(0, newline).trim();
      this.buffer = this.buffer.slice(newline + 1);
      newline = this.buffer.indexOf('\n');
      if (!line) continue;
      let message: { id?: unknown; result?: unknown; error?: { message?: unknown } };
      try {
        message = JSON.parse(line);
      } catch {
        continue; // a relay may print non-protocol lines; they are ignored, never shown
      }
      if (typeof message.id !== 'number') continue;
      const entry = this.pending.get(message.id);
      if (!entry) continue;
      clearTimeout(entry.timer);
      this.pending.delete(message.id);
      if (message.error) entry.reject(new ProviderError('unavailable', 'WE-ADP refused the request.'));
      else entry.resolve(message.result);
    }
  }

  private fail(error: Error): void {
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(error);
      this.pending.delete(id);
    }
  }
}
