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
 * The New session menu. Only the system shell is started from this menu. The others are
 * listed so the boundary is visible: the menu explains how to start one yourself in a
 * shell you opened. A command shown here is copied only when the person clicks Copy, and
 * Axio never types it. The one AI client Axio opens in a terminal is the person's own
 * Claude Code, and only from an approved implementation session in Personal mode
 * ("Build with Claude Code", lib/server/build-terminal.ts), never from this menu.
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
  { kind: 'shell', label: 'Terminal', launches: true, note: 'Your shell (PowerShell on Windows, $SHELL elsewhere) in the task’s project folder.' },
  { kind: 'claude', label: 'Claude Code', launches: false, command: 'claude', note: 'Axio does not start AI clients from this menu. Open a shell, then type the command yourself. In Personal mode, an approved implementation can open Claude Code for you with Build with Claude Code.' },
  { kind: 'codex', label: 'Codex CLI', launches: false, command: 'codex', note: 'Axio does not start AI clients from this menu. Open a shell, then type the command yourself.' },
  { kind: 'gemini', label: 'Gemini CLI', launches: false, command: 'gemini', note: 'Axio does not start AI clients from this menu. Open a shell, then type the command yourself.' },
];

/** The per-task limit the server enforces (MAX_PER_TASK in lib/server/terminals.ts; a test keeps them equal). */
export const TERMINALS_PER_TASK = 4;

/** The window event that tells the sidebar's Active sessions to reload. */
export const TERMINALS_CHANGED = 'ax-workbench:terminals-changed';

/*
 * Phase 4: counting, grouping and remembering sessions. Still nothing but what Axio
 * knows: a session is running or it is not. "Stopped" here means any session that is no
 * longer running (stopped by the person or exited by itself); it keeps its output, and its
 * slot, until it is closed.
 */

/** Where the workspace keeps its per-browser choices (see components/terminal-workspace.tsx). */
export const WS_PINS_KEY = 'ax-workbench-terminal-pins';
export const WS_MEMORY_KEY = 'ax-workbench-terminal-ws-memory';

export interface SessionCounts {
  running: number;
  stopped: number;
  /** Slots taken: a stopped session holds its slot until it is closed. */
  occupied: number;
}

export function sessionCounts(sessions: readonly Pick<SessionFacts, 'status'>[]): SessionCounts {
  const running = sessions.filter(item => item.status === 'running').length;
  return { running, stopped: sessions.length - running, occupied: sessions.length };
}

export interface ListedSession extends SessionFacts {
  id: string;
  taskId: string;
  title: string;
  taskTitle: string | null;
  projectId: string | null;
  projectName: string | null;
  createdAt: string;
  endedAt: string | null;
}

export interface TaskGroup<T> { taskId: string; taskTitle: string; sessions: T[] }
export interface ProjectGroup<T> { projectId: string | null; projectName: string; tasks: TaskGroup<T>[] }

/**
 * Running sessions by project, then task, each level in name order, pinned sessions
 * first within a task. A task or project that is no longer registered is shown under its
 * id rather than dropped: its terminal is still running and can be closed.
 */
export function groupRunning<T extends ListedSession>(sessions: readonly T[], pins: readonly string[] = []): ProjectGroup<T>[] {
  const projects = new Map<string, ProjectGroup<T>>();
  for (const session of sessions) {
    if (session.status !== 'running') continue;
    const projectKey = session.projectId ?? '';
    let project = projects.get(projectKey);
    if (!project) {
      project = { projectId: session.projectId, projectName: session.projectName ?? 'Unregistered project', tasks: [] };
      projects.set(projectKey, project);
    }
    let task = project.tasks.find(item => item.taskId === session.taskId);
    if (!task) {
      task = { taskId: session.taskId, taskTitle: session.taskTitle ?? session.taskId, sessions: [] };
      project.tasks.push(task);
    }
    task.sessions.push(session);
  }
  const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' });
  const groups = [...projects.values()].sort((a, b) => byName(a.projectName, b.projectName));
  for (const group of groups) {
    group.tasks.sort((a, b) => byName(a.taskTitle, b.taskTitle));
    for (const task of group.tasks) task.sessions = orderSessions(task.sessions, pins);
  }
  return groups;
}

/** Sessions that are no longer running, the most recently ended first. */
export function recentlyStopped<T extends ListedSession>(sessions: readonly T[]): T[] {
  return sessions
    .filter(item => item.status !== 'running')
    .sort((a, b) => (b.endedAt ?? b.createdAt).localeCompare(a.endedAt ?? a.createdAt));
}

/**
 * Where the sidebar's Terminal link goes: from a task page, that task's terminals; from a
 * project page, that project; elsewhere the workspace, which reopens the last task.
 */
export function terminalHref(pathname: string): string {
  const task = /^\/tasks\/([^/?#]+)/.exec(pathname);
  if (task) return `/terminals?task=${task[1]}`;
  const project = /^\/projects\/([^/?#]+)/.exec(pathname);
  if (project) return `/terminals?project=${project[1]}`;
  return '/terminals';
}

/** What the workspace remembers per task, in this browser: its layout and last session. */
export interface TaskMemory { layout?: WorkspaceLayout; term?: string; at: number }
export type WorkspaceMemory = Record<string, TaskMemory>;
const MEMORY_LIMIT = 50;

export function parseMemory(value: string | null | undefined): WorkspaceMemory {
  if (!value) return {};
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const memory: WorkspaceMemory = {};
    for (const [taskId, raw] of Object.entries(parsed as Record<string, unknown>)) {
      if (!raw || typeof raw !== 'object') continue;
      const entry = raw as Record<string, unknown>;
      const at = typeof entry['at'] === 'number' && Number.isFinite(entry['at']) ? entry['at'] : 0;
      const item: TaskMemory = { at };
      if (typeof entry['layout'] === 'string' && (WORKSPACE_LAYOUTS as readonly string[]).includes(entry['layout'])) item.layout = entry['layout'] as WorkspaceLayout;
      if (typeof entry['term'] === 'string' && /^term-[0-9a-f]{1,32}$/.test(entry['term'])) item.term = entry['term'];
      memory[taskId] = item;
    }
    return memory;
  } catch {
    return {};
  }
}

/** Records a change for one task and keeps only the most recent tasks. */
export function remember(memory: WorkspaceMemory, taskId: string, change: Partial<Omit<TaskMemory, 'at'>>, at: number): WorkspaceMemory {
  const next: WorkspaceMemory = { ...memory, [taskId]: { ...memory[taskId], ...change, at } };
  const kept = Object.entries(next).sort((a, b) => b[1].at - a[1].at).slice(0, MEMORY_LIMIT);
  return Object.fromEntries(kept);
}

/** Tasks most recently used in the workspace, newest first, only those that still exist. */
export function recentTasks(memory: WorkspaceMemory, known: ReadonlySet<string>, limit = 5): string[] {
  return Object.entries(memory)
    .filter(([taskId, item]) => known.has(taskId) && item.at > 0)
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, limit)
    .map(([taskId]) => taskId);
}

export type TaskNotice = 'task-unavailable' | 'project-unavailable' | null;

/**
 * Which task the workspace opens. An address that names a task wins; one naming a project
 * opens that project's most recently used task, or the project with no task chosen; with
 * neither, the last task used. A task or project that no longer exists falls back to the
 * last task and says so, rather than showing an empty page without a reason.
 */
export function resolveTask(input: {
  task: string | null;
  project: string | null;
  stored: string | null;
  tasks: readonly { id: string; projectId: string }[];
  projects: readonly { id: string }[];
  memory: WorkspaceMemory;
}): { taskId: string | null; projectId: string | null; notice: TaskNotice } {
  const taskOf = (id: string | null) => (id ? input.tasks.find(item => item.id === id) ?? null : null);
  const fallback = taskOf(input.stored);
  if (input.task) {
    const named = taskOf(input.task);
    if (named) return { taskId: named.id, projectId: named.projectId, notice: null };
    return { taskId: fallback?.id ?? null, projectId: fallback?.projectId ?? null, notice: 'task-unavailable' };
  }
  if (input.project) {
    if (!input.projects.some(item => item.id === input.project)) {
      return { taskId: fallback?.id ?? null, projectId: fallback?.projectId ?? null, notice: 'project-unavailable' };
    }
    const own = new Set(input.tasks.filter(item => item.projectId === input.project).map(item => item.id));
    const [recent] = recentTasks(input.memory, own, 1);
    return { taskId: recent ?? null, projectId: input.project, notice: null };
  }
  return { taskId: fallback?.id ?? null, projectId: fallback?.projectId ?? null, notice: null };
}
