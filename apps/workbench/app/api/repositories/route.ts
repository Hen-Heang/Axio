import { NextResponse } from 'next/server';
import { jsonBody, refused, repositories, work } from '@/lib/server/context';
import { requestFilter } from '@/lib/server/work/scope';

export const dynamic = 'force-dynamic';

/*
 * The local repository index of the current mode: its scan folders, the repositories
 * registered or discovered in it, and the last scan. Local only: nothing here is sent
 * anywhere. Discovery runs only on the person's click, over the folders they added.
 */

export async function GET(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const { mode, keep } = await requestFilter(request);
  const service = repositories();
  const [index, { rows }] = await Promise.all([service.read(), service.rows(mode, keep)]);
  return NextResponse.json({
    mode,
    scanFolders: index.scanFolders.filter(folder => folder.mode === mode),
    lastScan: index.lastScan[mode] ?? null,
    running: service.isRunning(mode),
    rows,
  }, { headers: { 'cache-control': 'no-store' } });
}

/** `action`: add-folder / remove-folder (`path`), discover, cancel, connect (`id`), forget-missing (`id`). */
export async function POST(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const { mode, keep } = await requestFilter(request);
  const service = repositories();
  const action = body.value['action'];
  const reply = <T,>(result: { ok: true; value: T } | { ok: false; status: number; error: string }) =>
    result.ok ? NextResponse.json({ value: result.value }) : NextResponse.json({ error: result.error }, { status: result.status });
  switch (action) {
    case 'add-folder': return reply(await service.addScanFolder(body.value['path'], mode));
    case 'remove-folder': return reply(await service.removeScanFolder(body.value['path'], mode));
    case 'discover': return reply(await service.discover(mode));
    case 'cancel': return NextResponse.json({ value: service.cancel(mode) });
    case 'forget-missing': return reply(await service.forgetMissing(body.value['id'], mode));
    case 'connect': {
      const connected = await service.connect(body.value['id'], mode, keep);
      // Found under a Work scan folder: registered as Work, so it is listed in Work mode only.
      if (connected.ok && mode === 'work') await work().setProjectScope(connected.value.id, true);
      return reply(connected.ok ? { ok: true as const, value: { id: connected.value.id, name: connected.value.name } } : connected);
    }
    default: return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
  }
}
