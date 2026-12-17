import { NextResponse } from 'next/server';
import { jsonBody, refused, sessions, store, storeError } from '@/lib/server/context';
import { guardTask, requestFilter } from '@/lib/server/work/scope';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const taskId = new URL(request.url).searchParams.get('task') ?? undefined;
  const { keep } = await requestFilter(request);
  const [listed, { tasks }] = await Promise.all([store().listSessions(taskId === undefined ? {} : { taskId }), store().listTasks()]);
  const projectOf = new Map(tasks.map(task => [task.id, task.projectId]));
  return NextResponse.json({ ...listed, sessions: listed.sessions.filter(session => { const project = projectOf.get(session.taskId); return project !== undefined && keep(project); }) });
}

/**
 * Starts a session and its first turn. Only these fields are read from the body; the
 * provider's executable, arguments and permission mode are decided on the server.
 */
export async function POST(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const other = await guardTask(request, body.value['taskId']);
  if (other) return other;
  const result = await sessions().start({
    taskId: body.value['taskId'],
    provider: body.value['provider'],
    templateId: body.value['templateId'],
    prompt: body.value['prompt'],
    intent: body.value['intent'],
    approved: body.value['approved'],
    inputs: body.value['inputs'],
  });
  return result.ok ? NextResponse.json({ session: result.value }, { status: 201 }) : storeError(result.error);
}
