'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Check, Circle, RotateCcw, TriangleAlert } from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';
import {
  DEMO_CHECKS, DEMO_PLAN, DEMO_PROJECTS, DEMO_REPLY, DEMO_RESULT, DEMO_TASK, DEMO_TEMPLATES, renderTemplate,
} from '@/lib/demo';

/*
 * A static walk through one synthetic task. It holds a few values in component state and
 * nothing else: no request leaves the page, nothing is stored, and no AI is called. The
 * reply, plan and result are fixed text written for the demo.
 */

const STEPS = [
  { id: 'project', title: 'Select the project', does: 'Axio lists the repositories you registered. Each task belongs to one of them.' },
  { id: 'task', title: 'Read the task', does: 'The task holds the requirement and the acceptance checks agreed so far. It starts in the Define phase.' },
  { id: 'template', title: 'Choose a template', does: 'Templates come from the harness’s skills. The one that fits the task’s phase is suggested.' },
  { id: 'prompt', title: 'Preview the prompt', does: 'The template is filled from the project and the task. The whole prompt is shown before anything is sent, and you may edit it.' },
  { id: 'reply', title: 'Read the reply', does: 'In Axio the reply would stream from your Claude Code, read-only, or be pasted back from any assistant in a manual session.' },
  { id: 'plan', title: 'Review the plan', does: 'A planning session proposes the change. Moving on needs your click on Approve plan; nothing advances by itself.' },
  { id: 'result', title: 'Check the structured result', does: 'The assistant summarises in a fixed shape. Axio validates the shape and labels every claim as unverified.' },
  { id: 'checks', title: 'Choose acceptance checks', does: 'You choose which proposed checks to add to the task. Each one starts unrun until you record otherwise.' },
  { id: 'next', title: 'Decide the next step', does: 'The task now has a requirement, findings, a plan and checks. What happens next is up to you.' },
] as const;

const DEFAULT_PROJECT = DEMO_PROJECTS[0].id;
const DEFAULT_TEMPLATE = 'investigate';

export function Walkthrough() {
  const [step, setStep] = useState(0);
  const [projectId, setProjectId] = useState<string>(DEFAULT_PROJECT);
  const [templateId, setTemplateId] = useState(DEFAULT_TEMPLATE);
  const [chosen, setChosen] = useState<string[]>([]);
  const [added, setAdded] = useState<string[]>([]);
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  // After a move, focus goes to the new step's heading so a screen reader announces it.
  useEffect(() => {
    if (moved.current) heading.current?.focus();
  }, [step]);

  function go(index: number) {
    moved.current = true;
    setStep(Math.max(0, Math.min(STEPS.length - 1, index)));
  }

  function reset() {
    setProjectId(DEFAULT_PROJECT);
    setTemplateId(DEFAULT_TEMPLATE);
    setChosen([]);
    setAdded([]);
    go(0);
  }

  const current = STEPS[step]!;
  const template = DEMO_TEMPLATES.find(item => item.id === templateId) ?? DEMO_TEMPLATES[0]!;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <nav aria-label="Demo steps">
        <ol className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 lg:mx-0 lg:grid lg:grid-cols-1 lg:overflow-visible lg:px-0 lg:pb-0">
          {STEPS.map((item, index) => (
            <li key={item.id} className="shrink-0">
              <button
                type="button"
                onClick={() => go(index)}
                aria-current={index === step ? 'step' : undefined}
                className={cn(
                  'flex h-10 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-sm whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                  index === step ? 'bg-secondary font-medium text-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <span aria-hidden className={cn('grid size-5 shrink-0 place-items-center rounded-full border font-mono text-[0.625rem]', index < step && 'border-primary bg-primary text-primary-foreground', index === step && 'border-foreground')}>
                  {index < step ? <Check className="size-3" /> : index + 1}
                </span>
                {item.title}
              </button>
            </li>
          ))}
        </ol>
      </nav>

      <section aria-labelledby="demo-step-title" className="flex min-w-0 flex-col gap-5 rounded-xl border bg-card p-4 sm:p-6">
        <header className="flex flex-col gap-2">
          <p className="text-xs text-muted-foreground">Step {step + 1} of {STEPS.length}</p>
          <h2 id="demo-step-title" ref={heading} tabIndex={-1} className="scroll-mt-24 text-lg font-semibold tracking-tight outline-none">{current.title}</h2>
          <p className="max-w-2xl text-sm text-muted-foreground text-pretty">{current.does}</p>
        </header>

        <div className="min-w-0 rounded-lg border bg-background p-4">
          {current.id === 'project' && <ProjectStep projectId={projectId} onChange={setProjectId} />}
          {current.id === 'task' && <TaskStep added={added} />}
          {current.id === 'template' && <TemplateStep templateId={templateId} onChange={setTemplateId} />}
          {current.id === 'prompt' && <PromptStep text={renderTemplate(template, projectId)} title={template.title} />}
          {current.id === 'reply' && <ReplyStep />}
          {current.id === 'plan' && <PlanStep />}
          {current.id === 'result' && <ResultStep />}
          {current.id === 'checks' && <ChecksStep chosen={chosen} added={added} onChoose={setChosen} onAdd={() => { setAdded(list => [...new Set([...list, ...chosen])]); setChosen([]); }} />}
          {current.id === 'next' && <NextStep added={added} />}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
          <button type="button" onClick={reset} className="inline-flex h-10 items-center gap-1.5 rounded-md px-3 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            <RotateCcw className="size-4" aria-hidden /> Reset demo
          </button>
          <div className="flex gap-2">
            <button type="button" onClick={() => go(step - 1)} disabled={step === 0} className="inline-flex h-10 items-center gap-1.5 rounded-md border px-3 text-sm font-medium outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 disabled:hover:bg-transparent">
              <ArrowLeft className="size-4" aria-hidden /> Back
            </button>
            <button type="button" onClick={() => go(step + 1)} disabled={step === STEPS.length - 1} className="inline-flex h-10 items-center gap-1.5 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground outline-none hover:bg-primary/85 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-50">
              Next <ArrowRight className="size-4" aria-hidden />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

function Label({ children }: { children: ReactNode }) {
  return <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{children}</p>;
}

function ProjectStep({ projectId, onChange }: { projectId: string; onChange: (id: string) => void }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">Projects</legend>
      {DEMO_PROJECTS.map(project => {
        const available = project.id === DEFAULT_PROJECT;
        return (
          <label key={project.id} className={cn('flex cursor-pointer items-start gap-3 rounded-md border p-3 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring', projectId === project.id && 'border-primary bg-accent/50', !available && 'cursor-not-allowed opacity-70')}>
            <input type="radio" name="demo-project" value={project.id} checked={projectId === project.id} disabled={!available} onChange={() => onChange(project.id)} className="mt-1 accent-primary" />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-sm font-medium">{project.name}{available ? '' : ' — no tasks in this demo'}</span>
              <span className="font-mono text-xs break-all text-muted-foreground">{project.root}</span>
              <span className="text-xs text-muted-foreground">{project.stack}</span>
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}

function CheckList({ checks }: { checks: readonly string[] }) {
  return (
    <ul className="flex flex-col gap-1.5">
      {checks.map(check => (
        <li key={check} className="flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm">
          <span className="min-w-0">{check}</span>
          <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground"><Circle className="size-3" aria-hidden /> Unrun</span>
        </li>
      ))}
    </ul>
  );
}

function TaskStep({ added }: { added: string[] }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <p className="text-xs text-muted-foreground">Spring Boot Demo API · Define: Requirement</p>
        <h3 className="text-base font-semibold">{DEMO_TASK.title}</h3>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label>Requirement</Label>
        {DEMO_TASK.description.map(line => <p key={line} className="text-sm">{line}</p>)}
      </div>
      <div className="flex flex-col gap-1.5">
        <Label>Acceptance checks</Label>
        <CheckList checks={[...DEMO_TASK.checks, ...added]} />
        <p className="text-xs text-muted-foreground">Recorded by you. A state here is not evidence that a check ran.</p>
      </div>
    </div>
  );
}

function TemplateStep({ templateId, onChange }: { templateId: string; onChange: (id: string) => void }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">Template</legend>
      {DEMO_TEMPLATES.map(template => (
        <label key={template.id} className={cn('flex cursor-pointer items-start gap-3 rounded-md border p-3 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring', templateId === template.id && 'border-primary bg-accent/50')}>
          <input type="radio" name="demo-template" value={template.id} checked={templateId === template.id} onChange={() => onChange(template.id)} className="mt-1 accent-primary" />
          <span className="flex flex-col gap-0.5">
            <span className="text-sm font-medium">{template.title}{template.id === DEFAULT_TEMPLATE ? ' · suggested' : ''}</span>
            <span className="text-xs text-muted-foreground">Phase: {template.phase}. {template.summary}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function PromptStep({ text, title }: { text: string; title: string }) {
  return (
    <div className="flex flex-col gap-2">
      <Label>Prompt to send · {title} (abbreviated)</Label>
      <pre tabIndex={0} role="region" aria-label="Prompt preview" className="max-h-80 overflow-auto rounded-md border bg-muted p-3 font-mono text-[0.8125rem] leading-6 whitespace-pre-wrap outline-none focus-visible:ring-2 focus-visible:ring-ring">{text}</pre>
      <p className="text-xs text-muted-foreground">Choose another template in the previous step and this preview changes. Axio’s built-in templates are longer.</p>
    </div>
  );
}

function SyntheticNotice({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-md border border-warning/40 px-3 py-2 text-xs text-warning">
      <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

function ReplyStep() {
  return (
    <div className="flex flex-col gap-4">
      <SyntheticNotice>Example reply written for this demo. No model produced it and no repository was read.</SyntheticNotice>
      <div className="flex flex-col gap-3 border-l-2 pl-4 text-sm">
        <p className="text-xs text-muted-foreground">Reply · turn 1 · Completed</p>
        <p>I read the request handling in OrderController and the DTOs it binds.</p>
        <div className="flex flex-col gap-1">
          <p className="font-medium">Findings</p>
          <ul className="list-disc pl-5">{DEMO_REPLY.findings.map(item => <li key={item}>{item}</li>)}</ul>
        </div>
        <div className="flex flex-col gap-1">
          <p className="font-medium">Files read</p>
          <ul className="list-disc pl-5 font-mono text-xs break-all">{DEMO_REPLY.files.map(item => <li key={item}>{item}</li>)}</ul>
        </div>
        <div className="flex flex-col gap-1">
          <p className="font-medium">Open question</p>
          <ul className="list-disc pl-5">{DEMO_REPLY.questions.map(item => <li key={item}>{item}</li>)}</ul>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">In a Claude Code session, the tool calls behind this reply fold into one line, and the turn’s raw output opens on request.</p>
    </div>
  );
}

function PlanStep() {
  return (
    <div className="flex flex-col gap-4">
      <SyntheticNotice>Example plan written for this demo.</SyntheticNotice>
      <ol className="flex flex-col gap-2">
        {DEMO_PLAN.map((item, index) => (
          <li key={item.step} className="flex gap-3 rounded-md border p-3 text-sm">
            <span aria-hidden className="font-mono text-xs text-muted-foreground">{index + 1}</span>
            <span className="flex min-w-0 flex-col gap-0.5"><span className="font-medium">{item.step}</span><span className="text-muted-foreground">{item.detail}</span></span>
          </li>
        ))}
      </ol>
      <div className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
        <p><span className="font-medium text-foreground">Next step in Axio:</span> Move to Plan, then <span className="font-medium text-foreground">Approve plan</span>. Only the moves the lifecycle permits are offered.</p>
      </div>
    </div>
  );
}

function ResultStep() {
  const rows: [string, readonly string[] | string][] = [
    ['Goal', DEMO_RESULT.goal],
    ['Reported state', DEMO_RESULT.reportedState],
    ['Completed', DEMO_RESULT.completed],
    ['Files changed', DEMO_RESULT.changedFiles.length ? DEMO_RESULT.changedFiles : 'None reported'],
    ['Decisions', DEMO_RESULT.decisions],
    ['Next steps', DEMO_RESULT.nextSteps],
    ['Validation claimed', DEMO_RESULT.validation],
  ];
  return (
    <div className="flex flex-col gap-4">
      <p className="rounded-md bg-muted px-3 py-2 text-xs">Unverified claims: nothing here has been checked by a run.</p>
      <dl className="grid grid-cols-1 gap-3">
        {rows.map(([label, value]) => (
          <div key={label} className="flex flex-col gap-0.5">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="text-sm">{typeof value === 'string' ? value : <ul className="list-disc pl-5">{value.map(item => <li key={item}>{item}</li>)}</ul>}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function ChecksStep({ chosen, added, onChoose, onAdd }: { chosen: string[]; added: string[]; onChoose: (list: string[]) => void; onAdd: () => void }) {
  return (
    <div className="flex flex-col gap-4">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">Proposed acceptance checks</legend>
        {DEMO_CHECKS.map(check => {
          const already = added.includes(check);
          return (
            <label key={check} className={cn('flex cursor-pointer items-start gap-3 rounded-md border p-3 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring', already && 'cursor-default opacity-70')}>
              <input
                type="checkbox"
                checked={already || chosen.includes(check)}
                disabled={already}
                onChange={event => onChoose(event.target.checked ? [...chosen, check] : chosen.filter(item => item !== check))}
                className="mt-0.5 accent-primary"
              />
              <span>{check}{already ? ' — added' : ''}</span>
            </label>
          );
        })}
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={onAdd} disabled={chosen.length === 0} className="inline-flex h-10 items-center rounded-md border px-3 text-sm font-medium outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 disabled:hover:bg-transparent">
          Add selected to task
        </button>
        <p role="status" className="text-sm text-muted-foreground">
          {added.length > 0 ? `${added.length} added to the task, each unrun.` : ''}
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label>Task checks now</Label>
        <CheckList checks={[...DEMO_TASK.checks, ...added]} />
      </div>
    </div>
  );
}

function NextStep({ added }: { added: string[] }) {
  return (
    <div className="flex flex-col gap-4 text-sm">
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <li className="rounded-md border p-3"><span className="font-medium">Done in Axio</span><p className="mt-1 text-muted-foreground">Requirement, investigation, plan, a structured result and {DEMO_TASK.checks.length + added.length} acceptance checks, all kept with the task.</p></li>
        <li className="rounded-md border border-dashed p-3"><span className="font-medium">Done by you</span><p className="mt-1 text-muted-foreground">Approve the plan, then implement it with your own tools. Editing sessions inside Axio are planned, not built.</p></li>
        <li className="rounded-md border border-dashed p-3"><span className="font-medium">Verify</span><p className="mt-1 text-muted-foreground">Run the project’s tests and record each check’s real outcome. Axio does not run them yet.</p></li>
        <li className="rounded-md border border-dashed p-3"><span className="font-medium">Deliver</span><p className="mt-1 text-muted-foreground">Commit and open a pull request with your usual tools. Axio never writes to Git.</p></li>
      </ul>
      <p className="text-muted-foreground">That is the whole loop today: Axio keeps the thinking reviewable, and you stay in charge of every change.</p>
    </div>
  );
}
