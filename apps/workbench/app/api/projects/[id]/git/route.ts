import { NextResponse } from 'next/server';
import { isIdentifier } from '@ax-harness/core';
import { jsonBody, refused, store } from '@/lib/server/context';
import { commit, readChanges, readFileDiff, stage, unstage, type GitResult } from '@/lib/server/git-commit';
import { personalOnly } from '@/lib/server/personal';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

/** A Personal project only: Work mode, and a Work project in Personal mode, are refused here. */
async function personalProject(request: Request, id: string) {
  const scope = await personalOnly(request);
  if (!scope.ok) return { response: scope.response };
  if (!isIdentifier(id)) return { response: NextResponse.json({ error: 'No such project.' }, { status: 404 }) };
  const project = await store().getProject(id);
  if (!project) return { response: NextResponse.json({ error: 'No such project.' }, { status: 404 }) };
  if (!scope.keep(id)) return { response: NextResponse.json({ error: 'Git changes from Axio are for Personal projects only.', code: 'other-mode', mode: 'work' }, { status: 409 }) };
  return { project };
}

function reply<T>(result: GitResult<T>, key: string) {
  return result.ok ? NextResponse.json({ [key]: result.value }, { headers: { 'cache-control': 'no-store' } }) : NextResponse.json({ error: result.error }, { status: result.status });
}

/**
 * Branch, upstream, ahead/behind and each changed file's staged and unstaged state; with
 * `?path=`, that one changed file's diff instead. Reads only.
 */
export async function GET(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const found = await personalProject(request, (await params).id);
  if ('response' in found) return found.response;
  const path = new URL(request.url).searchParams.get('path');
  if (path !== null) return reply(await readFileDiff(found.project, store().home, path), 'diff');
  return reply(await readChanges(found.project, store().home), 'changes');
}

/**
 * `{op:'stage'|'unstage', paths}` or `{op:'commit', message, staged, head}`. Each is one
 * click by the person; a commit must name exactly the staged files and HEAD it confirmed.
 * There is no push, reset, clean or discard.
 */
export async function POST(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const found = await personalProject(request, (await params).id);
  if ('response' in found) return found.response;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const home = store().home;
  switch (body.value['op']) {
    case 'stage': return reply(await stage(found.project, home, body.value['paths']), 'changes');
    case 'unstage': return reply(await unstage(found.project, home, body.value['paths']), 'changes');
    case 'commit': return reply(await commit(found.project, home, { message: body.value['message'], staged: body.value['staged'], head: body.value['head'] }), 'commit');
    default: return NextResponse.json({ error: 'Unknown operation.' }, { status: 400 });
  }
}
