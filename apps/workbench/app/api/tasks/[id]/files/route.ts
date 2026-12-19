import { guardTask } from '@/lib/server/work/scope';
import { NextResponse } from 'next/server';
import { isIdentifier } from '@ax-harness/core';
import { refused, store } from '@/lib/server/context';
import { listProjectFiles, readProjectFile } from '@/lib/server/project-files';

export const dynamic = 'force-dynamic';

interface Context { params: Promise<{ id: string }> }

const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * The task project's files, read-only: the list without `path`, one file's text with
 * it. The path is only looked up in Git's list of the project; see project-files.ts.
 */
export async function GET(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const other = await guardTask(request, (await params).id);
  if (other) return other;

  const id = (await params).id;
  if (!isIdentifier(id)) return NextResponse.json({ error: 'No such task.' }, { status: 404 });
  const taskResult = await store().getTask(id);
  if (!taskResult.ok) return NextResponse.json({ error: taskResult.error.message }, { status: taskResult.error.code === 'not-found' ? 404 : 500 });
  const project = await store().getProject(taskResult.value.projectId);
  if (!project) return NextResponse.json({ error: 'The task project is no longer registered.' }, { status: 404 });

  const path = new URL(request.url).searchParams.get('path');
  if (path === null) {
    const result = await listProjectFiles(project, store().home);
    if (!result.ok) return NextResponse.json({ error: result.reason }, { status: result.reason === 'root-unavailable' ? 409 : 503, headers: NO_STORE });
    return NextResponse.json({ files: result.files, truncated: result.truncated, project: project.id }, { headers: NO_STORE });
  }

  if (path.length > 512 || path.includes('\u0000')) return NextResponse.json({ error: 'not-listed' }, { status: 404, headers: NO_STORE });
  const result = await readProjectFile(project, store().home, path);
  if (!result.ok) {
    const status = result.reason === 'root-unavailable' ? 409
      : result.reason === 'not-listed' || result.reason === 'missing' ? 404
      : result.reason === 'too-large' || result.reason === 'binary' || result.reason === 'not-a-file' || result.reason === 'outside-project' ? 422
      : 503;
    return NextResponse.json({ error: result.reason, ...(result.size === undefined ? {} : { size: result.size }) }, { status, headers: NO_STORE });
  }
  return NextResponse.json(result.file, { headers: NO_STORE });
}
