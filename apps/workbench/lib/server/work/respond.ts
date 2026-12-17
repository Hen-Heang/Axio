import { NextResponse } from 'next/server';
import type { WorkResult } from './service';
import type { WorkRecord } from './work-store';
import { recordReadiness, unresolvedReview } from './service';

/** A route's answer for a WorkResult. Error text is written by Axio, never relay output. */
export function respond<T>(result: WorkResult<T>, shape: (value: T) => unknown = value => value, status = 200): NextResponse {
  return result.ok
    ? NextResponse.json(shape(result.value), { status, headers: { 'cache-control': 'no-store' } })
    : NextResponse.json({ error: result.error }, { status: result.status });
}

/** What the browser sees of a record: everything but nothing it does not need. */
export function recordView(record: WorkRecord) {
  return { record, readiness: recordReadiness(record), unresolvedReview: unresolvedReview(record) };
}
