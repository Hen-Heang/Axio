import { FileDiff } from 'lucide-react';
import { StatusIndicator } from '@/components/page';
import { suggestNext, verification } from '@/lib/resume';
import { ViewLink } from '@/components/workspace-views';

/**
 * A Personal task's Verify, after the checks: what changed and the one next step. Facts
 * from Git and the recorded run only; the step is a suggestion and runs nothing.
 */
export function PersonalVerifySummary({ changed, files, run, blockers }: {
  changed: number | null;
  files: string[];
  run: { finalStatus: 'pass' | 'fail' | 'incomplete' | null; current: boolean } | { state: 'none' | 'unavailable' };
  blockers: number | null;
}) {
  const checks = verification('state' in run ? run : { state: 'attached', ...run });
  // A failed check comes first; acceptance blockers matter once nothing is failing.
  const suggested = suggestNext({ checks: checks.tone, changed });
  const next = checks.tone !== 'danger' && blockers ? `Resolve ${blockers} acceptance blocker${blockers === 1 ? '' : 's'} (Advanced)` : suggested;
  return (
    <section aria-labelledby="verify-summary-heading" className="grid gap-3">
      <h2 id="verify-summary-heading" className="text-sm font-semibold">Changes and next step</h2>
      <dl className="grid gap-2 text-sm">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <dt className="w-24 shrink-0 text-muted-foreground">Changed</dt>
          <dd className="min-w-0 flex-1">
            {changed === null ? 'Unavailable: Git could not be read.' : changed === 0 ? 'No uncommitted changes.' : `${changed} file${changed === 1 ? '' : 's'}`}
            {files.length ? <ul aria-label="Changed files" className="mt-1 grid gap-0.5 font-mono text-xs text-muted-foreground">{files.map(file => <li key={file} className="truncate">{file}</li>)}</ul> : null}
            {changed ? <span className="mt-1 flex items-center gap-1 text-xs"><FileDiff className="size-3.5" aria-hidden /><ViewLink view="changes">View changes</ViewLink></span> : null}
          </dd>
        </div>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <dt className="w-24 shrink-0 text-muted-foreground">Checks</dt>
          <dd><StatusIndicator tone={checks.tone}>{checks.label}</StatusIndicator></dd>
        </div>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <dt className="w-24 shrink-0 text-muted-foreground">Next</dt>
          <dd className="font-medium" data-testid="verify-next">{next}</dd>
        </div>
      </dl>
    </section>
  );
}
