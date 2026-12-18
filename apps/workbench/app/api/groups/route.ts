import { NextResponse } from 'next/server';
import { groups, jsonBody, refused, store } from '@/lib/server/context';
import { groupView } from '@/lib/server/group-view';
import { personalOnly } from '@/lib/server/personal';

export const dynamic = 'force-dynamic';

/** Personal project groups, as Personal mode may see them. Refused in Work mode. */
export async function GET(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const scope = await personalOnly(request);
  if (!scope.ok) return scope.response;
  const [{ groups: all, unreadable }, { projects }] = await Promise.all([groups().list(), store().listProjects()]);
  const byId = new Map(projects.map(project => [project.id, project]));
  return NextResponse.json({ groups: all.map(group => groupView(group, byId, scope.keep)), unreadable }, { headers: { 'cache-control': 'no-store' } });
}

/** Creates a group from registered Personal repositories. No folder is touched. */
export async function POST(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const scope = await personalOnly(request);
  if (!scope.ok) return scope.response;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const created = await groups().create({ name: body.value['name'], members: body.value['members'] });
  if (!created.ok) return NextResponse.json({ error: created.error }, { status: created.status });
  const { projects } = await store().listProjects();
  return NextResponse.json({ group: groupView(created.value, new Map(projects.map(project => [project.id, project])), scope.keep) }, { status: 201 });
}
