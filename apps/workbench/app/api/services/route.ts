import { NextResponse } from 'next/server';
import { jsonBody, refused, services, staticPreviews, store } from '@/lib/server/context';
import { guardProject, requestFilter } from '@/lib/server/work/scope';

export const dynamic = 'force-dynamic';

/**
 * The services and commands Axio started in this mode, with their project's name. Never output.
 * Static previews (lib/server/static-preview.ts) are listed with them: they start no process,
 * so they are merged here, at the view, rather than kept by a second process manager.
 */
export async function GET(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const all = [...staticPreviews().list(), ...services().list()];
  const { keep } = await requestFilter(request);
  const projects = all.length > 0 ? (await store().listProjects()).projects : [];
  const names = new Map(projects.map(project => [project.id, project.name]));
  return NextResponse.json({
    services: all.filter(info => keep(info.projectId)).map(info => ({ ...info, projectName: names.get(info.projectId) ?? null })),
  });
}

/**
 * Starts an approved command of a project. The body names the project and the action
 * only; what runs, where and with which environment is decided by the server from the
 * project's metadata and the person's approval (lib/server/services.ts).
 */
export async function POST(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const other = await guardProject(request, body.value['projectId']);
  if (other) return other;
  const result = await services().start(body.value['projectId'], body.value['actionId']);
  return result.ok
    ? NextResponse.json({ service: result.value }, { status: 201 })
    : NextResponse.json({ error: result.error, ...(result.existing ? { existing: result.existing } : {}), ...(result.url ? { url: result.url } : {}) }, { status: result.status });
}
