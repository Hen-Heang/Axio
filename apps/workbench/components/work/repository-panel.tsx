'use client';

import Link from 'next/link';
import { useId, useState } from 'react';
import { AlertTriangle, FolderGit2, Plus, Search } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { cn } from '@ax-harness/reference/lib/utils';
import { openAddProject } from '@/components/add-project-dialog';
import { FormError } from '@/components/fields';
import { send } from '@/lib/client/api';
import { shortPath } from '@/lib/format';
import { repositoryLabel, type MatchResult, type RankedCandidate } from '@/lib/work/matching';

/**
 * Where a TRD's repository stands, in one compact panel: a suggestion with its reasons
 * and Confirm / Choose another, several candidates to pick from, or nothing connected.
 * A suggestion is never applied without the person's click. A confirmed mapping is
 * shown in the TRD's header instead, so this panel is absent then.
 */
export function RepositoryPanel({ recordKey, match, named, onChoose, onDone }: {
  recordKey: string;
  match: MatchResult;
  /** The external project, for "Use for future TRDs from …". */
  named: string | null;
  onChoose: () => void;
  onDone: () => void;
}) {
  const ids = { scope: useId(), heading: useId() };
  const best = match.candidates[0];
  // Wider memory only when the suggestion already came from this project's earlier choice.
  const fromProject = !!best?.reasons[0]?.startsWith('Previously connected');
  const [remember, setRemember] = useState<'trd' | 'project'>(fromProject ? 'project' : 'trd');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm(entry: RankedCandidate) {
    setBusy(true);
    setError(null);
    const target = entry.candidate.projectId ? { projectId: entry.candidate.projectId } : { repositoryId: entry.candidate.repositoryId };
    const reply = await send('POST', `/api/work/trds/${recordKey}/map`, { ...target, module: entry.module, remember: named ? remember === 'project' : false });
    setBusy(false);
    if (reply.ok) onDone();
    else setError(reply.error);
  }

  async function chooseAnother() {
    if (best && match.state === 'suggested') {
      const reply = await send('POST', `/api/work/trds/${recordKey}/match`, { reject: best.candidate.key });
      if (!reply.ok) { setError(reply.error); return; }
    }
    onChoose();
  }

  const scope = named ? (
    <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1 text-body-sm text-muted-foreground">
      <legend className="sr-only">Remember this choice</legend>
      <label className="flex items-center gap-1.5"><input type="radio" name={ids.scope} checked={remember === 'trd'} onChange={() => setRemember('trd')} />Use for this TRD only</label>
      <label className="flex items-center gap-1.5"><input type="radio" name={ids.scope} checked={remember === 'project'} onChange={() => setRemember('project')} />Use for future TRDs from {named}</label>
    </fieldset>
  ) : null;

  return (
    <section aria-labelledby={ids.heading} className="grid gap-3 rounded-lg border p-4" data-testid="repository-panel" data-state={match.state}>
      {match.state === 'suggested' && best ? (
        <>
          <div className="grid gap-1">
            <h2 id={ids.heading} className="text-meta font-medium text-muted-foreground">Suggested repository</h2>
            <Candidate entry={best} />
          </div>
          {scope}
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" onClick={() => confirm(best)} disabled={busy}>{busy ? 'Connecting…' : 'Confirm'}</Button>
            <Button type="button" size="sm" variant="outline" onClick={chooseAnother} disabled={busy}>Choose another</Button>
          </div>
        </>
      ) : match.state === 'ambiguous' ? (
        <>
          <h2 id={ids.heading} className="text-sm font-medium">Several repositories may match. Choose one.</h2>
          <ul className="grid gap-2" aria-label="Possible repositories">
            {match.candidates.map(entry => (
              <li key={entry.candidate.key} className="flex flex-wrap items-start justify-between gap-2 rounded-md border px-3 py-2">
                <Candidate entry={entry} />
                <Button type="button" size="sm" variant="outline" onClick={() => confirm(entry)} disabled={busy} aria-label={`Use ${repositoryLabel(entry.candidate.name, entry.candidate.buildName)}${entry.module ? ` / ${entry.module}` : ''}`}>Use this</Button>
              </li>
            ))}
          </ul>
          {scope}
          <div className="flex flex-wrap gap-2"><Button type="button" size="sm" variant="ghost" onClick={onChoose}>Choose another</Button></div>
        </>
      ) : match.state === 'missing' || match.state === 'conflict' ? (
        <>
          <h2 id={ids.heading} className="flex items-start gap-2 text-sm font-medium"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />{match.problem}</h2>
          {best ? <Candidate entry={best} /> : null}
          <div className="flex flex-wrap gap-2">
            {match.state === 'conflict' && best ? <Button type="button" size="sm" onClick={() => confirm(best)} disabled={busy}>Confirm again</Button> : null}
            <Button type="button" size="sm" variant="outline" onClick={onChoose}>Choose a repository</Button>
          </div>
        </>
      ) : (
        <>
          <h2 id={ids.heading} className="text-sm font-medium">No repository connected.</h2>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={onChoose}><Search className="size-4" aria-hidden />Find repository</Button>
            <Button type="button" size="sm" variant="outline" onClick={openAddProject}><Plus className="size-4" aria-hidden />Add repository</Button>
            <Link href="/projects?view=discover" className="inline-flex h-control-compact items-center rounded-md px-2 text-body-sm text-muted-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">Discover repositories…</Link>
          </div>
        </>
      )}
      <FormError message={error} />
    </section>
  );
}

function Candidate({ entry }: { entry: RankedCandidate }) {
  return (
    <div className="grid min-w-0 gap-1">
      <p className="flex min-w-0 items-center gap-1.5 text-sm font-medium">
        <FolderGit2 className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="truncate">{repositoryLabel(entry.candidate.name, entry.candidate.buildName)}{entry.module ? ` / ${entry.module}` : ''}</span>
        {!entry.candidate.projectId ? <span className="rounded border px-1 text-meta font-normal text-muted-foreground" title="Found by discovery; confirming registers it as a Work repository.">Not added yet</span> : null}
      </p>
      <p className="truncate font-mono text-meta text-muted-foreground" title={entry.candidate.root}>{shortPath(entry.candidate.root)}</p>
      {entry.reasons.length ? (
        <ul className={cn('grid gap-0.5 text-body-sm text-muted-foreground')} aria-label="Reasons">
          {entry.reasons.map(reason => <li key={reason}>· {reason}</li>)}
        </ul>
      ) : null}
    </div>
  );
}
