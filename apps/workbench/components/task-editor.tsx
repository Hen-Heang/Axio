'use client';

import { useEffect, useState, type ReactNode, type SubmitEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Pencil, Plus } from 'lucide-react';
import type { AcceptanceCheck, TaskRecord } from '@ax-harness/core';
import { Button } from '@ax-harness/reference/components/ui/button';
import { Field, FormError, Select, TextArea, TextInput } from '@/components/fields';
import { send } from '@/lib/client/api';
import { formatWhen } from '@/lib/format';
import { EDIT_TASK_EVENT, requestTaskEdit, setTaskEditing, takeTaskEditRequest } from '@/lib/client/task-drawer';
import type { PhaseOption } from '@/components/task-status';

const STATUSES: TaskRecord['status'][] = ['open', 'blocked', 'done', 'abandoned'];
const CHECK_STATES: { value: AcceptanceCheck['state']; label: string }[] = [
  { value: 'unrun', label: 'Unrun' },
  { value: 'passed', label: 'Passed' },
  { value: 'failed', label: 'Failed' },
  { value: 'unavailable', label: 'Unavailable' },
];

type DraftCheck = { id?: string; key: string; text: string; state: AcceptanceCheck['state'] };

export type { PhaseOption } from '@/components/task-status';

/**
 * The editable part of the task details drawer.
 *
 * Reading comes first: the server renders the requirement and checks as text, passed
 * in as `children`. "Edit task" swaps them for the form; so do the More menu's Edit
 * task and the empty sections' "Add" actions, through requestTaskEdit. Moving the task
 * through its lifecycle is the header's job, not this form's routine one.
 */
export function TaskDetails({ task, phaseOptions, children }: { task: TaskRecord; phaseOptions: PhaseOption[]; children: ReactNode }) {
  const [editing, setEditing] = useState(takeTaskEditRequest);
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => {
    const open = () => { takeTaskEditRequest(); setSaved(null); setEditing(true); };
    window.addEventListener(EDIT_TASK_EVENT, open);
    return () => window.removeEventListener(EDIT_TASK_EVENT, open);
  }, []);

  // The header's lifecycle moves stand down while the form is open.
  useEffect(() => {
    setTaskEditing(editing);
    return () => setTaskEditing(false);
  }, [editing]);

  return (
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
  );
}

/** "+ Add requirement", "+ Add acceptance check": opens the editor, in place of an empty section. */
export function AddToTask({ children }: { children: ReactNode }) {
  return (
    <button type="button" onClick={requestTaskEdit} className="inline-flex min-h-7 items-center gap-1 justify-self-start rounded-md px-1.5 text-sm text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
      <Plus className="size-3.5" aria-hidden /> {children}
    </button>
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
