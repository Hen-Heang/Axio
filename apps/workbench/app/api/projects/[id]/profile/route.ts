import { NextResponse } from 'next/server';
import { isIdentifier } from '@ax-harness/core';
import { refused, store } from '@/lib/server/context';
import { repoProfile } from '@/lib/server/repo-profile';
import { guardProject } from '@/lib/server/work/scope';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

/** What the repository's own metadata declares and its Git state. Runs nothing of the project. */
export async function GET(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const id = (await params).id;
  if (!isIdentifier(id)) return NextResponse.json({ error: 'No such project.' }, { status: 404 });
  const other = await guardProject(request, id);
  if (other) return other;
  const project = await store().getProject(id);
  if (!project) return NextResponse.json({ error: 'No such project.' }, { status: 404 });
  return NextResponse.json({ profile: await repoProfile(project.root, store().home) }, { headers: { 'cache-control': 'no-store' } });
}
