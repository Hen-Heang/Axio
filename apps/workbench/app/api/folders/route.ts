import { NextResponse } from 'next/server';
import { listFolders, startingPlaces } from '@/lib/server/folders';
import { refused } from '@/lib/server/context';

export const dynamic = 'force-dynamic';

/**
 * The Add project folder browser. Without `path`: the starting places (home and drives).
 * With one: the names of the folders inside it, never files. Read-only, behind the same
 * token, Host and Origin checks as every route.
 */
export async function GET(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const path = new URL(request.url).searchParams.get('path');
  if (path === null || path === '') return NextResponse.json(await startingPlaces());
  const result = await listFolders(path);
  return result.ok ? NextResponse.json(result.value) : NextResponse.json({ error: result.message }, { status: 400 });
}
