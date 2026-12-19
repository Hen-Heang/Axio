import { NextResponse } from 'next/server';
import { jsonBody, refused, services, staticPreviews } from '@/lib/server/context';
import { STATIC_ACTION_ID } from '@/lib/server/static-preview';
import { guardProject } from '@/lib/server/work/scope';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

async function owned(request: Request, id: string) {
  const info = services().get(id) ?? staticPreviews().get(id);
  if (!info) return { response: NextResponse.json({ error: 'No such service.' }, { status: 404 }) };
  const other = await guardProject(request, info.projectId);
  return other ? { response: other } : { info };
}

/** One service and its output so far (kept in memory only). */
export async function GET(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const found = await owned(request, (await params).id);
  if ('response' in found) return found.response;
  return NextResponse.json({ service: found.info, logs: services().logs(found.info.id) ?? '' });
}

/** `{ op: 'stop' | 'restart' | 'dismiss' }` on a service Axio started. Nothing else is ever stopped. */
export async function POST(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const found = await owned(request, (await params).id);
  if ('response' in found) return found.response;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const op = body.value['op'];
  if (found.info.actionId === STATIC_ACTION_ID && staticPreviews().get(found.info.id)) {
    // A static preview runs no process: stopping closes its file server; nothing else applies.
    if (op === 'stop') return NextResponse.json({ service: staticPreviews().stopById(found.info.id) });
    return NextResponse.json({ error: 'A static preview can only be stopped.' }, { status: 409 });
  }
  if (op === 'stop') {
    const result = services().stop(found.info.id);
    return result.ok ? NextResponse.json({ service: result.value }) : NextResponse.json({ error: result.error }, { status: result.status });
  }
  if (op === 'restart') {
    const result = await services().restart(found.info.id);
    return result.ok ? NextResponse.json({ service: result.value }, { status: 201 }) : NextResponse.json({ error: result.error }, { status: result.status });
  }
  if (op === 'ready') {
    const result = services().confirmReady(found.info.id);
    return result.ok ? NextResponse.json({ service: result.value }) : NextResponse.json({ error: result.error }, { status: result.status });
  }
  if (op === 'dismiss') {
    return services().dismiss(found.info.id) ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'Stop it before removing it from the list.' }, { status: 409 });
  }
  return NextResponse.json({ error: 'Unknown operation.' }, { status: 400 });
}
