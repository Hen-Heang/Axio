import { NextResponse } from 'next/server';
import { isIdentifier } from '@ax-harness/core';
import { jsonBody, refused, store, terminals } from '@/lib/server/context';

export const dynamic = 'force-dynamic';

/**
 * A task's open terminals. Without `taskId`, every open terminal with its task's title
 * and project, for the sidebar's Active sessions and the Terminal workspace: names and
 * states only, never output.
 */
export async function GET(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const params = new URL(request.url).searchParams;
  if (!params.has('taskId')) {
    const all = terminals().listAll();
    const { tasks } = all.length > 0 ? await store().listTasks() : { tasks: [] };
    const byId = new Map(tasks.map(task => [task.id, task]));
    return NextResponse.json({
      terminals: all.map(info => ({ ...info, taskTitle: byId.get(info.taskId)?.title ?? null, projectId: byId.get(info.taskId)?.projectId ?? null })),
    });
  }
  const taskId = params.get('taskId');
  if (!isIdentifier(taskId)) return NextResponse.json({ error: 'No such task.' }, { status: 404 });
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
  const result = await terminals().create(body.value['taskId'], { cols: body.value['cols'], rows: body.value['rows'] });
  return result.ok
    ? NextResponse.json({ terminal: result.value }, { status: 201 })
    : NextResponse.json({ error: result.error }, { status: result.status });
}
