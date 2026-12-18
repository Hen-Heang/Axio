import { NextResponse } from 'next/server';
import { requestFilter } from './work/scope';

/*
 * Personal-only features (project groups, the unified workspace) answer only a request
 * made in Personal mode, and only about Personal projects. The check is here, on the
 * server: hiding a control in Work mode is not the boundary.
 */
export async function personalOnly(request: Request): Promise<{ ok: true; keep: (projectId: string) => boolean } | { ok: false; response: NextResponse }> {
  const { mode, keep } = await requestFilter(request);
  if (mode !== 'personal') {
    return { ok: false, response: NextResponse.json({ error: 'Project groups belong to Personal mode. Switch to Personal to use them.', code: 'other-mode', mode: 'personal' }, { status: 409 }) };
  }
  return { ok: true, keep };
}
