import { jsonBody, refused, staticPreviews, work } from '@/lib/server/context';
import { respond } from '@/lib/server/work/respond';

/** Marks a registered project as company work, or back to personal. Only on the person's click. */
export async function PUT(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const result = await work().setProjectScope(body.value['projectId'], body.value['work']);
  // A static preview is Personal only: a project marked Work stops serving at once.
  if (result.ok && body.value['work'] === true && typeof body.value['projectId'] === 'string') staticPreviews().stop(body.value['projectId']);
  return respond(result, workProjects => ({ workProjects }));
}
