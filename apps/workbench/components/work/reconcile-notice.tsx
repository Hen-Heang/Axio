'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { CheckCircle2, Archive } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { send } from '@/lib/client/api';
import { RECONCILE_ACTION_LABEL, type Reconciled } from '@/lib/work/reconcile';

/**
 * WE-ADP's status and the local evidence, side by side (lib/work/reconcile.ts), with the
 * actions that fit. Archiving is local to Axio: nothing is sent to WE-ADP and nothing is
 * deleted. No action here records a result or marks a criterion verified.
 */
export function ReconcileNotice({ recordKey, state, reviewEvidence, continueHref, compact = false }: {
  recordKey: string;
  state: Reconciled;
  /** Where the evidence is reviewed: a link, or a handler on the TRD page itself. */
  reviewEvidence: string | (() => void);
  /** The workspace's Verify view, when the TRD has a workspace. */
  continueHref: string | null;
  compact?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function archive(archived: boolean) {
    setBusy(true);
    setError(null);
    const reply = await send('PATCH', `/api/work/trds/${encodeURIComponent(recordKey)}`, { archived });
    setBusy(false);
    if (!reply.ok) setError(reply.error);
    else router.refresh();
  }

  const size = compact ? 'sm' : 'sm';
  return (
    <section aria-label="Official status and local evidence" data-testid="reconcile" data-state={state.id} className="grid gap-1.5 rounded-md border px-3 py-2.5">
      <p className="flex items-center gap-2 text-sm font-medium">
        {state.id === 'archived' ? <Archive className="size-4 text-muted-foreground" aria-hidden /> : <CheckCircle2 className="size-4 text-muted-foreground" aria-hidden />}
        {state.headline}
      </p>
      <p className="text-body-sm leading-relaxed text-muted-foreground">{state.detail}</p>
      <div className="mt-1 flex flex-wrap gap-2">
        {state.actions.map((action, index) => {
          const variant = index === 0 ? 'default' : 'outline';
          const label = RECONCILE_ACTION_LABEL[action];
          if (action === 'review-evidence') {
            return typeof reviewEvidence === 'string'
              ? <Button key={action} asChild size={size} variant={variant}><Link href={reviewEvidence}>{label}</Link></Button>
              : <Button key={action} type="button" size={size} variant={variant} onClick={reviewEvidence}>{label}</Button>;
          }
          if (action === 'continue-verification') {
            if (!continueHref) return null;
            return <Button key={action} asChild size={size} variant={variant}><Link href={continueHref}>{label}</Link></Button>;
          }
          return (
            <Button key={action} type="button" size={size} variant={variant} disabled={busy} onClick={() => void archive(action === 'archive')}
              title={action === 'archive' ? 'Put it away in Axio. WE-ADP is unchanged, and every result and note is kept.' : 'Bring it back to Continue working and Review.'}>
              {label}
            </Button>
          );
        })}
      </div>
      {error ? <p role="alert" className="text-body-sm text-destructive">{error}</p> : null}
    </section>
  );
}
