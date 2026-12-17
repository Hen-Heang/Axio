'use client';

import { useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, ChevronDown, Circle, CircleCheck, CircleDot, Undo2 } from 'lucide-react';
import type { TaskRecord } from '@ax-harness/core';
import { Button } from '@ax-harness/reference/components/ui/button';
import { cn } from '@ax-harness/reference/lib/utils';
import { POPOVER, usePopover } from '@/components/popover';
import { send } from '@/lib/client/api';
import { useTaskEditing } from '@/lib/client/task-drawer';
import { groupIndexOf, PHASE_GROUPS } from '@/lib/phase-groups';

/*
 * Where the task stands in its lifecycle, compact enough for the header: the stage and
 * the exact state on one button, and beside it the one move that usually comes next.
 * The button opens the five stages, every lifecycle state for whoever wants them, and
 * all the moves the lifecycle permits from here, forward and back.
 *
 * This is the task's lifecycle only. An AI session's status and a check's result are
 * shown elsewhere, in their own words; nothing here moves because a session ended, and
 * a move is always the person's click, checked again by the server.
 */

export interface PhaseOption {
  id: string;
  title: string;
  failurePath: boolean;
}

export interface LifecycleState {
  id: string;
  title: string;
  description: string;
}

function moveLabel(task: TaskRecord, option: PhaseOption): string {
  // Leaving Plan is the person approving the plan, so the button says so.
  if (option.failurePath) return `Return to ${option.title}`;
  return task.phase === 'plan' ? 'Approve plan' : `Move to ${option.title}`;
}

function useMove(taskId: string) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function move(option: PhaseOption) {
    setBusy(option.id);
    setError(null);
    const result = await send('PATCH', `/api/tasks/${taskId}`, { phase: option.id });
    setBusy(null);
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    router.refresh();
    return true;
  }
  return { busy, error, move };
}

export function TaskStatus({ task, options, states }: {
  task: TaskRecord;
  /** The moves the lifecycle permits from the current state (not the current state itself). */
  options: PhaseOption[];
  /** Every lifecycle state in order, for the detailed view. */
  states: LifecycleState[];
}) {
  const { open, setOpen, box, trigger, onKeyDown } = usePopover();
  const [allStates, setAllStates] = useState(false);
  const { busy, error, move } = useMove(task.id);
  const uid = useId();
  const stage = groupIndexOf(task.phase);
  const current = states.find(state => state.id === task.phase);
  const position = states.findIndex(state => state.id === task.phase) + 1;
  const editing = useTaskEditing();
  const closed = task.status === 'done' || task.status === 'abandoned';
  const forward = closed || editing ? [] : options.filter(option => !option.failurePath);
  const back = closed || editing ? [] : options.filter(option => option.failurePath);
  // Approving the plan is a decision with its own card in the conversation, so the
  // header does not offer it as a quick button.
  const quick = task.phase === 'plan' ? null : forward[0] ?? null;

  return (
    <div className="flex min-w-0 items-center gap-1">
      <div ref={box} className="relative min-w-0" onKeyDown={onKeyDown}>
        <button
          ref={trigger}
          type="button"
          aria-expanded={open}
          aria-controls={uid}
          onClick={() => setOpen(value => !value)}
          title={`Lifecycle: ${PHASE_GROUPS[stage]?.title} · ${current?.title} (${position} of ${states.length})`}
          className="flex h-8 min-w-0 items-center gap-1.5 rounded-md border px-2 text-xs outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="sr-only">Lifecycle: </span>
          <CircleDot className="size-3.5 shrink-0 text-primary" aria-hidden />
          <span className="shrink-0 font-medium">{PHASE_GROUPS[stage]?.title}</span>
          <span aria-hidden className="text-muted-foreground max-md:hidden">·</span>
          <span data-testid="lifecycle-state" className="min-w-0 truncate text-muted-foreground max-md:sr-only">{current?.title}</span>
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        </button>
        {open ? (
          <div id={uid} role="region" aria-label="Task lifecycle" className={cn(POPOVER, 'right-0 grid w-80 max-w-[calc(100vw-1rem)] gap-3 p-3 sm:left-0 sm:right-auto')}>
            <div className="grid gap-0.5">
              <p className="text-xs font-medium text-muted-foreground">Task lifecycle</p>
              <p className="text-sm font-medium">{current?.title} <span className="font-normal text-muted-foreground">({position} of {states.length})</span></p>
              {current?.description ? <p className="text-xs text-muted-foreground">{current.description}</p> : null}
            </div>

            <ol aria-label="Lifecycle" className="grid gap-0.5">
              {PHASE_GROUPS.map((group, index) => {
                const done = index < stage;
                const here = index === stage;
                const Icon = done ? CircleCheck : here ? CircleDot : Circle;
                return (
                  <li key={group.id} aria-current={here ? 'step' : undefined} className={cn('flex items-center gap-2 rounded-md px-1.5 py-1 text-sm', here ? 'bg-accent font-medium text-accent-foreground' : done ? 'text-foreground' : 'text-muted-foreground')}>
                    <Icon className={cn('size-3.5 shrink-0', here && 'text-primary')} aria-hidden />
                    {group.title}
                    {done ? <span className="sr-only"> (done)</span> : null}
                  </li>
                );
              })}
            </ol>

            <div>
              <button type="button" aria-expanded={allStates} onClick={() => setAllStates(value => !value)} className="text-xs text-muted-foreground underline-offset-2 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                {allStates ? 'Hide' : 'Show'} all {states.length} states
              </button>
              {allStates ? (
                <ol aria-label="Lifecycle states" className="mt-1.5 grid gap-0.5 border-l pl-2.5 text-xs">
                  {states.map((state, index) => (
                    <li key={state.id} className={cn(state.id === task.phase ? 'font-medium text-foreground' : index < position - 1 ? 'text-foreground/80' : 'text-muted-foreground')}>
                      {state.title}{state.id === task.phase ? ' (current)' : ''}
                    </li>
                  ))}
                </ol>
              ) : null}
            </div>

            {editing ? (
              <p className="text-xs text-muted-foreground">Finish editing the task to move it to another state.</p>
            ) : closed ? (
              <p className="text-xs text-muted-foreground">This task is {task.status}. Reopen it with Edit task to move it again.</p>
            ) : forward.length + back.length === 0 ? (
              <p className="text-xs text-muted-foreground">The end of the lifecycle: nothing follows this state.</p>
            ) : (
              <div className="grid gap-1.5 border-t pt-3">
                <div className="flex flex-wrap gap-1.5">
                  {forward.map(option => (
                    <Button key={option.id} size="sm" onClick={async () => { if (await move(option)) setOpen(false); }} disabled={busy !== null}>
                      {busy === option.id ? 'Moving…' : <>{moveLabel(task, option)} <ArrowRight aria-hidden /></>}
                    </Button>
                  ))}
                  {back.map(option => (
                    <Button key={option.id} size="sm" variant="outline" onClick={async () => { if (await move(option)) setOpen(false); }} disabled={busy !== null}>
                      <Undo2 aria-hidden /> {busy === option.id ? 'Moving…' : moveLabel(task, option)}
                    </Button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">
                  Only moves the lifecycle permits.{back.length > 0 ? ' Return when this step found a problem.' : ''}
                  {task.phase === 'plan' ? ' Approving the plan is also offered in the conversation.' : ''}
                </p>
              </div>
            )}
            {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
          </div>
        ) : null}
      </div>
      {quick && !open ? (
        <Button size="sm" variant="outline" className="h-8 max-xl:hidden" onClick={() => void move(quick)} disabled={busy !== null}>
          {busy === quick.id ? 'Moving…' : <>{moveLabel(task, quick)} <ArrowRight aria-hidden /></>}
        </Button>
      ) : null}
      {error && !open ? <span role="alert" className="max-w-48 truncate text-xs text-destructive" title={error}>{error}</span> : null}
    </div>
  );
}
