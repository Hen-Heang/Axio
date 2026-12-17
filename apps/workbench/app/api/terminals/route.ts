import { NextResponse } from 'next/server';
import { isIdentifier } from '@ax-harness/core';
import { jsonBody, refused, store, terminals } from '@/lib/server/context';
import { guardTask, requestFilter } from '@/lib/server/work/scope';

export const dynamic = 'force-dynamic';

/**
 * A task's open terminals. Without `taskId`, every open terminal with its task's title
 * and project (id and name), for the sidebar's Active sessions and the Terminal workspace: names and
 * states only, never output.
 */
export async function GET(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const params = new URL(request.url).searchParams;
  if (!params.has('taskId')) {
    const all = terminals().listAll();
    const [{ tasks }, { projects }] = all.length > 0
      ? await Promise.all([store().listTasks(), store().listProjects()])
      : [{ tasks: [] }, { projects: [] }];
    const taskById = new Map(tasks.map(task => [task.id, task]));
    const projectById = new Map(projects.map(project => [project.id, project]));
    // Only this mode's terminals: the others keep running, listed in their own mode.
    const { keep } = await requestFilter(request);
    return NextResponse.json({
      terminals: all.filter(info => { const task = taskById.get(info.taskId); return !!task && keep(task.projectId); }).map(info => {
        const task = taskById.get(info.taskId);
        const project = task ? projectById.get(task.projectId) : undefined;
        return { ...info, taskTitle: task?.title ?? null, projectId: task?.projectId ?? null, projectName: project?.name ?? null };
      }),
    });
  }
  const taskId = params.get('taskId');
  if (!isIdentifier(taskId)) return NextResponse.json({ error: 'No such task.' }, { status: 404 });
  const other = await guardTask(request, taskId);
  if (other) return other;
  return NextResponse.json({ terminals: terminals().list(taskId) });
}

/**
 * Opens a terminal for a task, in its project's root. The body names the task and the
 * visible size only: the shell, its arguments, the folder and the environment are
 * chosen by the server (lib/server/terminals.ts).
 */
export async function POST(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const other = await guardTask(request, body.value['taskId']);
  if (other) return other;
  const result = await terminals().create(body.value['taskId'], { cols: body.value['cols'], rows: body.value['rows'] });
  return result.ok
    ? NextResponse.json({ terminal: result.value }, { status: 201 })
    : NextResponse.json({ error: result.error }, { status: result.status });
}
