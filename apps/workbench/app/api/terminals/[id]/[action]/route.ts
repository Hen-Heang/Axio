import { guardTerminal } from '@/lib/server/work/scope';
import { NextResponse } from 'next/server';
import { jsonBody, refused, terminals } from '@/lib/server/context';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string; action: string }> };

/**
 * `input`: keystrokes for the shell. `resize`: the visible size. `stop`: end its process
 * tree and keep what it printed. `rename`: a new label (`title`), which runs nothing.
 * `close`: end it and forget it. Output for every terminal of a task comes from
 * `/api/terminals/events`.
 */
export async function POST(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const other = await guardTerminal(request, (await params).id);
  if (other) return other;
  const { id, action } = await params;
  if (!['input', 'resize', 'stop', 'rename', 'close'].includes(action)) return NextResponse.json({ error: 'Unknown action.' }, { status: 404 });
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const manager = terminals();
  if (action === 'stop' || action === 'rename') {
    const changed = action === 'stop' ? manager.stop(id) : manager.rename(id, body.value['title']);
    return changed.ok ? NextResponse.json({ terminal: changed.value }) : NextResponse.json({ error: changed.error }, { status: changed.status });
  }
  const result = action === 'input' ? manager.write(id, body.value['data'])
    : action === 'resize' ? manager.resize(id, body.value['cols'], body.value['rows'])
    : manager.close(id);
  return result.ok ? new NextResponse(null, { status: 204 }) : NextResponse.json({ error: result.error }, { status: result.status });
}
