import { NextResponse } from 'next/server';
import { isIdentifier } from '@ax-harness/core';
import { jsonBody, refused, terminals } from '@/lib/server/context';

export const dynamic = 'force-dynamic';

/** A task's open terminals. */
export async function GET(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const taskId = new URL(request.url).searchParams.get('taskId');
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
