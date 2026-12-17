import { guardSession } from '@/lib/server/work/scope';
import { NextResponse } from 'next/server';
import { jsonBody, refused, sessions, store, storeError } from '@/lib/server/context';
import type { StreamMessage } from '@/lib/server/sessions';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string; action: string }> };

const ACTIONS = ['messages', 'result', 'reply', 'manual-result', 'stop'] as const;

export async function POST(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const other = await guardSession(request, (await params).id);
  if (other) return other;
  const { id, action } = await params;
  if (!(ACTIONS as readonly string[]).includes(action)) return NextResponse.json({ error: 'Unknown action.' }, { status: 404 });
  const body = await jsonBody(request);
  if (!body.ok) return body.response;

  const manager = sessions();
  const result =
    action === 'messages' ? await manager.send(id, body.value['text'])
    : action === 'result' ? await manager.requestResult(id)
    : action === 'reply' ? await manager.manualReply(id, body.value['reply'])
    : action === 'manual-result' ? await manager.manualResult(id, body.value['result'])
    : await manager.stop(id);
  return result.ok ? NextResponse.json({ session: result.value }, { status: action === 'stop' ? 200 : 202 }) : storeError(result.error);
}

/**
 * The recorded output of one turn, exactly as the client printed it (partial-text
 * lines excepted), as plain text. Read-only; the turn number is checked against the
 * session before any file is named.
 */
async function rawOutput(request: Request, id: string): Promise<Response> {
  const session = await sessions().load(id);
  if (!session.ok) return storeError(session.error);
  const turn = Number(new URL(request.url).searchParams.get('turn'));
  if (!Number.isInteger(turn) || !session.value.turns.some(item => item.index === turn)) {
    return NextResponse.json({ error: 'No such turn.' }, { status: 404 });
  }
  const output = await store().readTurnOutput(session.value.id, turn);
  if (!output.ok) return NextResponse.json({ error: output.reason }, { status: 404 });
  return new Response(output.text, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
}

/**
 * Server-sent events for the running turn: first the events received so far, then
 * each new one, then `turn-ended` with the saved session. When nothing is running
 * the stream says `idle` and closes.
 */
export async function GET(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const other = await guardSession(request, (await params).id);
  if (other) return other;
  const { id, action } = await params;
  if (action === 'raw') return rawOutput(request, id);
  if (action !== 'events') return NextResponse.json({ error: 'Unknown action.' }, { status: 404 });

  const encoder = new TextEncoder();
  let cleanup: () => void = () => undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const write = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          closed = true;
        }
      };
      const close = () => {
        if (closed) return;
        closed = true;
        cleanup();
        try { controller.close(); } catch { /* already closed */ }
      };
      const subscription = sessions().subscribe(id, (message: StreamMessage) => {
        if (message.type === 'event') {
          write('session-event', message.event);
        } else {
          write('turn-ended', message.session);
          close();
        }
      });
      if (!subscription) {
        write('idle', {});
        close();
        return;
      }
      for (const event of subscription.replay) write('session-event', event);
      const heartbeat = setInterval(() => {
        if (closed) return;
        try { controller.enqueue(encoder.encode(': keep-alive\n\n')); } catch { close(); }
      }, 15_000);
      cleanup = () => {
        clearInterval(heartbeat);
        subscription.unsubscribe();
      };
      request.signal.addEventListener('abort', close);
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(stream, {
    headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive' },
  });
}
