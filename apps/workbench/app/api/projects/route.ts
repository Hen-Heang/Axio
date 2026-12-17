import { NextResponse } from 'next/server';
import { jsonBody, refused, store, storeError, work } from '@/lib/server/context';
import { requestFilter } from '@/lib/server/work/scope';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const { keep } = await requestFilter(request);
  const listed = await store().listProjects();
  return NextResponse.json({ ...listed, projects: listed.projects.filter(project => keep(project.id)) });
}

/**
 * Registers a local directory. Reads nothing inside it. Added while in Work mode, it is
 * a company repository: the person chose to add it there. An existing project is never
 * reclassified here; that is an explicit action in the project's page.
 */
export async function POST(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const result = await store().addProject({ name: body.value['name'], root: body.value['root'] });
  if (!result.ok) return storeError(result.error);
  if ((await requestFilter(request)).mode === 'work') await work().setProjectScope(result.value.id, true);
  return NextResponse.json({ project: result.value }, { status: 201 });
}
