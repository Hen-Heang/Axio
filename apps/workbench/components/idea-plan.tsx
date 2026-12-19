'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, CircleAlert, FolderPlus, History, Lightbulb, MessageSquare, Pencil } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { Dialog } from '@/components/dialog';
import { Field, FormError, TextArea, TextInput } from '@/components/fields';
import { Markdown } from '@/components/markdown';
import { get, send } from '@/lib/client/api';
import { planSections } from '@/lib/idea-plan';

/*
 * An idea's plan: the assistant's proposal, read-only, in its sections. The person can
 * edit it (each save is a revision), ask for changes in the conversation below, save the
 * idea for later, or approve it and create the project folder. Creating the folder is one
 * click with every step reported; implementation is then approved on its own, as always.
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
}) {
  const router = useRouter();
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

  async function approve() {
    if (!newest) return;
    setBusy(true);
    setError(null);
    const reply = await send<{ plan: Plan }>('POST', `/api/tasks/${taskId}/plan`, { op: 'approve', revision: newest.n });
    setBusy(false);
    if (!reply.ok) { setError(reply.error); return; }
    setPlan(reply.data.plan);
    setCreating(true);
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
    <section aria-labelledby="idea-plan-heading" className="grid gap-3 border-b bg-muted/20 px-4 py-4">
      <div className="flex flex-wrap items-center gap-2">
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
        <p className="text-sm text-muted-foreground">
          {latestSession?.running
            ? 'The assistant is writing the plan. It reads nothing of yours and changes nothing.'
            : latestSession
              ? 'When the assistant replies, its plan appears here to review.'
              : 'Start a planning session below to get a proposed plan.'}
        </p>
      ) : editing ? (
        <div className="grid gap-2">
          <Field label="Plan" htmlFor="idea-plan-edit" hint="Markdown. Saving keeps the earlier revisions.">
            <TextArea id="idea-plan-edit" value={draft} onChange={event => setDraft(event.target.value)} rows={16} className="font-mono text-xs" />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void saveEdit()} disabled={busy || !draft.trim()}>Save revision</Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)} disabled={busy}>Cancel</Button>
          </div>
        </div>
      ) : (
        <div className="grid max-h-[50vh] gap-3 overflow-y-auto rounded-md border bg-background p-3" tabIndex={0} aria-label="Proposed plan">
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
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => void approve()} disabled={busy}>
            <Check aria-hidden />Approve and create project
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
        <ol id="idea-plan-history" className="grid gap-1 text-xs text-muted-foreground">
          {[...plan.revisions].reverse().map(revision => (
            <li key={revision.n}>
              Revision {revision.n} · {revision.source === 'assistant' ? 'assistant' : 'edited'} · <time dateTime={revision.at}>{new Date(revision.at).toLocaleString()}</time>
              {plan.approved?.revision === revision.n ? ' · approved' : ''}
            </li>
          ))}
        </ol>
      ) : null}

      <CreateProjectDialog
        open={creating}
        onClose={() => setCreating(false)}
        taskId={taskId}
        projectId={projectId}
        projectName={projectName}
        initialRoot={initialRoot}
        suggestedFolder={suggestedFolder}
        toImplement={toImplement}
        onCreated={() => router.push(`/tasks/${taskId}?start=implement`)}
      />
    </section>
  );
}

function CreateProjectDialog({
  open, onClose, taskId, projectId, projectName, initialRoot, suggestedFolder, toImplement, onCreated,
}: {
  open: boolean;
  onClose: () => void;
  taskId: string;
  projectId: string;
  projectName: string;
  initialRoot: string | null;
  suggestedFolder: string;
  toImplement: string[];
  onCreated: () => void;
}) {
  const [root, setRoot] = useState(initialRoot);
  const [rootDraft, setRootDraft] = useState(initialRoot ?? '');
  const [folder, setFolder] = useState(suggestedFolder);
  const [gitInit, setGitInit] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);

  async function saveRoot() {
    setBusy(true);
    setError(null);
    const reply = await send<{ settings: { projectsRoot: string | null } }>('PUT', '/api/personal/projects-root', { projectsRoot: rootDraft });
    setBusy(false);
    if (!reply.ok) { setError(reply.error); return; }
    setRoot(reply.data.settings.projectsRoot);
  }

  async function create() {
    setBusy(true);
    setError(null);
    setMoveError(null);
    const reply = await send<{ steps: Step[]; project: { id: string } | null }>('POST', `/api/ideas/${projectId}/create`, { taskId, folderName: folder, gitInit });
    if (!reply.ok) { setBusy(false); setError(reply.error); return; }
    setSteps(reply.data.steps);
    if (!reply.data.project) { setBusy(false); return; }
    // The task walks the lifecycle to Implement, one phase at a time, as the plan card does.
    for (const phase of toImplement) {
      const moved = await send('PATCH', `/api/tasks/${taskId}`, { phase });
      if (!moved.ok) { setBusy(false); setMoveError(`The project was created, but the task could not move to ${phase}: ${moved.error}`); return; }
    }
    setBusy(false);
    onCreated();
  }

  const failed = steps?.some(step => step.status === 'failed');
  const target = root ? `${root.replace(/[\\/]+$/, '')}${root.includes('\\') ? '\\' : '/'}${folder}` : null;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Create the project"
      description={`Axio makes one new, empty folder for ${projectName}, writes the approved plan to PLAN.md and adds it to your projects. It installs nothing and runs no scaffolder; Claude Code sets the project up when you build, asking you before each command.`}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>Not now</Button>
          <Button size="sm" onClick={() => void create()} disabled={busy || !root || !folder.trim() || Boolean(steps && !failed)}>
            <FolderPlus aria-hidden />{failed ? 'Try again' : 'Create project'}
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        {root ? (
          <p className="text-sm">Personal projects folder: <span className="font-mono text-xs break-all">{root}</span>{' '}
            <button type="button" className="text-xs underline underline-offset-2" onClick={() => setRoot(null)}>Change</button>
          </p>
        ) : (
          <div className="grid gap-2">
            <Field label="Personal projects folder" htmlFor="projects-root" hint="An existing folder for your personal projects, such as ~/Projects written out in full. Never a Work folder.">
              <TextInput id="projects-root" value={rootDraft} onChange={event => setRootDraft(event.target.value)} placeholder="/Users/you/Projects" />
            </Field>
            <div><Button size="sm" variant="outline" onClick={() => void saveRoot()} disabled={busy || !rootDraft.trim()}>Use this folder</Button></div>
          </div>
        )}
        <Field label="Folder name" htmlFor="project-folder" hint="Letters, digits, dots, dashes or underscores. It must not exist yet.">
          <TextInput id="project-folder" value={folder} onChange={event => setFolder(event.target.value)} spellCheck={false} />
        </Field>
        {target ? <p className="text-xs text-muted-foreground">Will create <span className="font-mono break-all">{target}</span></p> : null}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={gitInit} onChange={event => setGitInit(event.target.checked)} />
          Start a Git repository there (git init)
        </label>
        <FormError message={error} />
        {steps ? (
          <ol aria-label="What was done" className="grid gap-1 text-sm">
            {steps.map(step => (
              <li key={step.step} className="flex items-start gap-2">
                {step.status === 'failed' ? <CircleAlert className="mt-0.5 size-4 text-destructive" aria-hidden /> : <Check className="mt-0.5 size-4 text-muted-foreground" aria-hidden />}
                <span>{STEP_LABEL[step.step]}: <span className={step.status === 'failed' ? 'text-destructive' : ''}>{STATUS_LABEL[step.status]}</span>{step.detail ? ` — ${step.detail}` : ''}</span>
              </li>
            ))}
          </ol>
        ) : null}
        {moveError ? <p role="alert" className="text-sm text-destructive">{moveError}</p> : null}
      </div>
    </Dialog>
  );
}
