'use client';

import { useState, type ReactNode, type SubmitEvent } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Pencil, Undo2 } from 'lucide-react';
import type { AcceptanceCheck, TaskRecord } from '@ax-harness/core';
import { Button } from '@ax-harness/reference/components/ui/button';
import { Field, FormError, Select, TextArea, TextInput } from '@/components/fields';
import { send } from '@/lib/client/api';
import { formatWhen } from '@/lib/format';

const STATUSES: TaskRecord['status'][] = ['open', 'blocked', 'done', 'abandoned'];
const CHECK_STATES: { value: AcceptanceCheck['state']; label: string }[] = [
  { value: 'unrun', label: 'Unrun' },
  { value: 'passed', label: 'Passed' },
  { value: 'failed', label: 'Failed' },
  { value: 'unavailable', label: 'Unavailable' },
];

type DraftCheck = { id?: string; key: string; text: string; state: AcceptanceCheck['state'] };

export interface PhaseOption {
  id: string;
  title: string;
  failurePath: boolean;
}

/**
 * The editable part of a task page.
 *
 * Reading comes first: the server renders the requirement and checks as text, passed
 * in as `children`. "Edit task" swaps them for the form. The one routine action, moving
 * to the next lifecycle state, is a button of its own and needs no form; it is hidden
 * while the form is open so the two cannot overwrite each other's phase.
 */
export function TaskDetails({ task, phaseOptions, children, next = true }: { task: TaskRecord; phaseOptions: PhaseOption[]; children: ReactNode; /** Show the lifecycle's next step above the details. */ next?: boolean }) {
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);

  return (
    <div className="grid grid-cols-1 gap-6">
      {!next ? null : editing ? (
        <p className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">Finish editing to move the task to another phase.</p>
      ) : (
        <NextAction task={task} options={phaseOptions.filter(option => option.id !== task.phase)} />
      )}

      <section aria-labelledby="details-heading" className="grid grid-cols-1 gap-3">
        <div className="flex min-h-8 items-center justify-between gap-3">
          <h2 id="details-heading" className="text-sm font-semibold">{editing ? 'Edit task' : 'Requirement'}</h2>
          <div className="flex items-center gap-3">
            {saved && !editing ? <span role="status" className="text-xs text-muted-foreground">{saved}</span> : null}
            {editing ? null : (
              <Button variant="outline" size="sm" onClick={() => { setSaved(null); setEditing(true); }}>
                <Pencil aria-hidden /> Edit task
              </Button>
            )}
          </div>
        </div>
        {editing ? (
          <TaskEditor
            task={task}
            phaseOptions={phaseOptions}
            onDone={message => { setEditing(false); setSaved(message); }}
          />
        ) : children}
      </section>
    </div>
  );
}

/** What moving to a state means, in the words of the action rather than the lifecycle's. */
const FRIENDLY: Record<string, string> = {
  'load-context': 'Load task context',
  investigate: 'Start investigating',
  plan: 'Write the plan',
  implement: 'Start implementing',
  verify: 'Run verification',
  review: 'Review the changes',
  'human-approval': 'Ask for approval',
  'pr-ci': 'Open a pull request',
  handoff: 'Prepare the handoff',
  feedback: 'Record feedback',
};

export function NextAction({ task, options, compact = false }: { task: TaskRecord; options: PhaseOption[]; compact?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function move(option: PhaseOption) {
    setBusy(option.id);
    setError(null);
    const result = await send('PATCH', `/api/tasks/${task.id}`, { phase: option.id });
    setBusy(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  const closed = task.status === 'done' || task.status === 'abandoned';
  const forward = options.filter(option => !option.failurePath);
  const back = options.filter(option => option.failurePath);
  // Leaving Plan is the person approving the plan; that decision has its own card in
  // the conversation, so it is offered there, once.
  const planDecision = task.phase === 'plan' && task.status === 'open' && forward.length > 0;

  return (
    <section aria-labelledby="next-heading" className={compact ? 'grid grid-cols-1 gap-2' : 'grid grid-cols-1 gap-3 rounded-lg border bg-card p-4'}>
      <h2 id="next-heading" className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Next step</h2>
      {closed ? (
        <p className="text-sm">This task is {task.status}. Change its status with Edit task to continue working on it.</p>
      ) : planDecision ? (
        <p className="text-sm">Decide on the plan in the <span className="font-medium">Approve the plan</span> card at the end of the conversation.</p>
      ) : options.length === 0 ? (
        <p className="text-sm">This is the end of the lifecycle. Nothing follows this state.</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {forward.map(option => (
              <Button key={option.id} size={compact ? 'sm' : 'default'} onClick={() => move(option)} disabled={busy !== null} title={`Moves the task to ${option.title}`}>
                {/* Leaving Plan is the person approving the plan, so the button says so. */}
                {busy === option.id ? 'Moving…' : <>{task.phase === 'plan' ? 'Approve plan' : FRIENDLY[option.id] ?? `Move to ${option.title}`} <ArrowRight aria-hidden /></>}
              </Button>
            ))}
            {back.map(option => (
              <Button key={option.id} variant="outline" size={compact ? 'sm' : 'default'} onClick={() => move(option)} disabled={busy !== null}>
                <Undo2 aria-hidden /> {busy === option.id ? 'Moving…' : `Return to ${option.title}`}
              </Button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Only the moves the lifecycle permits are offered.{back.length > 0 ? ' Returning is the failure path: use it when this step found a problem.' : ''}
          </p>
        </>
      )}
      <FormError message={error} />
    </section>
  );
}

function TaskEditor({ task, phaseOptions, onDone }: { task: TaskRecord; phaseOptions: PhaseOption[]; onDone: (message: string | null) => void }) {
  const router = useRouter();
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description);
  const [status, setStatus] = useState(task.status);
  const [phase, setPhase] = useState(task.phase);
  // A phase moved elsewhere on the page (Approve plan) is adopted here, so saving this
  // form never sends a stale phase back. Adjusting state during render, not remounting,
  // keeps the saved confirmation.
  const [seenPhase, setSeenPhase] = useState(task.phase);
  if (task.phase !== seenPhase) {
    setSeenPhase(task.phase);
    setPhase(task.phase);
  }
  const [checks, setChecks] = useState<DraftCheck[]>(task.acceptanceChecks.map(check => ({ ...check, key: check.id })));
  const [newCheck, setNewCheck] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function updateCheck(key: string, change: Partial<DraftCheck>) {
    setChecks(current => current.map(check => (check.key === key ? { ...check, ...change } : check)));
  }

  function addCheck() {
    const text = newCheck.trim();
    if (!text) return;
    setChecks(current => [...current, { key: `new-${Date.now()}`, text, state: 'unrun' }]);
    setNewCheck('');
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await send<{ task: TaskRecord }>('PATCH', `/api/tasks/${task.id}`, {
      title,
      description,
      status,
      phase,
      acceptanceChecks: checks.map(check => ({ ...(check.id ? { id: check.id } : {}), text: check.text, state: check.state })),
    });
    setBusy(false);
    if (!result.ok) {
      // Everything typed stays in the form.
      setError(result.error);
      return;
    }
    onDone(`Saved ${formatWhen(result.data.task.updatedAt)}`);
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="grid grid-cols-1 gap-5" aria-label="Edit task">
      <Field label="Title" htmlFor="edit-title">
        <TextInput id="edit-title" value={title} onChange={event => setTitle(event.target.value)} maxLength={200} required />
      </Field>
      <Field label="Description" htmlFor="edit-description" hint="Requirement, scope and constraints. Keep confidential details out of personal records.">
        <TextArea id="edit-description" value={description} onChange={event => setDescription(event.target.value)} maxLength={8000} className="min-h-40" />
      </Field>

      <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2">
        <Field label="Phase" htmlFor="edit-phase" hint="Only moves the lifecycle permits are offered.">
          <Select id="edit-phase" value={phase} onChange={event => setPhase(event.target.value)}>
            {phaseOptions.map(option => (
              <option key={option.id} value={option.id}>
                {option.title}{option.id === task.phase ? ' (current)' : option.failurePath ? ' (failure path)' : ''}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Status" htmlFor="edit-status">
          <Select id="edit-status" value={status} onChange={event => setStatus(event.target.value as TaskRecord['status'])}>
            {STATUSES.map(value => <option key={value} value={value}>{value[0]!.toUpperCase() + value.slice(1)}</option>)}
          </Select>
        </Field>
      </div>

      <fieldset className="grid grid-cols-1 gap-2">
        <legend className="text-sm font-medium">Acceptance checks</legend>
        <p className="text-xs text-muted-foreground">
          States are what you record. They are not evidence that a check ran; linking real results arrives in a later phase.
        </p>
        {checks.length === 0 ? <p className="text-sm text-muted-foreground">No acceptance checks yet.</p> : null}
        <ul className="grid grid-cols-1 gap-2 sm:gap-1.5">
          {checks.map((check, index) => (
            <li key={check.key} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:grid-cols-[minmax(0,1fr)_8.5rem_auto] sm:items-center">
              <TextInput aria-label={`Check ${index + 1} text`} value={check.text} onChange={event => updateCheck(check.key, { text: event.target.value })} maxLength={320} required className="col-span-2 sm:col-span-1" />
              <Select aria-label={`Check ${index + 1} state`} value={check.state} onChange={event => updateCheck(check.key, { state: event.target.value as AcceptanceCheck['state'] })}>
                {CHECK_STATES.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
              </Select>
              <Button type="button" variant="ghost" size="sm" onClick={() => setChecks(current => current.filter(item => item.key !== check.key))}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
        <div className="flex gap-2">
          <TextInput aria-label="New acceptance check" value={newCheck} onChange={event => setNewCheck(event.target.value)} placeholder="Add a check" maxLength={320}
            onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); addCheck(); } }} />
          <Button type="button" variant="outline" onClick={addCheck}>Add</Button>
        </div>
      </fieldset>

      <FormError message={error} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={() => onDone(null)}>Cancel</Button>
      </div>
    </form>
  );
}
