import { NextResponse } from 'next/server';
import { jsonBody, refused, work } from '@/lib/server/context';
import { respond } from '@/lib/server/work/respond';

export const dynamic = 'force-dynamic';

/**
 * WE-ADP connection status and settings. The endpoint itself is never returned, only
 * whether one is set; relay output is never returned at all. `?test=1` starts the
 * relay to check it; a plain GET reports the last known state without starting it.
 */
export async function GET(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const test = new URL(request.url).searchParams.get('test') === '1';
  return NextResponse.json(await work().status(test), { headers: { 'cache-control': 'no-store' } });
}

/** `{ clearCache: true }`: removes cached WE-ADP text from disk; local work is kept. */
export async function POST(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  if (body.value['clearCache'] !== true) return NextResponse.json({ error: 'Nothing to do.' }, { status: 400 });
  return NextResponse.json(await work().clearCache(), { headers: { 'cache-control': 'no-store' } });
}

export async function PUT(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const result = await work().setConnection({ source: body.value['source'], endpoint: body.value['endpoint'], cacheRemote: body.value['cacheRemote'] });
  return respond(result, connection => ({ source: connection.source, endpointSet: !!connection.endpoint, cacheRemote: connection.cacheRemote }));
}
