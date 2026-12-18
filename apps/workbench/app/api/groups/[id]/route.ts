import { NextResponse } from 'next/server';
import { groups, jsonBody, refused, store } from '@/lib/server/context';
import { groupView } from '@/lib/server/group-view';
import type { GroupOperation } from '@/lib/server/groups';
import { personalOnly } from '@/lib/server/personal';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

const OPERATIONS = new Set(['rename', 'add', 'remove', 'role', 'move', 'primary', 'preview', 'service', 'archive', 'restore']);

export async function GET(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const scope = await personalOnly(request);
  if (!scope.ok) return scope.response;
  const group = await groups().get((await params).id);
  if (!group) return NextResponse.json({ error: 'No such group.' }, { status: 404 });
  const { projects } = await store().listProjects();
  return NextResponse.json({ group: groupView(group, new Map(projects.map(project => [project.id, project])), scope.keep) }, { headers: { 'cache-control': 'no-store' } });
}

/**
 * One change to a group: `{ op, ... }`. Membership changes only edit Axio's own record;
 * removing a repository never touches its folder. A repository from Work is refused.
 */
export async function PATCH(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const scope = await personalOnly(request);
  if (!scope.ok) return scope.response;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  if (typeof body.value['op'] !== 'string' || !OPERATIONS.has(body.value['op'])) return NextResponse.json({ error: 'Unknown change.' }, { status: 400 });
  // A member named by the request must be visible to Personal mode, even to remove it.
  const projectId = body.value['projectId'];
  if (typeof projectId === 'string' && (await store().getProject(projectId)) && !scope.keep(projectId)) {
    return NextResponse.json({ error: 'That repository belongs to Work mode.', code: 'other-mode' }, { status: 409 });
  }
  const changed = await groups().apply((await params).id, body.value as GroupOperation);
  if (!changed.ok) return NextResponse.json({ error: changed.error }, { status: changed.status });
  const { projects } = await store().listProjects();
  return NextResponse.json({ group: groupView(changed.value, new Map(projects.map(project => [project.id, project])), scope.keep) });
}
