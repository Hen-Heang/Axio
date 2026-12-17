import { NextResponse } from 'next/server';
import { inMode, modeFromCookieHeader, type Mode } from '@/lib/mode';
import { store, terminals, work } from '../context';
import { pageMode } from './mode';

/** A filter keeping only records of projects that belong to the mode. */
export async function modeFilter(mode: Mode): Promise<(projectId: string) => boolean> {
  const workProjects = await work().workProjects();
  return projectId => inMode(projectId, mode, workProjects);
}

export async function pageFilter(): Promise<{ mode: Mode; keep: (projectId: string) => boolean }> {
  const mode = await pageMode();
  return { mode, keep: await modeFilter(mode) };
}

export async function requestFilter(request: Request): Promise<{ mode: Mode; keep: (projectId: string) => boolean }> {
  const mode = modeFromCookieHeader(request.headers.get('cookie'));
  return { mode, keep: await modeFilter(mode) };
}

/*
 * Server-side context boundaries. Hiding another mode's records in a list is not enough:
 * a direct URL, an old tab or a remembered id could still reach them. Each guard below
 * answers 409 with `code: 'other-mode'` when the record belongs to the other mode, and
 * null otherwise (an unknown id is left to the route's own 404). Nothing is stopped or
 * deleted: a terminal or session keeps running in its own mode.
 */
export const OTHER_MODE = 'other-mode';

function otherMode(mode: Mode): NextResponse {
  const owner = mode === 'work' ? 'Personal' : 'Work';
  return NextResponse.json(
    { error: `This belongs to ${owner} mode. Switch to ${owner} to open it.`, code: OTHER_MODE, mode: mode === 'work' ? 'personal' : 'work' },
    { status: 409 },
  );
}

export async function guardProject(request: Request, projectId: unknown): Promise<NextResponse | null> {
  if (typeof projectId !== 'string') return null;
  const { mode, keep } = await requestFilter(request);
  if (!(await store().getProject(projectId))) return null;
  return keep(projectId) ? null : otherMode(mode);
}

export async function guardTask(request: Request, taskId: unknown): Promise<NextResponse | null> {
  if (typeof taskId !== 'string') return null;
  const task = await store().getTask(taskId);
  return task.ok ? guardProject(request, task.value.projectId) : null;
}

export async function guardSession(request: Request, sessionId: unknown): Promise<NextResponse | null> {
  if (typeof sessionId !== 'string') return null;
  const session = await store().getSession(sessionId);
  return session.ok ? guardTask(request, session.value.taskId) : null;
}

export async function guardTerminal(request: Request, terminalId: unknown): Promise<NextResponse | null> {
  if (typeof terminalId !== 'string') return null;
  const terminal = terminals().listAll().find(info => info.id === terminalId);
  return terminal ? guardTask(request, terminal.taskId) : null;
}

/** For a page: the mode a task's project belongs to, or null when it is in this one (or unknown). */
export async function pageOtherMode(projectId: string | undefined): Promise<Mode | null> {
  if (!projectId) return null;
  const { mode, keep } = await pageFilter();
  return keep(projectId) ? null : mode === 'work' ? 'personal' : 'work';
}
