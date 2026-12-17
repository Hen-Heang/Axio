import { NextResponse } from 'next/server';
import { refused, store } from '@/lib/server/context';
import { requestFilter } from '@/lib/server/work/scope';
import { buildWorkspaceTree } from '@/lib/workspace-tree';

export const dynamic = 'force-dynamic';

/**
 * The sidebar's project tree, derived from the records on every request. Read-only:
 * it returns names, titles, statuses and times, never task descriptions, prompts or
 * replies.
 */
export async function GET(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const { keep } = await requestFilter(request);
  const [{ projects: allProjects, unreadable }, { tasks: allTasks }, { sessions: allSessions }, { templates }] = await Promise.all([
    store().listProjects(),
    store().listTasks(),
    store().listSessions(),
    store().listTemplates(),
  ]);
  // Work and Personal list only their own projects, and with them only their own tasks and sessions.
  const projects = allProjects.filter(project => keep(project.id));
  const tasks = allTasks.filter(task => keep(task.projectId));
  const sessions = allSessions.filter(session => keep(session.projectId));
  const titles = new Map(templates.map(template => [template.id, template.title]));
  return NextResponse.json(
    { projects: buildWorkspaceTree(projects, tasks, sessions, titles), unreadableProjects: unreadable.length },
    { headers: { 'cache-control': 'no-store' } },
  );
}
