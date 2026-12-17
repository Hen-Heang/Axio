import { NextResponse } from 'next/server';
import { isIdentifier } from '@ax-harness/core';
import { isActionId, validPort } from '@/lib/server/actions/approvals';
import { projectActions } from '@/lib/server/actions/project-actions';
import { jsonBody, refused, services, store } from '@/lib/server/context';
import { guardProject } from '@/lib/server/work/scope';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

async function project(request: Request, id: string) {
  if (!isIdentifier(id)) return { response: NextResponse.json({ error: 'No such project.' }, { status: 404 }) };
  const other = await guardProject(request, id);
  if (other) return { response: other };
  const found = await store().getProject(id);
  return found ? { project: found } : { response: NextResponse.json({ error: 'No such project.' }, { status: 404 }) };
}

/** The commands this project's metadata suggests, each with whether the person approved it. Runs nothing. */
export async function GET(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const found = await project(request, (await params).id);
  if ('response' in found) return found.response;
  const actions = await projectActions(found.project, store().home);
  return actions.ok ? NextResponse.json(actions) : NextResponse.json({ error: actions.error }, { status: 409 });
}

/**
 * Approves a suggested command as the person read it (`digest` must be the one shown),
 * with an optional port, or withdraws an approval (`revoke: true`). Runs nothing.
 */
export async function POST(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const found = await project(request, (await params).id);
  if ('response' in found) return found.response;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const { actionId, digest, port, revoke } = body.value;
  if (!isActionId(actionId)) return NextResponse.json({ error: 'No such action.' }, { status: 404 });
  if (revoke === true) {
    await services().approvalStore.revoke(found.project.id, actionId);
    return NextResponse.json({ ok: true });
  }
  const checkedPort = validPort(port);
  if (checkedPort === 'invalid') return NextResponse.json({ error: 'Use a port from 1024 to 65535, or leave it empty.' }, { status: 400 });
  const actions = await projectActions(found.project, store().home);
  if (!actions.ok) return NextResponse.json({ error: actions.error }, { status: 409 });
  const action = actions.actions.find(item => item.id === actionId);
  if (!action) return NextResponse.json({ error: 'The project no longer offers this command.' }, { status: 409 });
  if (action.digest !== digest) return NextResponse.json({ error: 'The command changed while you were reading it. Review it again.' }, { status: 409 });
  const approval = await services().approvalStore.approve(found.project.id, actionId, action.digest, action.service ? checkedPort : null);
  return NextResponse.json({ approval });
}
