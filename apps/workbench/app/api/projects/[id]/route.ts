import { NextResponse } from 'next/server';
import { isIdentifier } from '@ax-harness/core';
import { groups, refused, services, staticPreviews, store, terminals, work } from '@/lib/server/context';
import { removeProject } from '@/lib/server/remove-project';
import { isLive } from '@/lib/server/services';
import { guardProject } from '@/lib/server/work/scope';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

/**
 * Removes a project from Axio (lib/server/remove-project.ts). Only Axio's records change:
 * the folder on disk is untouched, and the project's tasks are kept. `?close=1` (sent by the
 * confirmation dialog, which says so) first closes its terminals and stops its services.
 */
export async function DELETE(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const id = (await params).id;
  if (!isIdentifier(id)) return NextResponse.json({ error: 'No such project.' }, { status: 404 });
  const other = await guardProject(request, id);
  if (other) return other;
  const result = await removeProject({
    store: store(),
    terminals: () => terminals().listAll(),
    services: () => services().list().map(service => ({ id: service.id, projectId: service.projectId, live: isLive(service.state) })),
    closeTerminal: terminalId => { terminals().close(terminalId); },
    stopService: serviceId => { services().stop(serviceId); },
    forgetTrds: projectId => work().forgetProject(projectId),
    forgetApprovals: projectId => services().approvalStore.forget(projectId),
    forgetGroups: projectId => groups().forgetProject(projectId),
  }, id, { closeRunning: new URL(request.url).searchParams.get('close') === '1' });
  // Its static preview (a file server in this process, nothing the project started) closes with it.
  if (result.ok) staticPreviews().stop(id);
  return result.ok ? NextResponse.json(result.value) : NextResponse.json({ error: result.error }, { status: result.status });
}
