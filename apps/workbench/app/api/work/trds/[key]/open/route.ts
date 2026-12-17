import { refused, work } from '@/lib/server/context';
import { respond } from '@/lib/server/work/respond';

/** Opens the TRD as an Axio task in its mapped project (created the first time). Starts nothing. */
export async function POST(request: Request, { params }: { params: Promise<{ key: string }> }) {
  const denied = refused(request);
  if (denied) return denied;
  return respond(await work().open((await params).key));
}
