import { NextResponse } from 'next/server';
import { jsonBody, refused, work } from '@/lib/server/context';
import { recordView, respond } from '@/lib/server/work/respond';

type Context = { params: Promise<{ key: string }> };

/** Module folders of a registered Work repository (`?projectId=`), to choose from. */
export async function GET(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const result = await work().modules(new URL(request.url).searchParams.get('projectId'));
  return result.ok ? NextResponse.json({ modules: result.value }) : NextResponse.json({ error: result.error }, { status: result.status });
}

/**
 * The person's confirmed local repository (and module) for this TRD. With `remove: true`
 * the mapping is removed instead; `forget: true` also forgets it for the WE-ADP project.
 */
export async function POST(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  if (body.value['remove'] === true) return respond(await work().unmap((await params).key, body.value['forget'] === true), recordView);
  return respond(await work().map((await params).key, {
    projectId: body.value['projectId'], repositoryId: body.value['repositoryId'], module: body.value['module'], remember: body.value['remember'], reclassify: body.value['reclassify'],
  }), recordView);
}
