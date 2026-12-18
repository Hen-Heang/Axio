'use client';

import { useRouter } from 'next/navigation';
import type { CriterionState } from '@/lib/work/issues';
import type { WorkRecord } from '@/lib/work/types';
import { TrdIssues } from './trd-issues';

/**
 * The TRD's issues inside the task drawer, so grouping, choosing the current issue and
 * moving to the next one happen without leaving the workspace. The same editor as the
 * TRD page: suggestions are local and the person confirms them; every criterion stays.
 */
export function DrawerIssues({ record, states, verifyHref }: { record: WorkRecord; states: Readonly<Record<string, CriterionState>>; verifyHref: string }) {
  const router = useRouter();
  return <TrdIssues record={record} states={states} onVerify={() => router.push(verifyHref)} />;
}
