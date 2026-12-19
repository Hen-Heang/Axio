import { NextResponse } from 'next/server';
import { isIdentifier } from '@ax-harness/core';
import { forgetDisplayGitReads } from '@/lib/server/git-reads';
import { jsonBody, refused, store } from '@/lib/server/context';
import { createFromIdea } from '@/lib/server/new-projects';
import { personalOnly } from '@/lib/server/personal';
import { workBoundaries } from '@/lib/server/personal-boundaries';
import { approvedText, readPlan } from '@/lib/server/plans';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

/**
 * Creates the folder for an idea whose plan the person approved: one new empty folder in
 * the Personal projects root, optional git init, PLAN.md, then the idea becomes the
 * project. Every step is reported. Personal mode only.
 */
export async function POST(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const scope = await personalOnly(request);
  if (!scope.ok) return scope.response;
  const id = (await params).id;
  if (!isIdentifier(id)) return NextResponse.json({ error: 'No such idea.' }, { status: 404 });
  const project = await store().getProject(id);
  if (!project || !scope.keep(id)) return NextResponse.json({ error: 'No such idea.' }, { status: 404 });
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const taskId = body.value['taskId'];
  if (typeof taskId !== 'string') return NextResponse.json({ error: 'Name the task whose plan was approved.' }, { status: 400 });
  const task = await store().getTask(taskId);
  if (!task.ok || task.value.projectId !== id) return NextResponse.json({ error: 'No such task for this idea.' }, { status: 404 });
  const plan = approvedText(await readPlan(store().home, taskId));
  if (!plan) return NextResponse.json({ error: 'Approve a plan first.' }, { status: 409 });
  const result = await createFromIdea(store(), project, { folderName: body.value['folderName'], gitInit: body.value['gitInit'], planText: plan }, await workBoundaries());
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  forgetDisplayGitReads(result.value.root);
  return NextResponse.json(result.value, { status: result.value.project ? 201 : 207 });
}
