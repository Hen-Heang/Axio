import { spawn, type ChildProcess } from 'node:child_process';
import { join } from 'node:path';

/**
 * Runs one AI client process for one turn.
 *
 * The executable and argument vector are decided by the provider, never by a
 * request: no shell is involved, so nothing in a prompt can become a command. The
 * prompt itself is written to standard input. Output is read line by line, bounded
 * in total, and the run ends on exit, cancellation, timeout or overflow. Ending a
 * run early kills the whole process tree, because a client may start its own
 * children.
 */

export interface ProcessSpec {
  file: string;
  args: readonly string[];
  cwd: string;
  env: Record<string, string | undefined>;
  stdin: string;
  timeoutMs: number;
  maxOutputBytes: number;
  onLine: (line: string) => void;
}

export type ProcessEnd =
  | { reason: 'exit'; exitCode: number | null; stderr: string }
  | { reason: 'cancelled' | 'timeout' | 'overflow'; exitCode: number | null; stderr: string }
  | { reason: 'spawn-error'; exitCode: null; stderr: string; message: string };

export interface RunningProcess {
  done: Promise<ProcessEnd>;
  cancel(): void;
}

const STDERR_TAIL = 8 * 1024;

/**
 * Environment for a client process. The workbench's own secret is never passed on,
 * and neither are API keys: a session must run on the person's own client login,
 * not silently bill an API account the person may also have configured.
 */
export const WITHHELD_ENVIRONMENT = [
  'AX_WORKBENCH_TOKEN',
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'OPENAI_API_KEY',
] as const;

export type Environment = Readonly<Record<string, string | undefined>>;

export function clientEnvironment(source: Environment = process.env): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...source };
  for (const name of Object.keys(env)) {
    if ((WITHHELD_ENVIRONMENT as readonly string[]).includes(name.toUpperCase())) delete env[name];
  }
  return env;
}

export function killTree(child: ChildProcess): void {
  if (child.pid === undefined || child.exitCode !== null) return;
  if (process.platform === 'win32') {
    const taskkill = join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'taskkill.exe');
    const killer = spawn(taskkill, ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    killer.on('error', () => child.kill());
  } else {
    try {
      // The child leads its own process group (detached), so this reaches its children too.
      process.kill(-child.pid, 'SIGTERM');
      setTimeout(() => {
        try { process.kill(-child.pid!, 'SIGKILL'); } catch { /* already gone */ }
      }, 3000).unref();
    } catch {
      child.kill('SIGKILL');
    }
  }
}

export function runProcess(spec: ProcessSpec): RunningProcess {
  let ending: 'cancelled' | 'timeout' | 'overflow' | null = null;
  let child: ChildProcess;
  let resolveDone!: (end: ProcessEnd) => void;
  const done = new Promise<ProcessEnd>(resolve => { resolveDone = resolve; });

  try {
    child = spawn(spec.file, [...spec.args], {
      cwd: spec.cwd,
      env: spec.env as NodeJS.ProcessEnv,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      shell: false,
      detached: process.platform !== 'win32',
    });
  } catch (error) {
    resolveDone({ reason: 'spawn-error', exitCode: null, stderr: '', message: (error as Error).message });
    return { done, cancel: () => undefined };
  }

  let received = 0;
  let pending = '';
  let stderr = '';
  let settled = false;
  const finish = (end: ProcessEnd) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    resolveDone(end);
  };
  const stop = (why: 'cancelled' | 'timeout' | 'overflow') => {
    if (ending || settled) return;
    ending = why;
    killTree(child);
  };
  const timer = setTimeout(() => stop('timeout'), spec.timeoutMs);
  timer.unref();

  child.stdout!.setEncoding('utf8');
  child.stdout!.on('data', (chunk: string) => {
    if (ending) return;
    received += Buffer.byteLength(chunk);
    if (received > spec.maxOutputBytes) {
      stop('overflow');
      return;
    }
    pending += chunk;
    let newline = pending.indexOf('\n');
    while (newline !== -1) {
      const line = pending.slice(0, newline).replace(/\r$/, '');
      pending = pending.slice(newline + 1);
      if (line.trim() !== '') spec.onLine(line);
      newline = pending.indexOf('\n');
    }
  });
  child.stderr!.setEncoding('utf8');
  child.stderr!.on('data', (chunk: string) => {
    stderr = (stderr + chunk).slice(-STDERR_TAIL);
  });

  child.on('error', error => {
    finish({ reason: 'spawn-error', exitCode: null, stderr, message: error.message });
  });
  child.on('close', code => {
    if (!ending && pending.trim() !== '') spec.onLine(pending.replace(/\r$/, ''));
    finish(ending ? { reason: ending, exitCode: code, stderr } : { reason: 'exit', exitCode: code, stderr });
  });

  child.stdin!.on('error', () => { /* the client may exit before reading everything */ });
  child.stdin!.end(spec.stdin, 'utf8');

  return { done, cancel: () => stop('cancelled') };
}
