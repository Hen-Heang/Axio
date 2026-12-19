'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useRouter } from 'next/navigation';
import type { SessionRecord, TaskRecord } from '@ax-harness/core';
import { BookText, ChevronDown, FolderOpen, Lightbulb, SlidersHorizontal } from 'lucide-react';
import { openAddProject } from '@/components/add-project-dialog';
import { NEW_SESSION } from '@/components/shell/global-shortcuts';
import { setPreference, usePreference } from '@/components/shell/preferences';
import { LAST_PROJECT_KEY, LAST_PROVIDER_KEY, PROJECT_ADDED } from '@/lib/add-project';
import { Button } from '@ax-harness/reference/components/ui/button';
import { cn } from '@ax-harness/reference/lib/utils';
import { Field, FormError, Select, TextArea } from '@/components/fields';
import { openSettings } from '@/components/settings/settings-dialog';
import { TemplateBrowser } from '@/components/template-browser';
import { TemplateInputs, type InputValues } from '@/components/template-inputs';
import { suggestedTemplate } from '@/components/session-start';
import { preview, send } from '@/lib/client/api';
import { useDraft } from '@/lib/client/drafts';
import type { ProviderStatus, RenderedTemplate, TemplateSummary } from '@/lib/client/types';
import { splitCapture } from '@/lib/capture';
import { parseWorkflowCommand, workflowDetails, workflowSuggestions, type WorkflowSummary } from '@/lib/workflow-commands';
import { WorkflowCard, WorkflowSuggestions } from '@/components/workflow-command';
import { ideaPlanPrompt } from '@/lib/idea-plan';

/*
 * Quick Start, Home's composer: describe the work, choose the project and the assistant,
 * and start. What kind of work, the template and its blanks, the exact prompt (to read or
 * edit) and Create task only sit behind Advanced options. Nothing is created until Start: an abandoned draft
 * leaves no task behind (its text stays in this browser tab only). Starting creates
 * the task and its first session through the same routes the task page uses, so the
 * same validation, permissions and records apply. Choosing an intent only chooses a
 * template; it never changes what the assistant may do.
 */

type Intent = 'investigate' | 'plan' | 'implement' | 'review' | 'verify' | 'handoff';

/**
 * The modes the person chooses between. Ask, Plan, Verify and Review start Claude Code
 * read-only (or a manual session); Build is never started from here: it creates the task
 * and opens its implementation setup, where the person approves changes, Axio records
 * the baseline, and the person's own client edits in a task terminal. A mode picks a
 * template and a path; it never widens the assistant's permissions.
 */
export const MODES: { id: Intent; label: string; option: string }[] = [
  { id: 'investigate', label: 'Ask', option: 'Ask · read-only' },
  { id: 'plan', label: 'Plan', option: 'Plan · read-only' },
  { id: 'implement', label: 'Build', option: 'Build · your Claude in a terminal' },
  { id: 'verify', label: 'Verify', option: 'Verify · read-only' },
  { id: 'review', label: 'Review', option: 'Review · read-only' },
];

const INTENTS: { id: Intent; label: string }[] = [
  { id: 'investigate', label: 'Investigate' },
  { id: 'plan', label: 'Plan' },
  { id: 'implement', label: 'Implement' },
  { id: 'review', label: 'Review' },
  { id: 'verify', label: 'Verify' },
  { id: 'handoff', label: 'Handoff' },
];

const DRAFT_KEY = 'home:composer';
/** The picker's last option, which opens Add project instead of choosing. */
const ADD_PROJECT = '__add-project__';
/** The picker's first option in Personal: an idea with no project folder yet, planned read-only. */
export const NEW_IDEA = '__new-idea__';
const PREVIEW_DELAY_MS = 300;

export function HomeComposer({
  projects,
  defaultProjectId,
  explicitProject = false,
  focusOnMount = false,
  initialTemplateId = null,
  templates,
  providers,
  groupContext = null,
  workflows = [],
  initialWorkflow = null,
  allowIdea = false,
}: {
  /** Personal Home: offer "New idea" (plan first, create the folder on approval). */
  allowIdea?: boolean;
  /** Workflow commands (`/ax-task` …) from the harness catalog: type `/` to choose one. */
  workflows?: WorkflowSummary[];
  /** A workflow chosen in Search before arriving here: the composer starts with its command. */
  initialWorkflow?: string | null;
  projects: { id: string; name: string }[];
  /** "Across the group": bounded context about a Personal group's repositories, for the named project. */
  groupContext?: { groupName: string; projectId: string; text: string } | null;
  defaultProjectId: string | null;
  /** The project was named in the link (a project's New session): keep it. */
  explicitProject?: boolean;
  /** Arrived from New session: put the cursor in the composer. */
  focusOnMount?: boolean;
  /** A template chosen in the Prompt Library before arriving here. */
  initialTemplateId?: string | null;
  templates: TemplateSummary[];
  providers: ProviderStatus;
}) {
  const router = useRouter();
  const claudeUsable = providers.claudeCode.available && providers.claudeCode.enabled;
  const [text, setText] = useDraft(DRAFT_KEY);
  // The project and assistant last used in this browser, unless the link named a project
  // or the person has chosen here. Read through the preference store, so the server's
  // render and the first client render agree.
  const storedProject = usePreference(LAST_PROJECT_KEY);
  const storedProvider = usePreference(LAST_PROVIDER_KEY);
  const [pickedProject, setProjectId] = useState<string | null>(explicitProject ? defaultProjectId : null);
  const projectId = pickedProject
    ?? (storedProject && projects.some(project => project.id === storedProject) ? storedProject : defaultProjectId ?? projects[0]?.id ?? (allowIdea ? NEW_IDEA : ''));
  const isIdea = allowIdea && projectId === NEW_IDEA;
  const initialTemplate = templates.find(template => template.id === initialTemplateId);
  const [intent, setIntent] = useState<Intent>(() => INTENTS.find(option => option.id === initialTemplate?.phase && option.id !== 'implement')?.id ?? 'investigate');
  const [pickedTemplateId, setTemplateId] = useState(() => initialTemplate?.id ?? suggestedTemplate(templates, 'investigate'));
  const [pickedProvider, setProvider] = useState<'claude-code' | 'manual' | null>(null);
  const provider = pickedProvider
    ?? (storedProvider === 'manual' || !claudeUsable ? 'manual' : 'claude-code');
  const [rendered, setRendered] = useState<RenderedTemplate | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [edited, setEdited] = useState<string | null>(null);
  // Advanced options start open only when a template was chosen before arriving here.
  const [advanced, setAdvanced] = useState(Boolean(initialTemplate));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdTask, setCreatedTask] = useState<string | null>(null);
  const [inputs, setInputs] = useState<InputValues>({});
  const sequence = useRef(0);
  const textArea = useRef<HTMLTextAreaElement>(null);
  const [suggestionIndex, setSuggestionIndex] = useState(0);
  const [suggestionsClosed, setSuggestionsClosed] = useState(false);

  // Arrived from Search with a workflow: start the draft with its command.
  useEffect(() => {
    const named = workflows.find(workflow => workflow.id === initialWorkflow);
    if (!named) return;
    const parsed = parseWorkflowCommand(text, workflows);
    if (parsed?.workflow.id !== named.id) setText(`/${named.id} ${parsed?.rest ?? text}`);
    textArea.current?.focus();
  // Only when the link names a workflow.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialWorkflow]);

  // New session (sidebar, Alt+N, Search) lands here with the cursor in the composer.
  useEffect(() => {
    const focus = () => {
      textArea.current?.focus();
      textArea.current?.scrollIntoView({ block: 'nearest' });
    };
    if (focusOnMount) focus();
    window.addEventListener(NEW_SESSION, focus);
    return () => window.removeEventListener(NEW_SESSION, focus);
  }, [focusOnMount]);

  // A project added from the picker (or anywhere else while Home is open) becomes the choice.
  useEffect(() => {
    const chosen = (event: Event) => {
      const id = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (id) { setProjectId(id); setEdited(null); }
    };
    window.addEventListener(PROJECT_ADDED, chosen);
    return () => window.removeEventListener(PROJECT_ADDED, chosen);
  }, []);

  function chooseProject(value: string) {
    if (value === ADD_PROJECT) {
      openAddProject();
      return;
    }
    setProjectId(value);
    setEdited(null);
    if (value !== NEW_IDEA) setPreference(LAST_PROJECT_KEY, value);
  }

  function newIdea() {
    setProjectId(NEW_IDEA);
    setEdited(null);
    textArea.current?.focus();
  }

  function chooseProvider(value: 'claude-code' | 'manual') {
    setProvider(value);
    setPreference(LAST_PROVIDER_KEY, value);
  }

  // `/ax-task Improve the login page`: the command chooses the workflow, the rest is the task.
  const command = parseWorkflowCommand(text, workflows);
  const workflow = command?.workflow ?? null;
  const suggestions = suggestionsClosed ? [] : workflowSuggestions(text, workflows);
  const { title, description: typed } = splitCapture(command ? command.rest : text);
  const [withGroup, setWithGroup] = useState(true);
  const groupApplies = groupContext !== null && groupContext.projectId === projectId && withGroup;
  // The group's context is part of the task's details, so the task records what was sent.
  const description = [typed, workflow ? workflowDetails(workflow) : '', groupApplies ? groupContext!.text : ''].filter(Boolean).join('\n\n');
  // A workflow decides the template and the mode; without one the person's choices stand.
  const templateId = workflow && templates.some(template => template.id === workflow.templateId) ? workflow.templateId : pickedTemplateId;
  const effectiveIntent: Intent = workflow ? workflow.mode : intent;
  const chosen = templates.find(template => template.id === templateId);
  // Only the chosen template's blanks are sent; values typed for others stay in the form.
  const chosenInputs = Object.fromEntries((chosen?.inputs ?? []).map(name => [name, inputs[name] ?? '']));
  const inputsKey = JSON.stringify(chosenInputs);

  // The preview follows the draft, a moment after typing stops. It creates nothing.
  useEffect(() => {
    if (!title || !projectId || !templateId || isIdea) return;
    const request = ++sequence.current;
    const timer = window.setTimeout(() => {
      void preview<RenderedTemplate>('/api/prompts/render', { templateId, projectId, title, description, inputs: JSON.parse(inputsKey) }).then(reply => {
        if (request !== sequence.current) return;
        if (reply.ok) {
          setRendered(reply.data);
          setPreviewError(null);
        } else {
          setPreviewError(reply.error);
        }
      });
    }, PREVIEW_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [title, description, projectId, templateId, inputsKey, isIdea]);

  const current = title && rendered?.template.id === templateId ? rendered : null;
  const prompt = edited ?? current?.text ?? '';
  const missing = current?.missing ?? [];
  const building = !isIdea && effectiveIntent === 'implement';
  const canStart = isIdea
    ? Boolean(title) && !busy && (provider === 'manual' || claudeUsable)
    : building
    ? Boolean(title && projectId) && !busy
    : Boolean(title && projectId && templateId && current && missing.length === 0 && prompt.trim()) && !busy
      && (provider === 'manual' || claudeUsable);

  function chooseIntent(next: Intent) {
    setIntent(next);
    setTemplateId(suggestedTemplate(templates, next));
    setEdited(null);
  }

  async function createTask(): Promise<TaskRecord | null> {
    const created = await send<{ task: TaskRecord }>('POST', '/api/tasks', { projectId, title, description });
    if (!created.ok) {
      setError(created.error);
      return null;
    }
    return created.data.task;
  }

  /**
   * An idea: recorded as a Personal project with no folder yet, then a task and a
   * read-only planning session asking for a structured plan. Nothing of the person's is
   * read or written; the folder is created only when they approve the plan.
   */
  async function startIdea() {
    setBusy(true);
    setError(null);
    setCreatedTask(null);
    const idea = await send<{ project: { id: string } }>('POST', '/api/ideas', { name: title });
    if (!idea.ok) { setBusy(false); setError(idea.error); return; }
    const created = await send<{ task: TaskRecord }>('POST', '/api/tasks', { projectId: idea.data.project.id, title, description: typed });
    if (!created.ok) { setBusy(false); setError(`The idea was saved, but its task could not be created: ${created.error}`); return; }
    const task = created.data.task;
    const started = await send<{ session: SessionRecord }>('POST', '/api/sessions', { taskId: task.id, provider, prompt: ideaPlanPrompt(title, typed) });
    setBusy(false);
    setText('');
    if (!started.ok) {
      setError(`The idea was saved, but planning did not start: ${started.error}`);
      setCreatedTask(task.id);
      return;
    }
    router.push(`/tasks/${task.id}?session=${started.data.session.id}`);
  }

  async function start() {
    if (!canStart) return;
    if (isIdea) {
      await startIdea();
      return;
    }
    if (building) {
      // Build: the task, then its implementation setup. Nothing starts and nothing is approved here.
      setBusy(true);
      setError(null);
      const task = await createTask();
      setBusy(false);
      if (!task) return;
      setText('');
      router.push(`/tasks/${task.id}?start=implement`);
      return;
    }
    setBusy(true);
    setError(null);
    setCreatedTask(null);
    const task = await createTask();
    if (!task) {
      setBusy(false);
      return;
    }
    const started = await send<{ session: SessionRecord }>('POST', '/api/sessions', { taskId: task.id, provider, templateId, prompt, inputs: chosenInputs });
    setBusy(false);
    if (!started.ok) {
      // The task exists now; say so rather than leaving it unmentioned.
      setError(`The task was created, but the session did not start: ${started.error}`);
      setCreatedTask(task.id);
      setText('');
      return;
    }
    setText('');
    router.push(`/tasks/${task.id}?session=${started.data.session.id}`);
  }

  async function taskOnly() {
    if (!title || !projectId || busy) return;
    setBusy(true);
    setError(null);
    const task = await createTask();
    setBusy(false);
    if (!task) return;
    setText('');
    router.push(`/tasks/${task.id}`);
  }

  function chooseWorkflow(chosenWorkflow: WorkflowSummary) {
    setText(`/${chosenWorkflow.id} `);
    setSuggestionIndex(0);
    setEdited(null);
    textArea.current?.focus();
  }

  function clearWorkflow() {
    setText(command ? command.rest : text);
    setEdited(null);
    textArea.current?.focus();
  }

  function onKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (suggestions.length > 0 && !event.nativeEvent.isComposing) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setSuggestionIndex(index => (index + step + suggestions.length) % suggestions.length);
        return;
      }
      if ((event.key === 'Enter' && !event.metaKey && !event.ctrlKey) || event.key === 'Tab') {
        event.preventDefault();
        chooseWorkflow(suggestions[Math.min(suggestionIndex, suggestions.length - 1)]!);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        setSuggestionsClosed(true);
        return;
      }
    }
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void start();
    }
  }

  const claudeNote = !providers.claudeCode.available
    ? providers.claudeCode.reason ?? 'Claude Code was not found.'
    : !providers.claudeCode.enabled ? 'Claude Code is off.' : null;

  // What stands between the person and Start, in one short line.
  const status = !title ? null
    : isIdea ? 'Axio saves the idea and asks the assistant for a plan, read-only, in an empty folder. No project folder is made until you approve the plan.'
    : building ? 'Build opens the task’s implementation setup: you approve changes there, Axio records the baseline, and your own Claude edits in a terminal, asking before each edit.'
    : previewError ? previewError
      : !current ? 'Preparing the prompt…'
        : missing.length ? `The template needs ${missing.join(', ')}.`
          : edited !== null ? 'Prompt edited by you; the session records that.'
            : null;

  return (
    <form
      aria-label="Start a session"
      onSubmit={event => { event.preventDefault(); void start(); }}
      className="grid gap-3 rounded-xl border bg-card p-3 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <label htmlFor="home-text" className="text-base font-semibold">What do you want to build today?</label>
        {allowIdea ? (
          <span className="flex items-center gap-1">
            <Button type="button" variant="ghost" size="sm" onClick={newIdea} aria-pressed={isIdea}><Lightbulb aria-hidden />New project</Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => openAddProject()}><FolderOpen aria-hidden />Open existing project</Button>
          </span>
        ) : null}
      </div>
      <TextArea
        ref={textArea}
        id="home-text"
        value={text}
        onChange={event => { setText(event.target.value); setSuggestionsClosed(false); setSuggestionIndex(0); }}
        onKeyDown={onKey}
        aria-controls="home-workflows"
        rows={2}
        aria-describedby="home-text-hint"
        className="max-h-64 min-h-16 resize-none border-0 bg-transparent px-1 text-base shadow-none field-sizing-content focus-visible:ring-0 sm:text-sm"
        placeholder={isIdea ? 'Describe your idea. The first line is its name.' : 'Describe your idea or improve an existing project… Type / for a workflow.'}
      />
      <WorkflowSuggestions id="home-workflows" suggestions={suggestions} active={Math.min(suggestionIndex, Math.max(0, suggestions.length - 1))} onChoose={chooseWorkflow} />
      {/* A text area cannot be a combobox, so the list is announced here instead. */}
      <p className="sr-only" aria-live="polite">
        {suggestions.length > 0
          ? `${suggestions.length} workflow${suggestions.length === 1 ? '' : 's'}. Up and down arrows move, Enter chooses, Escape closes. ${suggestions[Math.min(suggestionIndex, suggestions.length - 1)]!.label}.`
          : ''}
      </p>
      <p id="home-text-hint" className="sr-only">The first line becomes the task’s name; the rest is kept as its details. Type a slash to choose a workflow such as /ax-task. Nothing is saved until you start. Control or Command and Enter starts.</p>

      {groupContext && groupContext.projectId === projectId ? (
        <label className="flex items-start gap-2 px-1 text-xs text-muted-foreground">
          <input type="checkbox" className="mt-0.5 size-4" checked={withGroup} onChange={event => setWithGroup(event.target.checked)} />
          <span>Across the group “{groupContext.groupName}”: add its repositories’ names, folders and stacks as context. The assistant still works only in this project’s folder.</span>
        </label>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="home-project" className="sr-only">Project</label>
        <Select id="home-project" value={projectId} onChange={event => chooseProject(event.target.value)} className="h-8 w-auto max-w-56 min-w-0 font-medium">
          {projects.some(project => project.id === projectId) || isIdea ? null : <option value={projectId} disabled>Choose a project</option>}
          {allowIdea ? <option value={NEW_IDEA}>New idea · no project yet</option> : null}
          {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
          <option value={ADD_PROJECT}>+ Add project…</option>
        </Select>
        {isIdea ? (
          <span className="inline-flex h-8 items-center rounded-md border px-2 text-sm text-muted-foreground" title="An idea is planned first, read-only. The project folder is created when you approve the plan.">
            Plan · read-only
          </span>
        ) : workflow ? (
          <button
            type="button"
            onClick={clearWorkflow}
            aria-label={`Workflow ${workflow.label}, /${workflow.id}. Remove the workflow`}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border px-2 text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="font-medium">{workflow.label}</span>
            <span className="font-mono text-xs text-muted-foreground">/{workflow.id}</span>
            <span aria-hidden className="text-muted-foreground">×</span>
          </button>
        ) : (
          <>
            <label htmlFor="home-mode" className="sr-only">Mode</label>
            <Select id="home-mode" value={MODES.some(mode => mode.id === intent) ? intent : 'investigate'} onChange={event => chooseIntent(event.target.value as Intent)} className="h-8 w-auto max-w-60 min-w-0">
              {MODES.map(mode => <option key={mode.id} value={mode.id}>{mode.option}</option>)}
            </Select>
          </>
        )}
        <label htmlFor="home-provider" className="sr-only">Assistant</label>
        <Select id="home-provider" value={provider} hidden={building} onChange={event => chooseProvider(event.target.value as 'claude-code' | 'manual')} className="h-8 w-auto max-w-52 min-w-0">
          <option value="claude-code" disabled={!claudeUsable}>Claude Code · read-only{claudeUsable ? '' : ' (unavailable)'}</option>
          <option value="manual">Manual · copy and paste</option>
        </Select>
        <button
          type="button"
          aria-expanded={advanced}
          aria-controls="home-advanced"
          aria-label="Advanced options"
          title="Work type, template, prompt preview and Create task only"
          onClick={() => setAdvanced(value => !value)}
          className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-sm text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <SlidersHorizontal className="size-3.5" aria-hidden />
          Advanced
          <ChevronDown className={cn('size-3.5 transition-transform motion-reduce:transition-none', advanced && 'rotate-180')} aria-hidden />
        </button>
        <div className="ml-auto flex items-center gap-2">
          <Button type="submit" size="sm" disabled={!canStart} title="Ctrl+Enter or ⌘+Enter" aria-keyshortcuts="Control+Enter Meta+Enter">
            {busy ? 'Starting…' : isIdea ? 'Plan this idea' : building ? 'Create task and set up Build' : provider === 'manual' ? 'Start manual session' : 'Start with Claude Code'}
          </Button>
        </div>
      </div>

      {workflow && !isIdea ? (
        <WorkflowCard
          workflow={workflow}
          projectName={projects.find(project => project.id === projectId)?.name ?? null}
          provider={building ? null : provider}
        />
      ) : null}

      {status || (claudeNote && !claudeUsable) ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-xs text-muted-foreground" aria-live="polite">
          {status ? (
            <span>
              {status}
              {missing.length && !advanced ? <> <button type="button" onClick={() => setAdvanced(true)} className="font-medium text-foreground underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">Fill it in</button></> : null}
            </span>
          ) : null}
          {claudeNote && !claudeUsable ? (
            <span>
              {claudeNote}{' '}
              {providers.claudeCode.available ? (
                <button type="button" onClick={() => openSettings('providers')} className="font-medium text-foreground underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">Turn it on in Settings</button>
              ) : null}
            </span>
          ) : null}
        </div>
      ) : null}

      <div id="home-advanced" hidden={!advanced} className="grid gap-4 border-t pt-3">
        <p className="text-xs text-muted-foreground">
          The mode picks a template; the assistant’s permissions never widen. Claude Code always runs read-only here; Build edits only through your own client, after you approve.
        </p>

        <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
          <Field label="Template" htmlFor="home-template">
            <Select id="home-template" value={templateId} disabled={Boolean(workflow)} onChange={event => { setTemplateId(event.target.value); setEdited(null); }}>
              {templates.map(template => (
                <option key={template.id} value={template.id}>{template.title}{template.builtIn ? '' : ' (yours)'}</option>
              ))}
            </Select>
          </Field>
          <Link href="/prompts" className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            <BookText className="size-3.5" aria-hidden />Prompt Library
          </Link>
        </div>

        {workflow ? (
          <p className="text-xs text-muted-foreground">The workflow /{workflow.id} chooses the template. Remove the workflow to pick another.</p>
        ) : (
          <TemplateBrowser
            templates={templates}
            value={templateId}
            suggested={suggestedTemplate(templates, effectiveIntent)}
            onChange={id => { setTemplateId(id); setEdited(null); }}
          />
        )}

        <TemplateInputs
          names={chosen?.inputs ?? []}
          values={inputs}
          onChange={next => { setInputs(next); setEdited(null); }}
          missing={current?.missing ?? []}
        />

        <div className="grid gap-2">
          <Field
            label="Prompt to send"
            htmlFor="home-prompt"
            hint={!title ? 'Describe the task to see the prompt.' : current ? `${prompt.split('\n').length} lines, filled from the task and project. You may edit it; the session records that.` : undefined}
          >
            <TextArea
              id="home-prompt"
              value={prompt}
              onChange={event => setEdited(event.target.value)}
              className="min-h-48 font-mono text-xs"
              disabled={!current}
            />
          </Field>
          {edited !== null ? (
            <div><Button type="button" variant="ghost" size="sm" onClick={() => setEdited(null)}>Reset to the template</Button></div>
          ) : null}
          {current?.empty.length ? <p className="text-xs text-muted-foreground">Empty, sent as “(none recorded)”: {current.empty.join(', ')}.</p> : null}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" size="sm" onClick={() => void taskOnly()} disabled={busy || !title || !projectId}>Create task only</Button>
          <p className="min-w-0 flex-1 text-xs text-muted-foreground">
            {provider === 'claude-code'
              ? 'Claude Code runs in the project folder with only Read, Grep and Glob: it can read and search, never change anything. Each turn uses your own plan.'
              : 'Manual runs nothing: copy the prompt to any assistant and paste its reply back on the task page.'}
          </p>
        </div>
      </div>

      <FormError message={error} />
      {createdTask ? <p className="text-sm"><Link href={`/tasks/${createdTask}`} className="font-medium underline">Open the task</Link> to start its session there.</p> : null}
    </form>
  );
}
