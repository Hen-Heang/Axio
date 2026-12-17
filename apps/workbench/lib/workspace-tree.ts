import type { SessionRecord, TaskRecord } from '@ax-harness/core';

/*
 * The sidebar's project tree: each registered project with its active and recently
 * finished tasks, and each task's most recent sessions. Everything here is derived
 * from the existing records; nothing is stored, and no status is invented. Pure, so
 * the API route and the unit tests share it, and free of server imports so client
 * components can use its types.
 */

export interface TreeSession {
  id: string;
  /** The template title, or a plain description when the session has no template. */
  label: string;
  provider: SessionRecord['provider'];
  implementation: boolean;
  status: SessionRecord['status'];
  turns: number;
  updatedAt: string;
}

export interface TreeTask {
  id: string;
  title: string;
  status: TaskRecord['status'];
  phase: string;
  /** The later of the task's own change and its newest session's change. */
  activeAt: string;
  sessions: TreeSession[];
  /** All of the task's sessions, including those left out of `sessions`. */
  sessionCount: number;
}

export interface TreeProject {
  id: string;
  name: string;
  /** The registered folder, for Copy path. */
  root?: string;
  activeAt: string | null;
  tasks: TreeTask[];
  openCount: number;
  /** All of the project's tasks, including those left out of `tasks`. */
  taskCount: number;
}

export interface TreeLimits {
  /** Open and blocked tasks shown per project. */
  active: number;
  /** Done and abandoned tasks shown per project, most recent first. */
  finished: number;
  /** Sessions shown per task, most recent first. */
  sessions: number;
}

export const TREE_LIMITS: TreeLimits = { active: 12, finished: 3, sessions: 5 };

const ACTIVE = new Set<TaskRecord['status']>(['open', 'blocked']);

function later(a: string, b: string | undefined): string {
  return b !== undefined && b > a ? b : a;
}

function sessionLabel(session: SessionRecord, titles: ReadonlyMap<string, string>): string {
  if (session.template) return titles.get(session.template.id) ?? session.template.id;
  return session.provider === 'manual' ? 'Manual session' : 'Claude Code session';
}

export function buildWorkspaceTree(
  projects: readonly { id: string; name: string; root?: string }[],
  tasks: readonly TaskRecord[],
  sessions: readonly SessionRecord[],
  templateTitles: ReadonlyMap<string, string> = new Map(),
  limits: TreeLimits = TREE_LIMITS,
): TreeProject[] {
  const byTask = new Map<string, SessionRecord[]>();
  for (const session of sessions) {
    const list = byTask.get(session.taskId);
    if (list) list.push(session);
    else byTask.set(session.taskId, [session]);
  }

  const treeTasks = new Map<string, TreeTask[]>();
  for (const task of tasks) {
    const own = (byTask.get(task.id) ?? []).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const node: TreeTask = {
      id: task.id,
      title: task.title,
      status: task.status,
      phase: task.phase,
      activeAt: later(task.updatedAt, own[0]?.updatedAt),
      sessions: own.slice(0, limits.sessions).map(session => ({
        id: session.id,
        label: sessionLabel(session, templateTitles),
        provider: session.provider,
        implementation: session.approval !== undefined,
        status: session.status,
        turns: session.turns.length,
        updatedAt: session.updatedAt,
      })),
      sessionCount: own.length,
    };
    const list = treeTasks.get(task.projectId);
    if (list) list.push(node);
    else treeTasks.set(task.projectId, [node]);
  }

  const tree = projects.map(project => {
    const all = (treeTasks.get(project.id) ?? []).sort((a, b) => b.activeAt.localeCompare(a.activeAt));
    const active = all.filter(task => ACTIVE.has(task.status));
    const finished = all.filter(task => !ACTIVE.has(task.status));
    return {
      id: project.id,
      name: project.name,
      ...(project.root ? { root: project.root } : {}),
      activeAt: all[0]?.activeAt ?? null,
      tasks: [...active.slice(0, limits.active), ...finished.slice(0, limits.finished)],
      openCount: active.length,
      taskCount: all.length,
    };
  });
  // Recently worked-on projects first; projects without tasks keep registration order.
  return tree
    .map((project, index) => ({ project, index }))
    .sort((a, b) => (b.project.activeAt ?? '').localeCompare(a.project.activeAt ?? '') || a.index - b.index)
    .map(({ project }) => project);
}

/** Keeps only what matches the filter; a matching project keeps all its shown tasks. */
export function filterTree(tree: TreeProject[], query: string): TreeProject[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return tree;
  const hit = (text: string) => text.toLowerCase().includes(needle);
  return tree.flatMap(project => {
    if (hit(project.name)) return [project];
    const tasks = project.tasks.flatMap(task => {
      if (hit(task.title)) return [task];
      const sessions = task.sessions.filter(session => hit(session.label));
      return sessions.length ? [{ ...task, sessions }] : [];
    });
    return tasks.length ? [{ ...project, tasks }] : [];
  });
}

export const SESSION_STATUS_LABEL: Record<SessionRecord['status'], string> = {
  running: 'Running',
  idle: 'Ready',
  failed: 'Failed',
  cancelled: 'Stopped',
};

/**
 * A manual session's record says `running` while its turn waits for the person to paste
 * the reply; nothing is executing, so it is not called running.
 */
export function sessionStatusLabel(session: Pick<TreeSession, 'provider' | 'status'>): string {
  return session.status === 'running' && session.provider === 'manual' ? 'Awaiting reply' : SESSION_STATUS_LABEL[session.status];
}

/** Whether a program is executing for this session right now. */
/**
 * A task opened from a TRD is titled with the TRD number first ("TRD-000000-101 Title").
 * The sidebar shows the title on one line and the number on the next, so tasks in one
 * project can be told apart. Only a leading document number is split off; nothing is
 * shortened or invented.
 */
export function splitTaskTitle(title: string): { id: string | null; name: string } {
  const match = /^([A-Z][A-Z0-9]{1,9}-\d{3,}(?:-\d{1,6})?)\s+(\S.*)$/.exec(title);
  return match ? { id: match[1]!, name: match[2]! } : { id: null, name: title };
}

export function isExecuting(session: Pick<TreeSession, 'provider' | 'status'>): boolean {
  return session.status === 'running' && session.provider !== 'manual';
}

export const TASK_STATUS_LABEL: Record<TaskRecord['status'], string> = {
  open: 'Open',
  blocked: 'Blocked',
  done: 'Done',
  abandoned: 'Abandoned',
};

/** The event a successful change sends, so views built from records can reload. */
export const RECORDS_CHANGED = 'axio:records-changed';
