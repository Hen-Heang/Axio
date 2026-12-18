import { NextResponse } from 'next/server';
import { isIdentifier } from '@ax-harness/core';
import { refused, store } from '@/lib/server/context';
import { checkProjectRoot, sameRoot } from '@/lib/server/roots';
import { guardProject } from '@/lib/server/work/scope';
import { findTestReports } from '@/lib/server/work/test-reports';

export const dynamic = 'force-dynamic';

/**
 * JUnit XML reports a build already wrote in this project's standard report folders,
 * parsed as text. Read-only: runs nothing, follows no link, reads nothing outside the
 * registered root (lib/server/work/test-reports.ts).
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = refused(request);
  if (denied) return denied;
  const id = (await params).id;
  if (!isIdentifier(id)) return NextResponse.json({ error: 'No such project.' }, { status: 404 });
  const other = await guardProject(request, id);
  if (other) return other;
  const project = await store().getProject(id);
  if (!project) return NextResponse.json({ error: 'No such project.' }, { status: 404 });
  const checked = await checkProjectRoot(project.root, store().home);
  if (!checked.ok || !sameRoot(checked.root, project.root)) return NextResponse.json({ error: 'The project folder is missing or has moved.' }, { status: 409 });
  try {
    return NextResponse.json(await findTestReports(checked.root), { headers: { 'cache-control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'The project folder could not be read.' }, { status: 409 });
  }
}
