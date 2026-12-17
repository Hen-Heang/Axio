import { NextResponse } from 'next/server';
import { refused, work } from '@/lib/server/context';
import { respond } from '@/lib/server/work/respond';

export const dynamic = 'force-dynamic';

/** The TRDs Axio holds for the active source (and manual imports). Reads no network. */
export async function GET(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const { records, info, unreadable } = await work().listRecords();
  return NextResponse.json({ records, info, unreadable, sync: await work().work.getSync() }, { headers: { 'cache-control': 'no-store' } });
}

/** Refresh the assigned-TRD list from the active source. Read only. */
export async function POST(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  return respond(await work().refreshList());
}
