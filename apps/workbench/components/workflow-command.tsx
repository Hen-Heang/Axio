'use client';

import { cn } from '@ax-harness/reference/lib/utils';
import { ACCESS_LABELS, CONTEXT_LABELS, type WorkflowSummary } from '@/lib/workflow-commands';

/*
 * The composer's workflow list (type `/`) and the card that says what a chosen workflow
 * will do before anything starts: project, scope, access, context, steps and approvals.
 * It states plainly that Axio sends the workflow's procedure as the prompt: Claude Code's
 * own slash command is not run, so the page never claims it was.
 */

export function WorkflowSuggestions({ id, suggestions, active, onChoose }: {
  id: string;
  suggestions: WorkflowSummary[];
  active: number;
  onChoose: (workflow: WorkflowSummary) => void;
}) {
  if (suggestions.length === 0) return <div id={id} role="listbox" aria-label="Workflows" hidden />;
  return (
    <ul id={id} role="listbox" aria-label="Workflows" className="grid gap-0.5 rounded-md border bg-popover p-1 text-sm shadow-sm">
      {suggestions.map((workflow, index) => (
        <li
          key={workflow.id}
          id={`home-workflow-${workflow.id}`}
          role="option"
          aria-selected={index === active}
          // Keep focus in the text box: choose on mouse down, before it blurs.
          onMouseDown={event => { event.preventDefault(); onChoose(workflow); }}
          className={cn('grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] gap-x-3 rounded px-2 py-1.5', index === active ? 'bg-muted' : 'hover:bg-muted/60')}
        >
          <span className="min-w-0">
            <span className="font-medium">{workflow.label}</span>
            <span className="block truncate text-xs text-muted-foreground">{workflow.summary}</span>
          </span>
          <span className="self-start font-mono text-xs text-muted-foreground">/{workflow.id}</span>
        </li>
      ))}
    </ul>
  );
}

export function WorkflowCard({ workflow, projectName, provider }: {
  workflow: WorkflowSummary;
  projectName: string | null;
  /** The assistant the prompt goes to, or null when nothing is sent from here (Build). */
  provider: 'claude-code' | 'manual' | null;
}) {
  const sent = provider === null
    ? 'Nothing is sent from here: Start creates the task and opens its implementation setup.'
    : provider === 'manual'
      ? 'Axio prepares this workflow’s procedure as the prompt for you to copy. Nothing runs.'
      : `Axio sends this workflow’s procedure as the prompt to Claude Code${workflow.claudeCommand ? `; Claude Code’s own /${workflow.claudeCommand} command is not run` : ''}.`;
  return (
    <section aria-label={`Workflow: ${workflow.label}`} className="grid gap-2 rounded-md border bg-muted/30 px-3 py-2 text-xs">
      <p className="text-sm"><span className="font-medium">{workflow.label}</span> <span className="font-mono text-muted-foreground">/{workflow.id}</span> — {workflow.summary}</p>
      <dl className="grid gap-x-3 gap-y-1 sm:grid-cols-[auto_minmax(0,1fr)]">
        <dt className="text-muted-foreground">Project</dt>
        <dd>{projectName ?? 'Choose a project'} — only its registered folder</dd>
        <dt className="text-muted-foreground">Access</dt>
        <dd>{ACCESS_LABELS[workflow.access]}</dd>
        <dt className="text-muted-foreground">Context</dt>
        <dd>{workflow.context.map(kind => CONTEXT_LABELS[kind]).join(' · ')}</dd>
        <dt className="text-muted-foreground">Approval</dt>
        <dd>{workflow.approvals.length ? workflow.approvals.join(' ') : 'None: it reads and reports.'}</dd>
        <dt className="text-muted-foreground">Prompt</dt>
        <dd>{sent}</dd>
      </dl>
      <details>
        <summary className="cursor-pointer text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">Steps ({workflow.steps.length})</summary>
        <ol className="mt-1 list-decimal space-y-0.5 pl-5">
          {workflow.steps.map(step => <li key={step}>{step}</li>)}
        </ol>
      </details>
    </section>
  );
}
