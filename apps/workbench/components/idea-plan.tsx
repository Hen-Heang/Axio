'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, CircleAlert, Hammer, History, Lightbulb, Loader2, MessageSquare, Pencil } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { Dialog } from '@/components/dialog';
import { Field, FormError, TextArea, TextInput } from '@/components/fields';
import { Markdown } from '@/components/markdown';
import { openSide } from '@/components/side-panel';
import { openDock } from '@/components/workspace-views';
import { setPreference } from '@/components/shell/preferences';
import { startBuildTerminal } from '@/components/use-task-terminals';
import { get, preview, send } from '@/lib/client/api';
import { planSections, planSummary } from '@/lib/idea-plan';

/*
 * An idea's plan: the assistant's proposal, read-only, in its sections. The person can
 * edit it (each save is a revision), ask for changes in the conversation below, save the
 * idea for later, or Approve & Build: one approval, after a summary of everything it
 * allows, creates the project folder, approves the implementation (recording the working
 * tree) and opens the person's own Claude Code in a terminal with the approved plan.
 * Each step is reported; a step that fails stops the rest. Claude Code still asks before
 * each edit and command, in the terminal, and Axio answers none of its questions.
 */

interface Revision { n: number; at: string; source: 'assistant' | 'edited'; sessionId: string | null; turn?: number; text: string }
interface Plan { revisions: Revision[]; approved: null | { revision: number; at: string } }
interface Step { step: 'folder' | 'git-init' | 'plan-file' | 'register'; status: 'done' | 'skipped' | 'already-there' | 'failed'; detail?: string }

const STEP_LABEL: Record<Step['step'], string> = {
  folder: 'Create the project folder',
  'git-init': 'Start a Git repository',
  'plan-file': 'Write PLAN.md',
  register: 'Add it to your projects',
};
const STATUS_LABEL: Record<Step['status'], string> = { done: 'Done', skipped: 'Skipped', 'already-there': 'Already there', failed: 'Failed' };

export function IdeaPlan({
  taskId,
  projectId,
  projectName,
  latestSession,
  toImplement,
  projectsRoot: initialRoot,
  suggestedFolder,
  claude,
}: {
  taskId: string;
  projectId: string;
  projectName: string;
  /** The newest session of this task and whether it has a finished reply. */
  latestSession: { id: string; finished: boolean; running: boolean } | null;
  /** The lifecycle phases to walk, in order, to reach Implement. */
  toImplement: string[];
  projectsRoot: string | null;
  suggestedFolder: string;
  claude: { usable: boolean; reason: string | null };
}) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState(false);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    const reply = await get<{ plan: Plan }>(`/api/tasks/${taskId}/plan`);
    if (reply.ok) setPlan(reply.data.plan);
    else setError(reply.error);
  }, [taskId]);

  // Take the newest finished reply as a revision (once per reply), then show the plan.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (latestSession?.finished) {
        const taken = await send<{ plan: Plan }>('POST', `/api/tasks/${taskId}/plan`, { op: 'from-session', sessionId: latestSession.id });
        if (!cancelled && taken.ok) { setPlan(taken.data.plan); return; }
      }
      if (!cancelled) await load();
    })();
    return () => { cancelled = true; };
  }, [taskId, latestSession?.id, latestSession?.finished, load]);

  const newest = plan?.revisions.at(-1) ?? null;
  const sections = useMemo(() => (newest ? planSections(newest.text) : []), [newest]);
  const approvedNewest = Boolean(plan?.approved && newest && plan.approved.revision === newest.n);

  async function saveEdit() {
    setBusy(true);
    setError(null);
    const reply = await send<{ plan: Plan }>('POST', `/api/tasks/${taskId}/plan`, { op: 'save', source: 'edited', text: draft });
    setBusy(false);
    if (!reply.ok) { setError(reply.error); return; }
    setPlan(reply.data.plan);
    setEditing(false);
  }


  function askForChanges() {
    // The conversation's own message box, below the plan.
    const composer = [...document.querySelectorAll<HTMLTextAreaElement>('form textarea')].filter(item => !item.disabled && item.id !== 'idea-plan-edit').at(-1);
    if (composer) {
      composer.focus();
      composer.scrollIntoView({ block: 'nearest' });
    }
  }

  return (
    // Bounded in its column (the conversation and the terminal share it): only the plan text
    // scrolls, so the heading and Approve & Build stay in view at any window height.
    <section aria-labelledby="idea-plan-heading" className="flex max-h-[70%] min-h-0 shrink-0 flex-col gap-3 border-b bg-muted/20 px-4 py-3">
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <Lightbulb className="size-4 text-muted-foreground" aria-hidden />
        <h2 id="idea-plan-heading" className="text-sm font-semibold">Plan for {projectName}</h2>
        {newest ? (
          <span className="text-xs text-muted-foreground">
            Revision {newest.n} · {newest.source === 'assistant' ? 'proposed by the assistant' : 'edited by you'}
            {approvedNewest ? ' · approved' : ''}
          </span>
        ) : null}
      </div>

      {!newest ? (
        <p className="shrink-0 text-sm text-muted-foreground">
          {latestSession?.running
            ? 'The assistant is writing the plan. It reads nothing of yours and changes nothing.'
            : latestSession
              ? 'When the assistant replies, its plan appears here to review.'
              : 'Start a planning session below to get a proposed plan.'}
        </p>
      ) : editing ? (
        <div className="grid min-h-0 gap-2 overflow-y-auto">
          <Field label="Plan" htmlFor="idea-plan-edit" hint="Markdown. Saving keeps the earlier revisions.">
            <TextArea id="idea-plan-edit" value={draft} onChange={event => setDraft(event.target.value)} rows={16} className="font-mono text-xs" />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void saveEdit()} disabled={busy || !draft.trim()}>Save revision</Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)} disabled={busy}>Cancel</Button>
          </div>
        </div>
      ) : (
        <div className="grid max-h-[50vh] min-h-12 flex-1 content-start gap-3 overflow-y-auto rounded-md border bg-background p-3" tabIndex={0} aria-label="Proposed plan">
          {sections.map((section, index) => (
            <div key={`${section.heading ?? 'intro'}-${index}`} className="grid gap-1">
              {section.heading ? <h3 className="text-sm font-semibold">{section.heading}</h3> : null}
              {section.body ? <Markdown text={section.body} className="text-sm" /> : null}
            </div>
          ))}
        </div>
      )}

      <FormError message={error} />

      {newest && !editing ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => setCreating(true)} disabled={busy}>
            <Hammer aria-hidden />Approve &amp; Build
          </Button>
          <Button size="sm" variant="outline" onClick={() => { setDraft(newest.text); setEditing(true); }}>
            <Pencil aria-hidden />Edit plan
          </Button>
          <Button size="sm" variant="outline" onClick={askForChanges}>
            <MessageSquare aria-hidden />Ask for changes
          </Button>
          <Button size="sm" variant="ghost" asChild>
            <Link href="/">Save idea for later</Link>
          </Button>
          {plan && plan.revisions.length > 1 ? (
            <Button size="sm" variant="ghost" onClick={() => setHistory(value => !value)} aria-expanded={history} aria-controls="idea-plan-history">
              <History aria-hidden />{plan.revisions.length} revisions
            </Button>
          ) : null}
        </div>
      ) : null}

      {history && plan ? (
        <ol id="idea-plan-history" className="grid max-h-24 shrink-0 gap-1 overflow-y-auto text-xs text-muted-foreground">
          {[...plan.revisions].reverse().map(revision => (
            <li key={revision.n}>
              Revision {revision.n} · {revision.source === 'assistant' ? 'assistant' : 'edited'} · <time dateTime={revision.at}>{new Date(revision.at).toLocaleString()}</time>
              {plan.approved?.revision === revision.n ? ' · approved' : ''}
            </li>
          ))}
        </ol>
      ) : null}

      {newest ? (
        <ApproveBuildDialog
          open={creating}
          onClose={() => setCreating(false)}
          taskId={taskId}
          projectId={projectId}
          projectName={projectName}
          revision={newest}
          initialRoot={initialRoot}
          suggestedFolder={suggestedFolder}
          toImplement={toImplement}
          claude={claude}
          onDone={(sessionId, built) => {
            if (built) openSide('preview');
            // A full load: the project was re-rooted and the task moved on, so every panel reads afresh.
            window.location.assign(sessionId ? `/tasks/${taskId}?session=${sessionId}` : `/tasks/${taskId}?start=implement`);
          }}
        />
      ) : null}
    </section>
  );
}

type BuildStep = 'approve' | 'create' | 'phase' | 'session' | 'terminal';
const BUILD_STEP_LABEL: Record<BuildStep, string> = {
  approve: 'Approve the plan',
  create: 'Create the project',
  phase: 'Move the task to Implement',
  session: 'Approve the implementation and record the working tree',
  terminal: 'Open Claude Code in a terminal with the approved plan',
};
type Progress = Partial<Record<BuildStep, { status: 'running' | 'done' | 'failed' | 'skipped'; detail?: string }>>;

function ApproveBuildDialog({
  open, onClose, taskId, projectId, projectName, revision, initialRoot, suggestedFolder, toImplement, claude, onDone,
}: {
  open: boolean;
  onClose: () => void;
  taskId: string;
  projectId: string;
  projectName: string;
  revision: Revision;
  initialRoot: string | null;
  suggestedFolder: string;
  toImplement: string[];
  claude: { usable: boolean; reason: string | null };
  onDone: (sessionId: string | null, built: boolean) => void;
}) {
  const [root, setRoot] = useState(initialRoot);
  const [rootDraft, setRootDraft] = useState(initialRoot ?? '');
  const [folder, setFolder] = useState(suggestedFolder);
  const [gitInit, setGitInit] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [progress, setProgress] = useState<Progress>({});
  const summary = useMemo(() => planSummary(revision.text), [revision.text]);

  async function saveRoot() {
    setBusy(true);
    setError(null);
    const reply = await send<{ settings: { projectsRoot: string | null } }>('PUT', '/api/personal/projects-root', { projectsRoot: rootDraft });
    setBusy(false);
    if (!reply.ok) { setError(reply.error); return; }
    setRoot(reply.data.settings.projectsRoot);
  }

  /** Runs the approved steps in order; the first failure stops the rest and says where. */
  async function run(build: boolean) {
    setBusy(true);
    setError(null);
    const mark = (step: BuildStep, status: 'running' | 'done' | 'failed' | 'skipped', detail?: string) =>
      setProgress(current => ({ ...current, [step]: detail ? { status, detail } : { status } }));
    const fail = (step: BuildStep, detail: string) => { mark(step, 'failed', detail); setBusy(false); };

    mark('approve', 'running');
    const approved = await send('POST', `/api/tasks/${taskId}/plan`, { op: 'approve', revision: revision.n });
    if (!approved.ok) return fail('approve', approved.error);
    mark('approve', 'done', `revision ${revision.n}`);

    mark('create', 'running');
    const created = await send<{ steps: Step[]; project: { id: string } | null }>('POST', `/api/ideas/${projectId}/create`, { taskId, folderName: folder, gitInit });
    if (!created.ok) return fail('create', created.error);
    setSteps(created.data.steps);
    if (!created.data.project) return fail('create', 'A step did not complete; see below.');
    mark('create', 'done');

    mark('phase', 'running');
    for (const phase of toImplement) {
      const moved = await send('PATCH', `/api/tasks/${taskId}`, { phase });
      if (!moved.ok) return fail('phase', `${phase}: ${moved.error}`);
    }
    mark('phase', 'done');

    if (!build) {
      mark('session', 'skipped');
      mark('terminal', 'skipped');
      setBusy(false);
      onDone(null, false);
      return;
    }

    mark('session', 'running');
    const rendered = await preview<{ text: string; missing: string[] }>('/api/prompts/render', { templateId: 'implement-feature', taskId, inputs: {} });
    if (!rendered.ok) return fail('session', rendered.error);
    if (rendered.data.missing.length) return fail('session', `The prompt needs: ${rendered.data.missing.join(', ')}.`);
    const session = await send<{ session: { id: string } }>('POST', '/api/sessions', {
      taskId, provider: 'manual', templateId: 'implement-feature', prompt: rendered.data.text, inputs: {}, intent: 'implement', approved: true,
    });
    if (!session.ok) return fail('session', session.error);
    mark('session', 'done');

    mark('terminal', 'running');
    openDock('auto');
    const terminal = await startBuildTerminal(taskId);
    if (!terminal.ok) {
      // Everything before stays done; the task page offers Retry build.
      mark('terminal', 'failed', terminal.error);
      setBusy(false);
      onDone(session.data.session.id, false);
      return;
    }
    mark('terminal', 'done');
    setBusy(false);
    onDone(session.data.session.id, true);
  }

  const started = Object.keys(progress).length > 0;
  const failed = Object.values(progress).some(item => item?.status === 'failed');
  const target = root ? `${root.replace(/[\\/]+$/, '')}${root.includes('\\') ? '\\' : '/'}${folder}` : null;
  const ready = Boolean(root && folder.trim());

  return (
    <Dialog
      open={open}
      onClose={busy ? () => undefined : onClose}
      title="Approve & Build"
      description={`One approval for ${projectName}: Axio creates the project, approves the implementation and opens your own Claude Code with the plan. Claude Code still asks you before each edit and command.`}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>Not now</Button>
          <Button variant="outline" size="sm" onClick={() => void run(false)} disabled={busy || !ready || (started && !failed)}>Create project only</Button>
          <Button size="sm" onClick={() => void run(true)} disabled={busy || !ready || !claude.usable || (started && !failed)} aria-busy={busy}>
            {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Hammer aria-hidden />}{failed ? 'Try again' : 'Approve & Build'}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 text-sm">
        <dl className="grid grid-cols-[minmax(7rem,auto)_1fr] gap-x-3 gap-y-2" aria-label="What you approve">
          <dt className="text-muted-foreground">Plan</dt>
          <dd>Revision {revision.n} ({revision.source === 'assistant' ? 'proposed by the assistant' : 'edited by you'}), written to PLAN.md{summary.technology ? <span className="block text-xs text-muted-foreground">{summary.technology}</span> : null}</dd>
          <dt className="text-muted-foreground">Project</dt>
          <dd>{projectName}</dd>
          <dt className="text-muted-foreground">Folder</dt>
          <dd className="grid gap-2">
            {root ? (
              <span>Personal projects folder: <span className="font-mono text-xs break-all">{root}</span>{' '}
                <button type="button" className="text-xs underline underline-offset-2" onClick={() => setRoot(null)} disabled={busy}>Change</button>
              </span>
            ) : (
              <span className="grid gap-2">
                <Field label="Personal projects folder" htmlFor="projects-root" hint="An existing folder for your personal projects, written out in full. Never a Work folder.">
                  <TextInput id="projects-root" value={rootDraft} onChange={event => setRootDraft(event.target.value)} placeholder="/Users/you/Projects" />
                </Field>
                <span><Button size="sm" variant="outline" onClick={() => void saveRoot()} disabled={busy || !rootDraft.trim()}>Use this folder</Button></span>
              </span>
            )}
            <Field label="Folder name" htmlFor="project-folder" hint="Letters, digits, dots, dashes or underscores. It must not exist yet.">
              <TextInput id="project-folder" value={folder} onChange={event => setFolder(event.target.value)} spellCheck={false} disabled={busy} />
            </Field>
            {target ? <span className="text-xs text-muted-foreground">Will create <span className="font-mono break-all">{target}</span></span> : null}
          </dd>
          <dt className="text-muted-foreground">Git</dt>
          <dd><label className="flex items-center gap-2"><input type="checkbox" checked={gitInit} onChange={event => setGitInit(event.target.checked)} disabled={busy} />Start a Git repository (git init)</label></dd>
          <dt className="text-muted-foreground">Scope</dt>
          <dd>
            Build the first version the plan describes, in this folder, on its current branch.
            {summary.firstVersion.length ? <ul className="mt-1 list-disc pl-5 text-xs text-muted-foreground">{summary.firstVersion.map(item => <li key={item}>{item}</li>)}</ul> : null}
          </dd>
          <dt className="text-muted-foreground">Commands</dt>
          <dd>
            {summary.commands.length
              ? <>Commands the plan mentions, which Claude Code may ask to run: <span className="font-mono text-xs">{summary.commands.join(' · ')}</span></>
              : 'The plan names no command. Claude Code may still ask to run some; you decide each time.'}
            <span className="block text-xs text-muted-foreground">Axio runs none of them and installs nothing.</span>
          </dd>
          <dt className="text-muted-foreground">Permissions</dt>
          <dd>
            Your own Claude Code, in a terminal in the new folder, with no permission flag: it asks before each edit and each command, and you answer it there. Axio answers none, types nothing, and never bypasses its prompts. Nothing is pushed or published.
            {!claude.usable ? <span role="alert" className="mt-1 block text-warning">Claude Code cannot be used: {claude.reason} You can create the project only, then choose Manual or turn Claude Code on in Settings.</span> : null}
          </dd>
        </dl>
        <FormError message={error} />
        {started ? (
          <ol aria-label="Progress" aria-live="polite" className="grid gap-1 rounded-md border p-2">
            {(Object.keys(BUILD_STEP_LABEL) as BuildStep[]).map(step => {
              const item = progress[step];
              return (
                <li key={step} className="flex items-start gap-2">
                  {item?.status === 'running' ? <Loader2 className="mt-0.5 size-4 animate-spin text-muted-foreground" aria-hidden />
                    : item?.status === 'failed' ? <CircleAlert className="mt-0.5 size-4 text-destructive" aria-hidden />
                      : <Check className={item?.status === 'done' ? 'mt-0.5 size-4 text-muted-foreground' : 'mt-0.5 size-4 opacity-0'} aria-hidden />}
                  <span>{BUILD_STEP_LABEL[step]}: <span className={item?.status === 'failed' ? 'text-destructive' : 'text-muted-foreground'}>{item ? STATUS_TEXT[item.status] : 'Waiting'}</span>{item?.detail ? ` — ${item.detail}` : ''}</span>
                </li>
              );
            })}
          </ol>
        ) : null}
        {steps && steps.some(step => step.status === 'failed') ? (
          <ol aria-label="What was done" className="grid gap-1 text-xs">
            {steps.map(step => (
              <li key={step.step}>{STEP_LABEL[step.step]}: <span className={step.status === 'failed' ? 'text-destructive' : ''}>{STATUS_LABEL[step.status]}</span>{step.detail ? ` — ${step.detail}` : ''}</li>
            ))}
          </ol>
        ) : null}
      </div>
    </Dialog>
  );
}

const STATUS_TEXT = { running: 'Working…', done: 'Done', failed: 'Failed', skipped: 'Skipped' } as const;
