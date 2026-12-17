import { guardTask } from '@/lib/server/work/scope';
import { NextResponse } from 'next/server';
import { isIdentifier } from '@ax-harness/core';
import { jsonBody, refused, store, storeError } from '@/lib/server/context';
import { qualityPlanView, runningQuality, runTaskQuality } from '@/lib/server/quality-run';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

/** The plan a person must review: gates, exact commands, working directory, digest. */
export async function GET(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const other = await guardTask(request, (await params).id);
  if (other) return other;
  const id = (await params).id;
  if (!isIdentifier(id)) return NextResponse.json({ error: 'No such task.' }, { status: 404 });
  const task = await store().getTask(id);
  if (!task.ok) return storeError(task.error);
  const project = await store().getProject(task.value.projectId);
  if (!project) return NextResponse.json({ error: 'The task’s project is no longer registered.' }, { status: 409 });
  return NextResponse.json({ plan: await qualityPlanView(project, store().home), running: runningQuality() }, { headers: { 'Cache-Control': 'no-store' } });
}

/**
 * Runs the plan the person approved, or one check of it. The body carries only the digest
 * of the plan they reviewed and, for one check, its stage name; the commands themselves
 * are resolved again on the server.
 */
export async function POST(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const other = await guardTask(request, (await params).id);
  if (other) return other;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const id = (await params).id;
  if (!isIdentifier(id)) return NextResponse.json({ error: 'No such task.' }, { status: 404 });
  const stage = body.value['stage'];
  const result = await runTaskQuality(store(), id, body.value['approvedDigest'], stage === undefined ? {} : { stage });
  return result.ok ? NextResponse.json(result.value) : storeError(result.error);
}
