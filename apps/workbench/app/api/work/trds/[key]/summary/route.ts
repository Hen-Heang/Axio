import { NextResponse } from 'next/server';
import { refused, work } from '@/lib/server/context';
import { SUMMARY_FORMATS, type SummaryFormat } from '@/lib/work/summary';

export const dynamic = 'force-dynamic';

/** A summary draft from recorded evidence only. Returned for the person to edit and copy; never sent. */
export async function GET(request: Request, { params }: { params: Promise<{ key: string }> }) {
  const denied = refused(request);
  if (denied) return denied;
  const record = await work().get((await params).key);
  if (!record) return NextResponse.json({ error: 'No such TRD in Axio.' }, { status: 404 });
  const search = new URL(request.url).searchParams;
  const language = search.get('lang') === 'en' ? 'en' : 'ko';
  const requested = search.get('format');
  const format: SummaryFormat = (SUMMARY_FORMATS as readonly string[]).includes(requested ?? '') ? requested as SummaryFormat : 'quick';
  return NextResponse.json({ language, format, text: work().draftSummary(record, language, undefined, format) }, { headers: { 'cache-control': 'no-store' } });
}
