'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Dialog } from '@/components/dialog';
import { get } from '@/lib/client/api';
import type { AcceptanceCriterion } from '@/lib/work/types';
import type { TrdRow } from '@/lib/work/view';
import { RequirementText } from './requirement-text';

interface PreviewRecord {
  record?: { remote?: { description?: string; acceptanceCriteria?: AcceptanceCriterion[] } | null };
}

/**
 * A quick look at a TRD from My TRDs (Space on a focused title): its requirement and
 * one line per acceptance criterion, read from Axio's local record. It fetches nothing
 * from WE-ADP and changes nothing; Escape closes it and focus returns to the row.
 */
export function TrdPreview({ row, onClose }: { row: TrdRow | null; onClose: () => void }) {
  const [loaded, setLoaded] = useState<{ key: string; record: PreviewRecord | null; error: string | null } | null>(null);

  useEffect(() => {
    if (!row) return;
    let cancelled = false;
    void get<PreviewRecord>(`/api/work/trds/${encodeURIComponent(row.key)}`).then(reply => {
      if (!cancelled) setLoaded({ key: row.key, record: reply.ok ? reply.data : null, error: reply.ok ? null : reply.error });
    });
    return () => { cancelled = true; };
  }, [row]);

  const current = row && loaded?.key === row.key ? loaded : null;
  const criteria = current?.record?.record?.remote?.acceptanceCriteria ?? [];
  const description = current?.record?.record?.remote?.description;
  return (
    <Dialog
      open={row !== null}
      onClose={onClose}
      title={row?.title ?? ''}
      description={row ? `${row.externalId}${row.status ? ` · ${row.status}` : ''}${row.localProject ? ` · ${row.localProject}` : ''}` : undefined}
      testId="trd-preview"
      footer={row ? (
        <>
          <Link href={`/work/${row.key}`} className="inline-flex h-control items-center rounded-md border px-3 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">View requirements</Link>
          {row.workspace ? <Link href={`/tasks/${row.workspace}`} className="inline-flex h-control items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground outline-none hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring">Resume workspace</Link> : null}
        </>
      ) : null}
    >
      {!current ? <p className="text-sm text-muted-foreground" role="status">Loading…</p>
        : current.error ? <p role="alert" className="text-sm text-destructive">{current.error}</p>
        : (
          <div className="grid max-h-[60vh] gap-4 overflow-y-auto pr-1">
            {description ? <RequirementText text={description} />
              : !criteria.length ? <p className="text-sm text-muted-foreground" data-testid="preview-not-loaded">The requirement is not loaded yet. Open the TRD to read it from WE-ADP; this quick look shows only what Axio already has.</p>
              : <p className="text-sm text-muted-foreground">No requirement text was loaded.</p>}
            {criteria.length ? (
              <section aria-label="Acceptance criteria" className="grid gap-1">
                <h3 className="text-sm font-semibold">Acceptance criteria <span className="font-normal text-muted-foreground tabular-nums">· {criteria.length}</span></h3>
                <ol className="divide-y divide-border/70">
                  {criteria.map(criterion => (
                    <li key={criterion.id} className="grid grid-cols-[4rem_minmax(0,1fr)] gap-3 py-2">
                      <span className="pt-0.5 font-mono text-meta text-muted-foreground">{criterion.id}</span>
                      <span className="text-read">{criterion.expected ?? criterion.text}</span>
                    </li>
                  ))}
                </ol>
              </section>
            ) : null}
          </div>
        )}
    </Dialog>
  );
}
