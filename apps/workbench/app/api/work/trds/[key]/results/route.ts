import { jsonBody, refused, work } from '@/lib/server/context';
import { recordView, respond } from '@/lib/server/work/respond';

/** Records one acceptance criterion's local verification result. Never sent to WE-ADP. */
export async function PUT(request: Request, { params }: { params: Promise<{ key: string }> }) {
  const denied = refused(request);
  if (denied) return denied;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  return respond(await work().setResult((await params).key, body.value['criterionId'], {
    state: body.value['state'], note: body.value['note'], ...(body.value['evidence'] === undefined ? {} : { evidence: body.value['evidence'] }),
  }), recordView);
}
