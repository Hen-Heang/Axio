import { NextResponse } from 'next/server';
import { jsonBody, refused, terminals } from '@/lib/server/context';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string; action: string }> };

/**
 * `input`: keystrokes for the shell. `resize`: the visible size. `close`: end it. Output
 * for every terminal of a task comes from `/api/terminals/events`.
 */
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
