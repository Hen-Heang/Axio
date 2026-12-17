import { jsonBody, refused, work } from '@/lib/server/context';
import { recordView, respond } from '@/lib/server/work/respond';

/** Manual TRD import: pasted get_trd JSON, or a small form. Stored as `manual`. */
export async function POST(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  return respond(await work().importManual(body.value), recordView, 201);
}
