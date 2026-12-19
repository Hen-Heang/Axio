import { NextResponse } from 'next/server';
import { isIdentifier } from '@ax-harness/core';
import { jsonBody, refused, store } from '@/lib/server/context';
import { guardTask } from '@/lib/server/work/scope';
import { addRevision, approveRevision, readPlan, replyFromOutput } from '@/lib/server/plans';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

async function found(request: Request, id: string) {
  if (!isIdentifier(id)) return NextResponse.json({ error: 'No such task.' }, { status: 404 });
  const guarded = await guardTask(request, id);
  if (guarded) return guarded;
  const task = await store().getTask(id);
  return task.ok ? null : NextResponse.json({ error: 'No such task.' }, { status: 404 });
}

/** The task's plan revisions and which one is approved. Local records only. */
export async function GET(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const id = (await params).id;
  const missing = await found(request, id);
  if (missing) return missing;
  return NextResponse.json({ plan: await readPlan(store().home, id) }, { headers: { 'cache-control': 'no-store' } });
}

/** op save { text, source, sessionId? } adds a revision; op approve { revision } records the approval. */
export async function POST(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const id = (await params).id;
  const missing = await found(request, id);
  if (missing) return missing;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const op = body.value['op'];
  if (op === 'save') {
    const source = body.value['source'] === 'assistant' ? 'assistant' : 'edited';
    const sessionId = typeof body.value['sessionId'] === 'string' && isIdentifier(body.value['sessionId']) ? body.value['sessionId'] : null;
    const result = await addRevision(store().home, id, { text: body.value['text'], source, sessionId });
    return result.ok ? NextResponse.json({ plan: result.value }) : NextResponse.json({ error: result.error }, { status: result.status });
  }
  if (op === 'from-session') {
    // The newest completed reply of one of this task's sessions, read from Axio's records.
    const sessionId = body.value['sessionId'];
    if (typeof sessionId !== 'string' || !isIdentifier(sessionId)) return NextResponse.json({ error: 'Name a session.' }, { status: 400 });
    const session = await store().getSession(sessionId);
    if (!session.ok || session.value.taskId !== id) return NextResponse.json({ error: 'No such session for this task.' }, { status: 404 });
    const turn = [...session.value.turns].reverse().find(item => item.status === 'completed' && item.kind === 'message');
    if (!turn) return NextResponse.json({ error: 'The session has no finished reply yet.' }, { status: 409 });
    let text: string | null = turn.reply ?? null;
    if (text === null) {
      const output = await store().readTurnOutput(sessionId, turn.index);
      text = output.ok ? replyFromOutput(output.text) : null;
    }
    if (!text) return NextResponse.json({ error: 'The reply could not be read.' }, { status: 409 });
    const result = await addRevision(store().home, id, { text, source: 'assistant', sessionId, turn: turn.index });
    return result.ok ? NextResponse.json({ plan: result.value }) : NextResponse.json({ error: result.error }, { status: result.status });
  }
  if (op === 'approve') {
    const result = await approveRevision(store().home, id, body.value['revision']);
    return result.ok ? NextResponse.json({ plan: result.value }) : NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json({ error: 'op must be save or approve.' }, { status: 400 });
}
