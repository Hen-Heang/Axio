import { guardTask } from '@/lib/server/work/scope';
import { NextResponse } from 'next/server';
import { isIdentifier } from '@ax-harness/core';
import { refused, store } from '@/lib/server/context';
import { forgetDisplayGitReads } from '@/lib/server/git-reads';
import { taskChanges } from '@/lib/server/task-changes';

export const dynamic = 'force-dynamic';

interface Context { params: Promise<{ id: string }> }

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

  const url = new URL(request.url);
  const selectedPath = url.searchParams.get('file') ?? undefined;
  if (selectedPath !== undefined && (selectedPath.length > 512 || selectedPath.includes('\u0000'))) {
    return NextResponse.json({ error: 'The selected file path is invalid.' }, { status: 400 });
  }

  if (url.searchParams.get('fresh') === '1') forgetDisplayGitReads(project.root);
  const review = await store().getReview(id);
  const result = await taskChanges(project, store().home, selectedPath, review.ok ? review.value.baseline : null);
  if (!result.ok) {
    const status = result.reason === 'file-not-changed' ? 404 : result.reason === 'root-unavailable' ? 409 : 503;
    return NextResponse.json({ error: result.reason }, { status, headers: { 'Cache-Control': 'no-store' } });
  }
  return NextResponse.json(result.snapshot, { headers: { 'Cache-Control': 'no-store' } });
}
