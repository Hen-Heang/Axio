import { NextResponse } from 'next/server';
import { isIdentifier } from '@ax-harness/core';
import { projectActions } from '@/lib/server/actions/project-actions';
import { jsonBody, refused, services, staticPreviews, store } from '@/lib/server/context';
import { personalOnly } from '@/lib/server/personal';
import { isLive } from '@/lib/server/services';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

const WORK_REFUSED = { error: 'The preview pane belongs to Personal projects. Switch to Personal to use it.', code: 'other-mode' } as const;

/** The Personal project the request names, or the response refusing it. */
async function personalProject(request: Request, id: string) {
  const scope = await personalOnly(request);
  if (!scope.ok) return { response: NextResponse.json({ ...WORK_REFUSED, mode: 'personal' }, { status: 409 }) };
  if (!isIdentifier(id)) return { response: NextResponse.json({ error: 'No such project.' }, { status: 404 }) };
  const project = await store().getProject(id);
  if (!project) return { response: NextResponse.json({ error: 'No such project.' }, { status: 404 }) };
  if (!scope.keep(id)) return { response: NextResponse.json({ ...WORK_REFUSED, mode: 'work' }, { status: 409 }) };
  return { project };
}

function projectName<T extends object>(info: T, name: string) {
  return { ...info, projectName: name };
}

/**
 * How this project can be previewed, deciding nothing and starting nothing:
 * - `service`: a service Axio started for it is running and its port answered;
 * - `static`: no run command, and Git lists an index.html at its root (with the running
 *   static preview, if one is);
 * - `command`: the project has a dev/start/serve command; whether the person approved it;
 * - `none`: why not.
 * `?only=version` answers just the static preview's change token, for the pane's auto-refresh.
 */
export async function GET(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const found = await personalProject(request, (await params).id);
  if ('response' in found) return found.response;
  const { project } = found;

  const running = staticPreviews().forProject(project.id);
  if (new URL(request.url).searchParams.get('only') === 'version') {
    return NextResponse.json({ running: Boolean(running), version: running ? await staticPreviews().version(project.id) : null });
  }

  const live = services().list().find(info => info.projectId === project.id && info.service && isLive(info.state) && info.state !== 'stopping' && info.portConfirmed);
  if (live) return NextResponse.json({ strategy: 'service', reason: `${live.label} is running.`, service: projectName(live, project.name) });
  if (running) {
    return NextResponse.json({ strategy: 'static', reason: 'Axio is serving the project’s files.', service: projectName(running, project.name), version: await staticPreviews().version(project.id) });
  }
  if (project.idea) return NextResponse.json({ strategy: 'none', reason: 'This is still an idea: there are no project files to preview yet.' });

  const actions = await projectActions(project, store().home);
  if (!actions.ok) return NextResponse.json({ strategy: 'none', reason: actions.error });
  const run = actions.actions.find(action => action.kind === 'run' && action.service);
  if (run) {
    const approved = run.approval === 'approved';
    return NextResponse.json({
      strategy: 'command',
      reason: approved ? `${run.display} is approved. Start it to preview the project.` : `The project has a run command (${run.display}). Approve it on the project page before Axio runs it.`,
      command: { actionId: run.id, label: run.label, display: run.display, approved },
    });
  }
  const eligible = await staticPreviews().eligible(project);
  return eligible.ok
    ? NextResponse.json({ strategy: 'static', reason: 'The project has an index.html and no run command: Axio can serve its files.' })
    : NextResponse.json({ strategy: 'none', reason: eligible.error });
}

/** `{ op: 'start' | 'stop' }` the project's static preview. Nothing the project defines runs. */
export async function POST(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const found = await personalProject(request, (await params).id);
  if ('response' in found) return found.response;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const op = body.value['op'];
  if (op === 'stop') return NextResponse.json({ service: staticPreviews().stop(found.project.id) });
  if (op !== 'start') return NextResponse.json({ error: 'Unknown operation.' }, { status: 400 });
  // A project with a run command previews through that command, approved by the person.
  if (!staticPreviews().forProject(found.project.id) && !found.project.idea) {
    const actions = await projectActions(found.project, store().home);
    if (actions.ok && actions.actions.some(action => action.kind === 'run' && action.service)) {
      return NextResponse.json({ error: 'This project has a run command. Start that command to preview it.' }, { status: 409 });
    }
  }
  const result = await staticPreviews().start(found.project.id);
  return result.ok
    ? NextResponse.json({ service: projectName(result.value, found.project.name) }, { status: 201 })
    : NextResponse.json({ error: result.error }, { status: result.status });
}
