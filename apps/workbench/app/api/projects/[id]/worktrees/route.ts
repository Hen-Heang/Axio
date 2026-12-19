import { NextResponse } from 'next/server';
import { isIdentifier } from '@ax-harness/core';
import { refused, store } from '@/lib/server/context';
import { personalOnly } from '@/lib/server/personal';
import { otherWorktrees } from '@/lib/server/worktrees';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

/** The project's other Git worktrees and how many files each has changed. Personal only, read-only. */
export async function GET(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const scope = await personalOnly(request);
  if (!scope.ok) return scope.response;
  const id = (await params).id;
  if (!isIdentifier(id) || !scope.keep(id)) return NextResponse.json({ error: 'No such project.' }, { status: 404 });
  const { projects } = await store().listProjects();
  const project = projects.find(entry => entry.id === id);
  if (!project) return NextResponse.json({ error: 'No such project.' }, { status: 404 });
  const result = await otherWorktrees(project, store().home, projects.filter(entry => scope.keep(entry.id)));
  return result.ok
    ? NextResponse.json({ worktrees: result.worktrees }, { headers: { 'cache-control': 'no-store' } })
    : NextResponse.json({ error: result.reason }, { status: 409 });
}
