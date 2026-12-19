'use client';

import { useCallback, useEffect, useState } from 'react';
import type { AttachTerminal, TerminalSink } from '@/components/terminal-view';
import { preview } from '@/lib/client/api';
import { TERMINALS_CHANGED, type Connection } from '@/lib/terminal-session';

/*
 * One task's terminals in a page: the task's one event stream, the list it keeps in
 * step, and the actions (start, stop, rename, close). Used by the terminal panel under
 * the conversation and by the Terminal workspace, so both behave the same.
 *
 * The stream is server-sent events, as before: a page holds one connection per task
 * however many terminals it shows. On every (re)connection the server sends the task's
 * terminals and what each printed so far, which is how a refreshed page returns to a
 * running shell.
 */

/** Output kept per terminal in the page, like the server's, to redraw a screen that mounts. */
const KEPT_CHARS = 512 * 1024;

interface Kept { chunks: string[]; size: number; exit?: number | null; stopped?: boolean }

/**
 * Routes stream messages to screens. It keeps each terminal's output since its last
 * redraw, so a screen that mounts late, or mounts again (the list can briefly lose a
 * terminal when a snapshot crosses its creation), always starts complete.
 */
export class TerminalRouter {
  private readonly sinks = new Map<string, TerminalSink>();
  private readonly kept = new Map<string, Kept>();

  replay(id: string, data: string): void {
    this.kept.set(id, { chunks: [data], size: data.length });
    this.sinks.get(id)?.replay(data);
  }

  output(id: string, data: string): void {
    const kept = this.kept.get(id) ?? { chunks: [], size: 0 };
    kept.chunks.push(data);
    kept.size += data.length;
    while (kept.size > KEPT_CHARS && kept.chunks.length > 1) kept.size -= kept.chunks.shift()!.length;
    this.kept.set(id, kept);
    this.sinks.get(id)?.output(data);
  }

  exit(id: string, code: number | null, stopped = false): void {
    const kept = this.kept.get(id) ?? { chunks: [], size: 0 };
    kept.exit = code;
    kept.stopped = stopped;
    this.kept.set(id, kept);
    this.sinks.get(id)?.exit(code, stopped);
  }

  attach: AttachTerminal = (id, sink) => {
    this.sinks.set(id, sink);
    const kept = this.kept.get(id);
    if (kept) {
      sink.replay(kept.chunks.join(''));
      if (kept.exit !== undefined) sink.exit(kept.exit, kept.stopped ?? false);
    }
    return () => {
      if (this.sinks.get(id) === sink) this.sinks.delete(id);
    };
  };

  forget(id: string): void {
    this.kept.delete(id);
  }
}

export interface TerminalSummary {
  id: string;
  taskId: string;
  /** `build`: the person's own Claude Code after an approved implementation (Personal only). */
  kind?: 'shell' | 'build';
  title: string;
  cwd: string;
  status: 'running' | 'exited';
  exitCode: number | null;
  stopped: boolean;
  createdAt: string;
}

/** Tells the sidebar (and any other list of sessions) to reload. */
export function announceTerminals(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(TERMINALS_CHANGED));
}

const gone = (error: string) => /No such terminal/.test(error);

/** Asks the task's terminal panel to show and focus one terminal. */
export const FOCUS_TERMINAL = 'ax-workbench:focus-terminal';

/**
 * Build in a terminal (Personal only): opens the person's own Claude Code for the task,
 * after an approved implementation session. The request names the task and a size only;
 * the server renders the prompt and chooses the program, folder and environment. On
 * success the task's terminal panel is asked to show and focus the new terminal.
 */
export async function startBuildTerminal(taskId: string, size: { cols: number; rows: number } = { cols: 100, rows: 24 }): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const reply = await preview<{ terminal: TerminalSummary }>('/api/terminals/claude-build', { taskId, ...size });
  if (!reply.ok) return { ok: false, error: reply.error };
  announceTerminals();
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(FOCUS_TERMINAL, { detail: { taskId, id: reply.data.terminal.id } }));
  return { ok: true, id: reply.data.terminal.id };
}

export function useTaskTerminals(taskId: string | null) {
  const [list, setList] = useState<TerminalSummary[]>([]);
  const [connection, setConnection] = useState<Connection>('connecting');
  const [starting, setStarting] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [router, setRouter] = useState(() => new TerminalRouter());
  const [routerTask, setRouterTask] = useState(taskId);
  // A different task starts from nothing: its own list, screens and kept output.
  if (routerTask !== taskId) {
    setRouterTask(taskId);
    setRouter(new TerminalRouter());
    setList([]);
    setConnection('connecting');
    setError(null);
  }

  useEffect(() => {
    if (!taskId) return;
    const routes = router;
    const source = new EventSource(`/api/terminals/events?taskId=${encodeURIComponent(taskId)}`);
    const read = <T,>(event: Event) => JSON.parse((event as MessageEvent<string>).data) as T;
    // EventSource reconnects by itself; until it does, what the server holds is unknown.
    source.onerror = () => setConnection('lost');
    // Sent first on every (re)connection: the task's terminals as they are now.
    source.addEventListener('terminals', event => {
      setList(read<TerminalSummary[]>(event));
      setConnection('open');
    });
    source.addEventListener('replay', event => {
      const { id, data } = read<{ id: string; data: string }>(event);
      routes.replay(id, data);
    });
    source.addEventListener('output', event => {
      const { id, data } = read<{ id: string; data: string }>(event);
      routes.output(id, data);
    });
    source.addEventListener('exit', event => {
      const { id, exitCode, stopped } = read<{ id: string; exitCode: number | null; stopped?: boolean }>(event);
      routes.exit(id, exitCode, stopped === true);
      setList(current => current.map(item => (item.id === id ? { ...item, status: 'exited', exitCode, stopped: stopped === true } : item)));
      announceTerminals();
    });
    source.addEventListener('opened', event => {
      const terminal = read<TerminalSummary>(event);
      setList(current => (current.some(item => item.id === terminal.id) ? current : [...current, terminal]));
      announceTerminals();
    });
    source.addEventListener('renamed', event => {
      const { id, title } = read<{ id: string; title: string }>(event);
      setList(current => current.map(item => (item.id === id ? { ...item, title } : item)));
      announceTerminals();
    });
    source.addEventListener('closed', event => {
      const { id } = read<{ id: string }>(event);
      routes.forget(id);
      setList(current => current.filter(item => item.id !== id));
      announceTerminals();
    });
    return () => source.close();
  }, [taskId, router]);

  /** Starts the person's shell for the task. Returns the new terminal's id, or null. */
  const create = useCallback(async (size: { cols: number; rows: number } = { cols: 100, rows: 24 }): Promise<string | null> => {
    if (!taskId) return null;
    setStarting(count => count + 1);
    setError(null);
    const reply = await preview<{ terminal: TerminalSummary }>('/api/terminals', { taskId, ...size });
    setStarting(count => count - 1);
    if (!reply.ok) {
      setError(reply.error);
      return null;
    }
    // The stream may have announced it already.
    setList(current => (current.some(item => item.id === reply.data.terminal.id) ? current : [...current, reply.data.terminal]));
    announceTerminals();
    return reply.data.terminal.id;
  }, [taskId]);

  /** Ends the process tree and keeps the output on screen. */
  const stop = useCallback(async (id: string) => {
    setError(null);
    const reply = await preview<{ terminal: TerminalSummary }>(`/api/terminals/${id}/stop`, {});
    if (!reply.ok) {
      if (!gone(reply.error)) setError(reply.error);
      return;
    }
    setList(current => current.map(item => (item.id === id ? { ...item, ...reply.data.terminal } : item)));
    announceTerminals();
  }, []);

  /** Ends the process tree and forgets the terminal. */
  const close = useCallback(async (id: string) => {
    setError(null);
    const reply = await preview<null>(`/api/terminals/${id}/close`, {});
    // Gone already counts as closed.
    if (!reply.ok && !gone(reply.error)) {
      setError(reply.error);
      return;
    }
    router.forget(id);
    setList(current => current.filter(item => item.id !== id));
    announceTerminals();
  }, [router]);

  const rename = useCallback(async (id: string, title: string): Promise<boolean> => {
    setError(null);
    const reply = await preview<{ terminal: TerminalSummary }>(`/api/terminals/${id}/rename`, { title });
    if (!reply.ok) {
      setError(reply.error);
      return false;
    }
    setList(current => current.map(item => (item.id === id ? { ...item, title: reply.data.terminal.title } : item)));
    announceTerminals();
    return true;
  }, []);

  return { list, connection, starting, error, setError, router, create, stop, close, rename };
}
