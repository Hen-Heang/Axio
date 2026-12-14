'use client';

import { useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { SessionRecord, TaskRecord } from '@ax-harness/core';
import { Button } from '@ax-harness/reference/components/ui/button';
import { FormError } from '@/components/fields';
import { send } from '@/lib/client/api';
import { formatWhen } from '@/lib/format';

/**
 * The assistant's structured summary. Every line is a claim the assistant made about
 * its own work, so the panel says so; nothing here marks a check as passed.
 */

const SECTIONS: [keyof NonNullable<SessionRecord['result']>, string][] = [
  ['completed', 'Completed'],
  ['changedFiles', 'Files changed'],
  ['decisions', 'Decisions'],
  ['blockers', 'Blockers'],
  ['failedAttempts', 'Failed attempts'],
  ['nextSteps', 'Next steps'],
  ['validation', 'Validation claimed'],
];

export function SessionResult({ session, task }: { session: SessionRecord; task: TaskRecord }) {
  const router = useRouter();
  const headingId = useId();
  const result = session.result;
  const existing = new Set(task.acceptanceChecks.map(check => check.text.trim().toLowerCase()));
  const proposed = result?.proposedChecks.filter(text => !existing.has(text.trim().toLowerCase())) ?? [];
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState<string | null>(null);

  if (!result) {
    return (
      <section aria-labelledby={headingId} className="grid gap-2">
        <h2 id={headingId} className="text-sm font-semibold">Result</h2>
        <p className="text-sm text-muted-foreground">
          No structured result yet. {session.provider === 'manual' ? 'Paste one below the conversation.' : 'Ask for one when the conversation has what you need.'}
        </p>
      </section>
    );
  }

  async function addChecks() {
    if (chosen.size === 0) return;
    setBusy(true);
    setError(null);
    const update = await send<{ task: TaskRecord }>('PATCH', `/api/tasks/${task.id}`, {
      acceptanceChecks: [
        ...task.acceptanceChecks.map(check => ({ id: check.id, text: check.text, state: check.state })),
        ...[...chosen].map(text => ({ text })),
      ],
    });
    setBusy(false);
    if (!update.ok) {
      setError(update.error);
      return;
    }
    setAdded(`Added ${chosen.size} ${chosen.size === 1 ? 'check' : 'checks'} to the task, each unrun.`);
    setChosen(new Set());
    router.refresh();
  }

  return (
    <section aria-labelledby={headingId} className="grid gap-3">
      <div>
        <h2 id={headingId} className="text-sm font-semibold">Result</h2>
        <p className="text-xs text-muted-foreground">
          The assistant’s own summary, {formatWhen(result.producedAt)}. Unverified claims: nothing here has been checked by a run.
        </p>
      </div>
      <dl className="grid gap-2 text-sm">
        <div>
          <dt className="text-xs font-medium text-muted-foreground">Goal</dt>
          <dd className="break-words">{result.goal}</dd>
        </div>
        <div>
          <dt className="text-xs font-medium text-muted-foreground">Reported state</dt>
          <dd>{result.status}</dd>
        </div>
        {SECTIONS.map(([key, label]) => {
          const items = result[key] as string[];
          return (
            <div key={key}>
              <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
              <dd>
                {items.length === 0 ? <span className="text-muted-foreground">None reported</span> : (
                  <ul className="list-disc pl-4">{items.map((item, index) => <li key={index} className="break-words">{item}</li>)}</ul>
                )}
              </dd>
            </div>
          );
        })}
      </dl>

      <fieldset className="grid gap-2 rounded-md border p-2">
        <legend className="px-1 text-xs font-medium">Proposed acceptance checks</legend>
        {result.proposedChecks.length === 0 ? <p className="text-xs text-muted-foreground">None proposed.</p> : null}
        {result.proposedChecks.length > 0 && proposed.length === 0 ? <p className="text-xs text-muted-foreground">All proposed checks are already on the task.</p> : null}
        {proposed.map(text => (
          <label key={text} className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={chosen.has(text)}
              onChange={event => setChosen(current => {
                const next = new Set(current);
                if (event.target.checked) next.add(text);
                else next.delete(text);
                return next;
              })}
            />
            <span className="break-words">{text}</span>
          </label>
        ))}
        {proposed.length > 0 ? (
          <div>
            <Button type="button" size="sm" variant="outline" onClick={addChecks} disabled={busy || chosen.size === 0}>
              {busy ? 'Adding…' : 'Add selected to task'}
            </Button>
          </div>
        ) : null}
        <FormError message={error} />
        {added ? <p aria-live="polite" className="text-xs text-muted-foreground">{added}</p> : null}
      </fieldset>
    </section>
  );
}
