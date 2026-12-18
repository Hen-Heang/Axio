import { NextResponse } from 'next/server';
import { groupRunner, groups, jsonBody, refused, services, store } from '@/lib/server/context';
import { groupView } from '@/lib/server/group-view';
import { personalOnly } from '@/lib/server/personal';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

async function load(request: Request, id: string) {
  const scope = await personalOnly(request);
  if (!scope.ok) return { response: scope.response };
  const group = await groups().get(id);
  if (!group) return { response: NextResponse.json({ error: 'No such group.' }, { status: 404 }) };
  const { projects } = await store().listProjects();
  return { view: groupView(group, new Map(projects.map(project => [project.id, project])), scope.keep) };
}

/** The group's services (only those Axio started for its visible members) and its latest operation. */
export async function GET(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const loaded = await load(request, (await params).id);
  if ('response' in loaded) return loaded.response;
  const ids = new Set(loaded.view.members.map(member => member.projectId));
  return NextResponse.json({
    services: services().list().filter(service => ids.has(service.projectId)),
    run: groupRunner().latest(loaded.view.id),
    busy: groupRunner().isBusy(loaded.view.id),
  }, { headers: { 'cache-control': 'no-store' } });
}

/**
 * `{ op: 'start' | 'stop' | 'restart', projectIds? }`. Each member runs only its own approved
 * command, exactly as from its project page; the request names repositories, never commands.
 */
export async function POST(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const loaded = await load(request, (await params).id);
  if ('response' in loaded) return loaded.response;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const op = body.value['op'];
  const selected = body.value['projectIds'];
  if (selected !== undefined && (!Array.isArray(selected) || selected.some(id => typeof id !== 'string'))) return NextResponse.json({ error: 'Choose repositories of this group.' }, { status: 400 });
  const runner = groupRunner();
  const ids = selected as string[] | undefined;
  const result = op === 'start' ? runner.start(loaded.view, ids) : op === 'stop' ? runner.stop(loaded.view, ids) : op === 'restart' ? runner.restart(loaded.view, ids) : null;
  if (!result) return NextResponse.json({ error: 'Unknown operation.' }, { status: 400 });
  return result.ok ? NextResponse.json({ run: result.value }, { status: 202 }) : NextResponse.json({ error: result.error }, { status: result.status });
}
