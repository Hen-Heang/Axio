import { NextResponse } from 'next/server';
import { jsonBody, refused, store, storeError } from '@/lib/server/context';
import { personalOnly } from '@/lib/server/personal';

export const dynamic = 'force-dynamic';

/**
 * Records a new idea as a Personal project with no folder yet, so it can be planned
 * read-only. Creates nothing outside Axio's own data home. Personal mode only.
 */
export async function POST(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const scope = await personalOnly(request);
  if (!scope.ok) return scope.response;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const result = await store().addIdeaProject({ name: body.value['name'] });
  return result.ok ? NextResponse.json({ project: result.value }, { status: 201 }) : storeError(result.error);
}
