import { guardTask } from '@/lib/server/work/scope';
import { NextResponse } from 'next/server';
import { isIdentifier } from '@ax-harness/core';
import { refused, store, storeError } from '@/lib/server/context';
import { taskHandoff } from '@/lib/server/task-review';

export const dynamic = 'force-dynamic';

/** A structured handoff built from the task's records. Nothing is written. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = refused(request);
  if (denied) return denied;
  const other = await guardTask(request, (await params).id);
  if (other) return other;
  const id = (await params).id;
  if (!isIdentifier(id)) return NextResponse.json({ error: 'No such task.' }, { status: 404 });
  const result = await taskHandoff(store(), id);
  return result.ok ? NextResponse.json(result.value, { headers: { 'Cache-Control': 'no-store' } }) : storeError(result.error);
}
