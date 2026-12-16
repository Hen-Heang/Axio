/*
 * Pure rules for terminal sessions, shared by the task's terminal panel, the Terminal
 * workspace, the sidebar and the unit tests: what state a session is in, how it is
 * labelled, which sessions a layout shows, and the keys that move between them.
 *
 * A state is only ever what Axio knows: whether the shell process is running, has
 * exited (and with what code, or because the person stopped it), is being started, could
 * not be started, or is unknown because the page lost its connection. Nothing here
 * reads terminal output, so there is no "working", "waiting for input" or "completed":
 * an idle prompt or a zero exit code says nothing about whether a task was done.
 */

export type SessionState = 'starting' | 'running' | 'exited' | 'error' | 'disconnected';

/** The page's event stream for a task: not yet open, open, or lost and retrying. */
export type Connection = 'connecting' | 'open' | 'lost';

export interface SessionFacts {
  status: 'running' | 'exited';
  exitCode: number | null;
  stopped: boolean;
}

/** A known session's state. While the stream is lost the server's answer is unknown. */
export function sessionState(session: SessionFacts, connection: Connection): SessionState {
  if (connection === 'lost') return 'disconnected';
  return session.status === 'running' ? 'running' : 'exited';
}

/** Short text for a state; colour alone never carries it. */
export function stateLabel(state: SessionState, session?: Pick<SessionFacts, 'exitCode' | 'stopped'>): string {
  switch (state) {
    case 'starting': return 'Starting';
    case 'running': return 'Running';
    case 'error': return 'Error';
    case 'disconnected': return 'Disconnected';
    case 'exited':
      if (session?.stopped) return 'Exited · stopped';
      return typeof session?.exitCode === 'number' ? `Exited · code ${session.exitCode}` : 'Exited';
  }
}

/** Dot classes per state, for the status indicator beside the label. */
export const STATE_DOT: Record<SessionState, string> = {
  starting: 'border border-primary motion-safe:animate-pulse',
  running: 'bg-success',
  exited: 'bg-muted-foreground/60',
  error: 'bg-destructive',
  disconnected: 'border border-warning',
};

/*
 * Layouts of the Terminal workspace. None of them starts anything: a panel without a
 * session shows a button, and a shell starts only when it is clicked.
 */
export const WORKSPACE_LAYOUTS = ['single', 'columns', 'rows', 'main', 'grid'] as const;
export type WorkspaceLayout = (typeof WORKSPACE_LAYOUTS)[number];
export const DEFAULT_LAYOUT: WorkspaceLayout = 'single';

export const LAYOUT_LABEL: Record<WorkspaceLayout, string> = {
  single: 'Single',
  columns: 'Side by side',
  rows: 'Stacked',
  main: 'Main and side',
  grid: 'Grid',
};

export function parseLayout(value: string | null | undefined): WorkspaceLayout {
  return (WORKSPACE_LAYOUTS as readonly string[]).includes(value ?? '') ? value as WorkspaceLayout : DEFAULT_LAYOUT;
}

/** The size of the first panel in a two-part layout, as a percentage. */
export const RATIO = { min: 20, max: 80, fallback: 50, step: 5 } as const;

export function parseRatio(value: string | null | undefined): number {
  const number = Number(value);
  if (value === null || value === undefined || value === '' || !Number.isFinite(number)) return RATIO.fallback;
  return clampRatio(number);
}

export function clampRatio(value: number): number {
  return Math.min(RATIO.max, Math.max(RATIO.min, Math.round(value)));
}

/** Pinned ids from a stored preference; anything malformed is ignored. */
export function parsePins(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string').slice(0, 100) : [];
  } catch {
    return [];
  }
}

/** Pinned sessions first, each group in the order the sessions were opened. */
export function orderSessions<T extends { id: string }>(sessions: readonly T[], pins: readonly string[]): T[] {
  const pinned = new Set(pins);
  return [...sessions.filter(item => pinned.has(item.id)), ...sessions.filter(item => !pinned.has(item.id))];
}

/**
 * Which sessions a layout shows, in panel order, and how many panels it has. Panels
 * beyond the sessions are empty: they offer to start a shell and start none by
 * themselves.
 *
 * - single: the active session.
 * - columns, rows: the active session and the one after it.
 * - main: the active session large, every other one beside it.
 * - grid: up to four, in order.
 */
export function layoutPanels(ordered: readonly string[], active: string | null, layout: WorkspaceLayout): { shown: string[]; panels: number } {
  const index = Math.max(0, active ? ordered.indexOf(active) : 0);
  const current = ordered[index];
  if (!current) return { shown: [], panels: layout === 'single' || layout === 'main' ? 1 : layout === 'grid' ? 4 : 2 };
  switch (layout) {
    case 'single':
      return { shown: [current], panels: 1 };
    case 'columns':
    case 'rows': {
      const next = ordered.length > 1 ? ordered[(index + 1) % ordered.length]! : null;
      return { shown: next ? [current, next] : [current], panels: 2 };
    }
    case 'main':
      return { shown: [current, ...ordered.filter(id => id !== current)], panels: Math.max(1, ordered.length) };
    case 'grid':
      return { shown: ordered.slice(0, 4), panels: 4 };
  }
}

/**
 * Alt+1 to Alt+4 focus the first to fourth session of the workspace, by physical key so
 * any keyboard layout behaves the same. Chords with Ctrl (AltGr on Windows), Shift or
 * Meta are left to the shell. Returns the index, or null.
 */
export function sessionShortcut(key: { code: string; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): number | null {
  if (!key.altKey || key.ctrlKey || key.metaKey || key.shiftKey) return null;
  const match = /^Digit([1-4])$/.exec(key.code);
  return match ? Number(match[1]) - 1 : null;
}

/*
 * The New session menu. Only the system shell is started by Axio. The others are listed
 * so the boundary is visible: AGENTS.md says the workbench never starts an AI client in
 * a terminal, so for them the menu explains how to start one yourself in a shell you
 * opened. A command shown here is copied only when the person clicks Copy, and Axio
 * never types it.
 */
export type SessionKind = 'shell' | 'claude' | 'codex' | 'gemini';

export interface SessionKindInfo {
  kind: SessionKind;
  label: string;
  /** True only for what Axio itself starts. */
  launches: boolean;
  /** For the others: what to type in a shell you opened. */
  command?: string;
  note: string;
}

export const SESSION_KINDS: readonly SessionKindInfo[] = [
  { kind: 'shell', label: 'System shell', launches: true, note: 'PowerShell on Windows, your $SHELL elsewhere, in the task’s project folder.' },
  { kind: 'claude', label: 'Claude Code', launches: false, command: 'claude', note: 'Axio does not start AI clients in a terminal. Open a shell, then type the command yourself.' },
  { kind: 'codex', label: 'Codex CLI', launches: false, command: 'codex', note: 'Axio does not start AI clients in a terminal. Open a shell, then type the command yourself.' },
  { kind: 'gemini', label: 'Gemini CLI', launches: false, command: 'gemini', note: 'Axio does not start AI clients in a terminal. Open a shell, then type the command yourself.' },
];

/** The per-task limit the server enforces (MAX_PER_TASK in lib/server/terminals.ts; a test keeps them equal). */
export const TERMINALS_PER_TASK = 4;

/** The window event that tells the sidebar's Active sessions to reload. */
export const TERMINALS_CHANGED = 'ax-workbench:terminals-changed';
