import { NextResponse } from 'next/server';
import { jsonBody, refused, work } from '@/lib/server/context';
import { recordView, respond } from '@/lib/server/work/respond';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ key: string }> };

export async function GET(request: Request, { params }: Params) {
  const denied = refused(request);
  if (denied) return denied;
  const record = await work().get((await params).key);
  if (!record) return NextResponse.json({ error: 'No such TRD in Axio.' }, { status: 404 });
  return NextResponse.json({ ...recordView(record), suggestedMapping: await work().suggestedMapping(record) }, { headers: { 'cache-control': 'no-store' } });
}

/** Fetch this TRD's detail and review from WE-ADP. Local work is kept as it is. */
export async function POST(request: Request, { params }: Params) {
  const denied = refused(request);
  if (denied) return denied;
  return respond(await work().refreshTask((await params).key), recordView);
}

/** Local-only changes: notes, review-item notes, acknowledging changed requirements, a saved summary, archiving in Axio. */
export async function PATCH(request: Request, { params }: Params) {
  const denied = refused(request);
  if (denied) return denied;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  return respond(await work().updateLocal((await params).key, {
    notes: body.value['notes'], reviewNote: body.value['reviewNote'], acknowledgeChanges: body.value['acknowledgeChanges'], summary: body.value['summary'],
    issues: body.value['issues'], issueProgress: body.value['issueProgress'], currentIssue: body.value['currentIssue'],
    archived: body.value['archived'],
  }), recordView);
}
