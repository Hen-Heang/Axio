import { NextResponse } from 'next/server';
import { isIdentifier } from '@ax-harness/core';
import { jsonBody, refused, store, terminals } from '@/lib/server/context';
import { personalOnly } from '@/lib/server/personal';
import { approvedSession, buildPrompt } from '@/lib/server/build-terminal';
import { readBuild, recordBuildFinished, recordBuildOpened } from '@/lib/server/builds';
import { readTurn } from '@/lib/server/activity';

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
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  const approved = approvedSession((await store().listSessions({ taskId })).sessions);
  const build = approved ? await recordBuildOpened(store().home, taskId, approved.id) : null;
  return NextResponse.json({ terminal: result.value, build }, { status: 201 });
}

/** The task's build record: which session is built in the Claude Code Terminal. */
export async function GET(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const scope = await personalOnly(request);
  if (!scope.ok) return scope.response;
  const taskId = new URL(request.url).searchParams.get('taskId');
  if (!isIdentifier(taskId)) return NextResponse.json({ error: 'No such task.' }, { status: 404 });
  const task = await store().getTask(taskId);
  if (!task.ok || !scope.keep(task.value.projectId)) return NextResponse.json({ error: 'No such task.' }, { status: 404 });
  // What Claude Code would receive, for the person to read before continuing an old Manual
  // session: the task's implementation prompt, never the earlier conversation.
  if (new URL(request.url).searchParams.get('prompt') === '1') {
    const prompt = await buildPrompt(store(), taskId);
    if (!prompt.ok) return NextResponse.json({ error: prompt.error }, { status: prompt.status });
    return NextResponse.json({ prompt: prompt.value.prompt }, { headers: { 'cache-control': 'no-store' } });
  }
  // Two domains, kept apart: the terminal's process, and Claude's turn from its own hooks.
  const terminal = terminals().list(taskId).filter(item => item.kind === 'build').at(-1) ?? null;
  const process = !terminal ? 'closed' : terminal.status === 'running' ? 'running' : terminal.stopped ? 'stopped' : 'exited';
  const turn = terminal ? await readTurn(store().home, terminal.id) : null;
  return NextResponse.json({
    build: await readBuild(store().home, taskId),
    activity: { process, terminalId: terminal?.id ?? null, exitCode: terminal?.exitCode ?? null, ...(turn ?? { turn: 'no-signal', since: null, tool: null, prompts: 0, lastSeq: 0 }) },
  }, { headers: { 'cache-control': 'no-store' } });
}

/** The person marks the build done (`{ taskId, op: 'finished' }`). Axio never infers it from terminal text. */
export async function PATCH(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const scope = await personalOnly(request);
  if (!scope.ok) return scope.response;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const taskId = body.value['taskId'];
  if (!isIdentifier(taskId) || body.value['op'] !== 'finished') return NextResponse.json({ error: 'Unknown request.' }, { status: 400 });
  const task = await store().getTask(taskId);
  if (!task.ok || !scope.keep(task.value.projectId)) return NextResponse.json({ error: 'No such task.' }, { status: 404 });
  const build = await recordBuildFinished(store().home, taskId);
  return build ? NextResponse.json({ build }) : NextResponse.json({ error: 'No build was opened for this task.' }, { status: 409 });
}
