import { NextResponse } from 'next/server';
import { isIdentifier } from '@ax-harness/core';
import { jsonBody, refused, store } from '@/lib/server/context';
import { availableApps, isAppId, openWith } from '@/lib/server/open-app';
import { checkProjectRoot, sameRoot } from '@/lib/server/roots';
import { guardProject } from '@/lib/server/work/scope';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

/** The applications this computer has for opening a project folder. Opens nothing. */
export async function GET(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  return NextResponse.json({ apps: (await availableApps()).map(({ id, label }) => ({ id, label })) });
}

/** `{ app }`: opens the project's registered folder in that application. The folder comes from the record, never the request. */
export async function POST(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const id = (await params).id;
  if (!isIdentifier(id)) return NextResponse.json({ error: 'No such project.' }, { status: 404 });
  const other = await guardProject(request, id);
  if (other) return other;
  const project = await store().getProject(id);
  if (!project) return NextResponse.json({ error: 'No such project.' }, { status: 404 });
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const appId = body.value['app'];
  if (!isAppId(appId)) return NextResponse.json({ error: 'Unknown application.' }, { status: 400 });
  const app = (await availableApps()).find(item => item.id === appId);
  if (!app) return NextResponse.json({ error: 'That application is not installed.' }, { status: 409 });
  const checked = await checkProjectRoot(project.root, store().home);
  if (!checked.ok || !sameRoot(checked.root, project.root)) return NextResponse.json({ error: 'The project folder is missing or has moved.' }, { status: 409 });
  const opened = await openWith(app, checked.root);
  return opened.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: opened.error }, { status: 500 });
}
