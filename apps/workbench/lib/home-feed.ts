import { phaseTitle, type SessionRecord, type TaskRecord } from '@ax-harness/core';
import { sessionStatus, status, taskStatus, type Status } from '@/lib/session-status';
import { sessionStatusLabel } from '@/lib/workspace-tree';

/*
 * What Home lists besides Quick Start, derived from the records each time and never
 * stored: what waits for the person, and what they were working on. Every entry comes
 * from a record's own status or phase; nothing is guessed.
 */

export type AttentionKind = 'review' | 'awaiting-reply' | 'turn-failed' | 'blocked';

export interface FeedEntry {
  kind: AttentionKind | 'task' | 'conversation';
  /** What the entry says about the work, in a few words. */
  note: string;
  taskId: string;
  taskTitle: string;
  projectName: string;
  sessionId: string | null;
  /** The session's template title, when the entry is a session. */
  label: string | null;
  at: string;
  status: Status;
}

export interface HomeFeed {
  /** Things that wait for the person, most pressing first. */
  attention: FeedEntry[];
  /**
   * Continue working: one entry per open task, newest activity first. A task with a
   * conversation is its latest conversation; a task without one is the task itself.
   * Anything already in `attention` is left out, so nothing is listed twice.
   */
  continue: FeedEntry[];
  /** Open tasks in all, so the page can say whether View all shows more. */
  openCount: number;
}

export const ATTENTION_NOTE: Record<AttentionKind, string> = {
  review: 'Waiting for your review',
  'awaiting-reply': 'Awaiting your pasted reply',
  'turn-failed': 'Last turn failed',
  blocked: 'Blocked',
};

/** Approval first, then an unanswered question, then failures, then blocked work. */
export const ATTENTION_ORDER: readonly AttentionKind[] = ['review', 'awaiting-reply', 'turn-failed', 'blocked'];

const ACTIVE = new Set<TaskRecord['status']>(['open', 'blocked']);

export function homeFeed(
  projects: readonly { id: string; name: string }[],
  tasks: readonly TaskRecord[],
  sessions: readonly SessionRecord[],
  templateTitles: ReadonlyMap<string, string> = new Map(),
  limits = { attention: 8, continue: 5 },
): HomeFeed {
  const projectName = new Map(projects.map(project => [project.id, project.name]));
  const taskById = new Map(tasks.map(task => [task.id, task]));
  const newestFirst = [...sessions].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const latestByTask = new Map<string, SessionRecord>();
  for (const session of newestFirst) if (!latestByTask.has(session.taskId)) latestByTask.set(session.taskId, session);

  const sessionLabel = (session: SessionRecord) =>
    session.template ? templateTitles.get(session.template.id) ?? session.template.id : session.provider === 'manual' ? 'Manual session' : 'Claude Code session';

  const entry = (kind: FeedEntry['kind'], note: string, task: TaskRecord, session: SessionRecord | null, at: string, state: Status): FeedEntry => ({
    kind,
    note,
    taskId: task.id,
    taskTitle: task.title,
    projectName: projectName.get(task.projectId) ?? task.projectId,
    sessionId: session?.id ?? null,
    label: session ? sessionLabel(session) : null,
    at,
    status: state,
  });

  const attention: FeedEntry[] = [];
  for (const session of newestFirst) {
    const task = taskById.get(session.taskId);
    if (!task || !ACTIVE.has(task.status)) continue;
    if (session.provider === 'manual' && session.status === 'running') {
      attention.push(entry('awaiting-reply', ATTENTION_NOTE['awaiting-reply'], task, session, session.updatedAt, sessionStatus({ ...session, turns: session.turns })));
    } else if (session.status === 'failed' && latestByTask.get(task.id) === session) {
      // Only the task's latest session: an older failure that was followed up is history.
      attention.push(entry('turn-failed', ATTENTION_NOTE['turn-failed'], task, session, session.updatedAt, status('failed', ATTENTION_NOTE['turn-failed'])));
    }
  }
  for (const task of tasks) {
    if (task.status === 'blocked') attention.push(entry('blocked', ATTENTION_NOTE.blocked, task, null, task.updatedAt, taskStatus(task)));
    else if (task.status === 'open' && task.phase === 'human-approval') attention.push(entry('review', ATTENTION_NOTE.review, task, null, task.updatedAt, taskStatus(task)));
  }
  const rank = (item: FeedEntry) => ATTENTION_ORDER.indexOf(item.kind as AttentionKind);
  attention.sort((a, b) => rank(a) - rank(b) || b.at.localeCompare(a.at));
  const shownAttention = attention.slice(0, limits.attention);

  // Latest activity counts a session's turns as work on its task, as the sidebar tree does.
  const flaggedTasks = new Set(shownAttention.filter(item => item.sessionId === null).map(item => item.taskId));
  const flaggedSessions = new Set(shownAttention.flatMap(item => (item.sessionId ? [item.sessionId] : [])));
  const open = tasks.filter(task => ACTIVE.has(task.status));
  const items: FeedEntry[] = [];
  for (const task of open) {
    if (flaggedTasks.has(task.id)) continue;
    const latest = latestByTask.get(task.id);
    if (latest) {
      if (flaggedSessions.has(latest.id)) continue;
      const at = latest.updatedAt > task.updatedAt ? latest.updatedAt : task.updatedAt;
      items.push(entry('conversation', sessionStatusLabel(latest), task, latest, at, sessionStatus({ ...latest, turns: latest.turns })));
    } else {
      items.push(entry('task', phaseTitle(task.phase), task, null, task.updatedAt, taskStatus(task)));
    }
  }
  items.sort((a, b) => b.at.localeCompare(a.at));

  return { attention: shownAttention, continue: items.slice(0, limits.continue), openCount: open.length };
}
