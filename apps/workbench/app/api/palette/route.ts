import { NextResponse } from 'next/server';
import { phaseTitle } from '@ax-harness/core';
import { refused, store } from '@/lib/server/context';
import { requestFilter } from '@/lib/server/work/scope';
import { templateSummary } from '@/lib/server/workspace';
import type { PaletteIndex } from '@/lib/palette';
import { sessionStatusLabel } from '@/lib/workspace-tree';

export const dynamic = 'force-dynamic';

/** The most recent sessions the palette lists; older ones stay reachable through their task. */
const MAX_SESSIONS = 100;

/**
 * What the command palette searches, read from the records when it opens. Names,
 * titles, statuses and times only: never task descriptions, prompts or replies. It
 * stays on this machine; the palette asks nothing of any other host.
 */
export async function GET(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const { keep } = await requestFilter(request);
  const [{ projects: allProjects }, { tasks: allTasks }, { sessions: allSessions }, { templates }] = await Promise.all([
    store().listProjects(),
    store().listTasks(),
    store().listSessions(),
    store().listTemplates(),
  ]);
  // Search stays inside the current mode: Work never finds personal tasks, nor the reverse.
  const projects = allProjects.filter(project => keep(project.id));
  const tasks = allTasks.filter(task => keep(task.projectId));
  const sessions = allSessions.filter(session => keep(session.projectId));
  const projectName = new Map(projects.map(project => [project.id, project.name]));
  const taskById = new Map(tasks.map(task => [task.id, task]));
  const templateTitle = new Map(templates.map(template => [template.id, template.title]));
  const index: PaletteIndex = {
    projects: projects.map(({ id, name }) => ({ id, name })),
    tasks: tasks.map(task => ({
      id: task.id, title: task.title, projectName: projectName.get(task.projectId) ?? task.projectId,
      status: task.status, phase: phaseTitle(task.phase), updatedAt: task.updatedAt,
    })),
    sessions: sessions
      .filter(session => taskById.has(session.taskId))
      .slice(0, MAX_SESSIONS)
      .map(session => ({
        id: session.id, taskId: session.taskId, taskTitle: taskById.get(session.taskId)!.title,
        label: session.template ? templateTitle.get(session.template.id) ?? session.template.id : session.provider === 'manual' ? 'Manual session' : 'Claude Code session',
        status: sessionStatusLabel(session), updatedAt: session.updatedAt,
      })),
    templates: templates.map(template => ({ id: template.id, title: template.title, phase: templateSummary(template).phaseTitle, builtIn: template.builtIn })),
  };
  return NextResponse.json(index, { headers: { 'cache-control': 'no-store' } });
}
