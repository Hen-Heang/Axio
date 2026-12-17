import { NextResponse } from 'next/server';
import { jsonBody, refused, work } from '@/lib/server/context';
import { recordView, respond } from '@/lib/server/work/respond';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ key: string }> };

/** The repository match for this TRD: confirmed, suggested or ambiguous, with reasons. Never applied. */
export async function GET(request: Request, { params }: Params) {
  const denied = refused(request);
  if (denied) return denied;
  const record = await work().get((await params).key);
  if (!record) return NextResponse.json({ error: 'No such TRD in Axio.' }, { status: 404 });
  return NextResponse.json(await work().match(record), { headers: { 'cache-control': 'no-store' } });
}

/** `{ reject: candidateKey }`: not this repository for this TRD. */
export async function POST(request: Request, { params }: Params) {
  const denied = refused(request);
  if (denied) return denied;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  return respond(await work().rejectSuggestion((await params).key, body.value['reject']), recordView);
}
