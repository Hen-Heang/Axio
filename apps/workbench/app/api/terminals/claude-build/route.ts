import { NextResponse } from 'next/server';
import { isIdentifier } from '@ax-harness/core';
import { jsonBody, refused, store, terminals } from '@/lib/server/context';
import { personalOnly } from '@/lib/server/personal';

export const dynamic = 'force-dynamic';

/**
 * Build in a terminal (Personal only): opens the person's own interactive Claude Code
 * in the task's project root, after they approved an implementation session. The body
 * names the task and the visible size only. The program, its one argument (the
 * implementation prompt, rendered by the server), the folder and the environment are
 * chosen on the server (lib/server/build-terminal.ts, lib/server/terminals.ts). Work
 * mode, and a Work project in Personal mode, are refused here.
 */
export async function POST(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const scope = await personalOnly(request);
  if (!scope.ok) return NextResponse.json({ error: 'Building in a terminal belongs to Personal mode. Switch to Personal to use it.', code: 'other-mode', mode: 'personal' }, { status: 409 });
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const taskId = body.value['taskId'];
  if (!isIdentifier(taskId)) return NextResponse.json({ error: 'No such task.' }, { status: 404 });
  const task = await store().getTask(taskId);
  if (!task.ok) return NextResponse.json({ error: 'No such task.' }, { status: 404 });
  if (!scope.keep(task.value.projectId)) {
    return NextResponse.json({ error: 'Building in a terminal is for Personal projects only.', code: 'other-mode', mode: 'work' }, { status: 409 });
  }
  const result = await terminals().createBuild(taskId, { cols: body.value['cols'], rows: body.value['rows'] });
  return result.ok
    ? NextResponse.json({ terminal: result.value }, { status: 201 })
    : NextResponse.json({ error: result.error }, { status: result.status });
}
