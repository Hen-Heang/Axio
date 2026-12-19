import { NextResponse } from 'next/server';
import { jsonBody, refused, store } from '@/lib/server/context';
import { readPersonalSettings, setProjectsRoot } from '@/lib/server/new-projects';
import { personalOnly } from '@/lib/server/personal';
import { workBoundaries } from '@/lib/server/personal-boundaries';

export const dynamic = 'force-dynamic';

/** The folder new Personal projects are created in. Personal mode only. */
export async function GET(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const scope = await personalOnly(request);
  if (!scope.ok) return scope.response;
  return NextResponse.json({ settings: await readPersonalSettings(store().home) }, { headers: { 'cache-control': 'no-store' } });
}

export async function PUT(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const scope = await personalOnly(request);
  if (!scope.ok) return scope.response;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const result = await setProjectsRoot(body.value['projectsRoot'], store().home, await workBoundaries());
  return result.ok ? NextResponse.json({ settings: result.value }) : NextResponse.json({ error: result.error }, { status: result.status });
}
