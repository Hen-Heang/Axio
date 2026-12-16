import { NextResponse } from 'next/server';
import { jsonBody, refused, store, storeError } from '@/lib/server/context';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  // `home` is where records are kept, shown in Settings → General; this route is local and token-checked.
  return NextResponse.json({ settings: await store().getSettings(), home: store().home });
}

/** The one setting: whether the workbench may start the person's Claude Code. */
export async function PUT(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const enabled = body.value['claudeCodeEnabled'];
  if (typeof enabled !== 'boolean') return NextResponse.json({ error: 'claudeCodeEnabled must be true or false.' }, { status: 400 });
  const result = await store().setClaudeCodeEnabled(enabled);
  return result.ok ? NextResponse.json({ settings: result.value }) : storeError(result.error);
}
