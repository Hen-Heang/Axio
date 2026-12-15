import { NextResponse } from 'next/server';
import { jsonBody, refused, terminals } from '@/lib/server/context';
import type { TerminalMessage } from '@/lib/server/terminals';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string; action: string }> };

/** `input`: keystrokes for the shell. `resize`: the visible size. `close`: end it. */
export async function POST(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const { id, action } = await params;
  if (!['input', 'resize', 'close'].includes(action)) return NextResponse.json({ error: 'Unknown action.' }, { status: 404 });
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const manager = terminals();
  const result = action === 'input' ? manager.write(id, body.value['data'])
    : action === 'resize' ? manager.resize(id, body.value['cols'], body.value['rows'])
    : manager.close(id);
  return result.ok ? new NextResponse(null, { status: 204 }) : NextResponse.json({ error: result.error }, { status: result.status });
}

/**
 * Server-sent events for one terminal: `replay` with what it printed so far (to redraw
 * it), then each new chunk as `output`, and `exit` when its process ends. `gone` says
 * there is no such terminal (any more).
 */
export async function GET(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const { id, action } = await params;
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
      const subscription = terminals().subscribe(id, (message: TerminalMessage) => {
        if (message.type === 'data') write('output', message.data);
        else write('exit', { exitCode: message.exitCode });
      });
      if (!subscription) {
        write('gone', {});
        close();
        return;
      }
      if (subscription.replay) write('replay', subscription.replay);
      if (subscription.info.status === 'exited') write('exit', { exitCode: subscription.info.exitCode });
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
