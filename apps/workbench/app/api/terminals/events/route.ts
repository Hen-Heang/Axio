import { guardTask } from '@/lib/server/work/scope';
import { NextResponse } from 'next/server';
import { isIdentifier } from '@ax-harness/core';
import { refused, terminals } from '@/lib/server/context';
import type { TaskTerminalEvent } from '@/lib/server/terminals';

export const dynamic = 'force-dynamic';

/**
 * New output not yet sent to a page, per connection. A page that reads slower than its
 * terminals print is disconnected past this; its browser reconnects at once and is
 * redrawn from the kept output, so nothing grows without bound on the server.
 *
 * The redraw sent first on each connection does not count: it is already bounded (at
 * most four terminals of 512 KB kept output), and counting it would cut off a page that
 * reconnects to full terminals at once, so that it reconnects again, forever.
 */
const MAX_QUEUED_BYTES = 1024 * 1024;

/**
 * Server-sent events for every terminal of one task, so a page holds one connection
 * however many terminals it shows:
 *
 * - `terminals`: the task's terminals now (sent first on every connection)
 * - `replay`: `{ id, data }`, what one terminal printed so far, to redraw it
 * - `output`: `{ id, data }`, new output
 * - `exit`: `{ id, exitCode }`, its shell ended or was stopped
 * - `renamed`: `{ id, title }`, the person renamed it
 * - `opened` / `closed`: a terminal was started or closed, here or in another page
 */
export async function GET(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const other = await guardTask(request, new URL(request.url).searchParams.get('taskId'));
  if (other) return other;
  const taskId = new URL(request.url).searchParams.get('taskId');
  if (!isIdentifier(taskId)) return NextResponse.json({ error: 'No such task.' }, { status: 404 });

  const encoder = new TextEncoder();
  let cleanup: () => void = () => undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      // Bytes of the redraw, allowed on top of the budget for new output.
      let redraw = 0;
      let redrawing = true;
      const close = () => {
        if (closed) return;
        closed = true;
        cleanup();
        try { controller.close(); } catch { /* already closed */ }
      };
      const write = (event: string, data: unknown) => {
        if (closed) return;
        const chunk = encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        try {
          controller.enqueue(chunk);
        } catch {
          close();
          return;
        }
        if (redrawing) {
          redraw += chunk.byteLength;
          return;
        }
        // desiredSize is the budget left: below -redraw, more new output is queued than allowed.
        if ((controller.desiredSize ?? 0) < -redraw) close();
      };
      const subscription = terminals().subscribeTask(taskId, (event: TaskTerminalEvent) => {
        if (event.type === 'data') write('output', { id: event.id, data: event.data });
        else if (event.type === 'exit') write('exit', { id: event.id, exitCode: event.exitCode, stopped: event.stopped });
        else if (event.type === 'opened') write('opened', event.terminal);
        else if (event.type === 'renamed') write('renamed', { id: event.id, title: event.title });
        else write('closed', { id: event.id });
      });
      write('terminals', subscription.terminals.map(item => item.info));
      for (const { info, replay } of subscription.terminals) {
        write('replay', { id: info.id, data: replay });
        if (info.status === 'exited') write('exit', { id: info.id, exitCode: info.exitCode, stopped: info.stopped });
      }
      redrawing = false;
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
