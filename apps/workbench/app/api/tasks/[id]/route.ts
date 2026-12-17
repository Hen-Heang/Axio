import { guardTask } from '@/lib/server/work/scope';
import { NextResponse } from 'next/server';
import type { AcceptanceCheckInput, TaskUpdate } from '@ax-harness/core';
import { jsonBody, refused, store, storeError } from '@/lib/server/context';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const other = await guardTask(request, (await params).id);
  if (other) return other;
  const result = await store().getTask((await params).id);
  return result.ok ? NextResponse.json({ task: result.value }) : storeError(result.error);
}

const EDITABLE = ['title', 'description', 'status', 'phase', 'acceptanceChecks'] as const;

/**
 * Applies a person's edit. Only the editable fields are read from the body; anything
 * else in it is ignored, so an edit cannot rename a task's identity or project. The
 * values themselves are checked by core, which also refuses phase moves the
 * lifecycle does not permit.
 */
export async function PATCH(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const other = await guardTask(request, (await params).id);
  if (other) return other;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;

  const update: Record<string, unknown> = {};
  for (const key of EDITABLE) if (body.value[key] !== undefined) update[key] = body.value[key];

  const checks = update['acceptanceChecks'];
  if (checks !== undefined) {
    const wellFormed = Array.isArray(checks) && checks.every(check =>
      check !== null && typeof check === 'object' && !Array.isArray(check) && typeof (check as AcceptanceCheckInput).text === 'string');
    if (!wellFormed) return NextResponse.json({ error: 'Acceptance checks must each have text.' }, { status: 400 });
    update['acceptanceChecks'] = (checks as AcceptanceCheckInput[]).map(check => ({
      ...(check.id !== undefined ? { id: check.id } : {}),
      text: check.text,
      ...(check.state !== undefined ? { state: check.state } : {}),
    }));
  }

  const result = await store().updateTask((await params).id, update as TaskUpdate);
  return result.ok ? NextResponse.json({ task: result.value }) : storeError(result.error);
}
