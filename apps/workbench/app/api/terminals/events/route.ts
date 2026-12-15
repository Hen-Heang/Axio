import { NextResponse } from 'next/server';
import { isIdentifier } from '@ax-harness/core';
import { refused, terminals } from '@/lib/server/context';
import type { TaskTerminalEvent } from '@/lib/server/terminals';

export const dynamic = 'force-dynamic';

/**
 * Output not yet sent to a page, per connection. A page that reads slower than its
 * terminals print is disconnected past this; its browser reconnects at once and is
 * redrawn from the kept output, so nothing grows without bound on the server.
 */
const MAX_QUEUED_BYTES = 1024 * 1024;

/**
 * Server-sent events for every terminal of one task, so a page holds one connection
 * however many terminals it shows:
 *
 * - `terminals`: the task's terminals now (sent first on every connection)
 * - `replay`: `{ id, data }`, what one terminal printed so far, to redraw it
 * - `output`: `{ id, data }`, new output
 * - `exit`: `{ id, exitCode }`, its shell ended
 * - `opened` / `closed`: a terminal was started or closed, here or in another page
 */
export async function GET(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const taskId = new URL(request.url).searchParams.get('taskId');
  if (!isIdentifier(taskId)) return NextResponse.json({ error: 'No such task.' }, { status: 404 });

  const encoder = new TextEncoder();
  let cleanup: () => void = () => undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        cleanup();
        try { controller.close(); } catch { /* already closed */ }
      };
      const write = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          close();
          return;
        }
        // desiredSize is the budget left: below zero, more is queued than allowed.
        if ((controller.desiredSize ?? 0) < 0) close();
      };
      const subscription = terminals().subscribeTask(taskId, (event: TaskTerminalEvent) => {
        if (event.type === 'data') write('output', { id: event.id, data: event.data });
        else if (event.type === 'exit') write('exit', { id: event.id, exitCode: event.exitCode });
        else if (event.type === 'opened') write('opened', event.terminal);
        else write('closed', { id: event.id });
      });
      write('terminals', subscription.terminals.map(item => item.info));
      for (const { info, replay } of subscription.terminals) {
        write('replay', { id: info.id, data: replay });
        if (info.status === 'exited') write('exit', { id: info.id, exitCode: info.exitCode });
      }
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
  }, { highWaterMark: MAX_QUEUED_BYTES, size: chunk => chunk.byteLength });
  return new Response(stream, {
    headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive' },
  });
}
