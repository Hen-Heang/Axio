// Rendered only inside SessionWorkspace, which is the client boundary.
import { useEffect, useState } from 'react';
import type { SessionRecord, TaskRecord } from '@ax-harness/core';
import { Button } from '@ax-harness/reference/components/ui/button';
import { Field, FormError, Select, TextArea } from '@/components/fields';
import { TemplateBrowser } from '@/components/template-browser';
import { TemplateInputs, type InputValues } from '@/components/template-inputs';
import { preview, send } from '@/lib/client/api';
import type { ProviderStatus, RenderedTemplate, TemplateSummary } from '@/lib/client/types';

/** The skill whose procedure is the main work of each phase. */
const PHASE_SKILL: Record<string, string> = {
  investigate: 'investigate', plan: 'plan-feature', implement: 'implement-feature', verify: 'test', review: 'backend-review', handoff: 'handoff',
};

/** The template a task's phase suggests: the phase's main built-in, else any template for that phase. */
export function suggestedTemplate(templates: readonly TemplateSummary[], phase: string): string {
  const early = ['requirement', 'load-context', 'investigate'];
  const target = early.includes(phase) ? 'investigate' : phase;
  const main = templates.find(template => template.builtIn && template.id === PHASE_SKILL[target]);
  const forPhase = templates.find(template => template.phase === target);
  return (main ?? forPhase ?? templates.find(template => template.id === 'investigate') ?? templates[0])?.id ?? '';
}

export function SessionStart({
  task,
  templates,
  providers,
  onStarted,
  onCancel,
}: {
  task: TaskRecord;
  templates: TemplateSummary[];
  providers: ProviderStatus;
  onStarted: (session: SessionRecord) => void;
  onCancel?: () => void;
}) {
  const claudeUsable = providers.claudeCode.available && providers.claudeCode.enabled;
  // After the plan is approved, a session may be an implementation session: the
  // person approves changes explicitly, and the work happens in their own client.
  const canImplement = task.phase === 'implement';
  const [intent, setIntent] = useState<'implement' | 'discuss'>(canImplement ? 'implement' : 'discuss');
  const implementing = canImplement && intent === 'implement';
  const [approved, setApproved] = useState(false);
  const [chosenProvider, setProvider] = useState<'claude-code' | 'manual'>(claudeUsable ? 'claude-code' : 'manual');
  const provider = implementing ? 'manual' : chosenProvider;
  const [templateId, setTemplateId] = useState(() => suggestedTemplate(templates, task.phase));
  const [rendered, setRendered] = useState<RenderedTemplate | null>(null);
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failedTemplate, setFailedTemplate] = useState<string | null>(null);
  const [inputs, setInputs] = useState<InputValues>({});
  // Loading while the shown rendering is for another template, or none has arrived yet.
  const loading = templateId !== '' && rendered?.template.id !== templateId && failedTemplate !== templateId;
  const chosen = templates.find(template => template.id === templateId);
  const chosenInputs = Object.fromEntries((chosen?.inputs ?? []).map(name => [name, inputs[name] ?? '']));
  const inputsKey = JSON.stringify(chosenInputs);

  useEffect(() => {
    if (!templateId) return;
    let current = true;
    // A short pause, so typing into a blank does not render on every key.
    const timer = window.setTimeout(() => void preview<RenderedTemplate>('/api/prompts/render', {
      templateId, taskId: task.id, inputs: JSON.parse(inputsKey),
    }).then(result => {
      if (!current) return;
      if (!result.ok) {
        setError(result.error);
        setFailedTemplate(templateId);
        setRendered(null);
        return;
      }
      setError(null);
      setRendered(result.data);
      setPrompt(result.data.text);
    }), inputsKey === '{}' ? 0 : 300);
    return () => { current = false; window.clearTimeout(timer); };
  }, [templateId, task.id, inputsKey]);

  async function start() {
    setBusy(true);
    setError(null);
    const result = await send<{ session: SessionRecord }>('POST', '/api/sessions', {
      taskId: task.id, provider, templateId: templateId || null, prompt, inputs: chosenInputs,
      ...(implementing ? { intent: 'implement', approved } : {}),
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onStarted(result.data.session);
  }

  const claudeNote = !providers.claudeCode.available
    ? providers.claudeCode.reason ?? 'Claude Code was not found.'
    : !providers.claudeCode.enabled
      ? 'Turned off. Turn it on in Settings.'
      : providers.running
        ? 'Another session is running; it will be refused until that ends.'
        : `Version ${providers.claudeCode.version ?? 'unknown'}, read-only plan mode, your own login.`;
  const blocked = (rendered?.missing.length ?? 0) > 0;

  return (
    <section aria-labelledby="start-heading" className="grid gap-4 rounded-lg border p-4">
      <h2 id="start-heading" className="text-base font-semibold">Start a session</h2>

      {canImplement ? (
        <fieldset className="grid gap-2">
          <legend className="text-sm font-medium">Session type</legend>
          <label className="flex items-start gap-2 text-sm">
            <input type="radio" name="intent" value="implement" checked={intent === 'implement'} onChange={() => setIntent('implement')} className="mt-1" />
            <span>Implementation <span className="block text-xs text-muted-foreground">Changes the project. You approve it, and Axio records the working tree first so the changes can be compared.</span></span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input type="radio" name="intent" value="discuss" checked={intent === 'discuss'} onChange={() => setIntent('discuss')} className="mt-1" />
            <span>Read-only <span className="block text-xs text-muted-foreground">Ask about the code without changing it.</span></span>
          </label>
        </fieldset>
      ) : null}

      <fieldset className="grid gap-2">
        <legend className="text-sm font-medium">Assistant</legend>
        <label className="flex items-start gap-2 text-sm">
          <input type="radio" name="provider" value="claude-code" checked={provider === 'claude-code'} disabled={!claudeUsable || implementing} onChange={() => setProvider('claude-code')} className="mt-1" />
          <span>Claude Code <span className="block text-xs text-muted-foreground">{implementing ? 'Read-only in Axio, so not available for implementation. Use Manual with your own Claude Code, which asks before each edit.' : claudeNote}</span></span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input type="radio" name="provider" value="manual" checked={provider === 'manual'} onChange={() => setProvider('manual')} className="mt-1" />
          <span>Manual <span className="block text-xs text-muted-foreground">Copy the prompt to any assistant and paste its reply back. Nothing is started.</span></span>
        </label>
      </fieldset>

      <Field label="Template" htmlFor="session-template" hint="Built-in templates follow the harness skills. Your own are on the Prompts page.">
        <Select id="session-template" value={templateId} onChange={event => setTemplateId(event.target.value)}>
          {templates.map(template => (
            <option key={template.id} value={template.id}>{template.title}{template.builtIn ? '' : ' (yours)'} · {template.phaseTitle}</option>
          ))}
        </Select>
      </Field>

      <TemplateBrowser templates={templates} value={templateId} suggested={suggestedTemplate(templates, task.phase)} onChange={setTemplateId} />

      <TemplateInputs names={chosen?.inputs ?? []} values={inputs} onChange={setInputs} missing={rendered?.missing ?? []} />

      <Field label="Prompt to send" htmlFor="session-prompt" hint="Filled from the task and your blanks. Edit freely; the session records that you did. Changing a blank refills it.">
        <TextArea id="session-prompt" value={prompt} onChange={event => setPrompt(event.target.value)} className="min-h-64 font-mono text-xs" disabled={loading} />
      </Field>
      {rendered?.missing.length ? (
        <p role="alert" className="text-sm text-destructive">The template needs values that are not filled in: {rendered.missing.join(', ')}. It cannot be sent.</p>
      ) : null}
      {rendered?.empty.length ? (
        <p className="text-xs text-muted-foreground">Empty, sent as “(none recorded)”: {rendered.empty.join(', ')}.</p>
      ) : null}
      {provider === 'claude-code' ? (
        <p className="text-xs text-muted-foreground">Runs Claude Code in the project folder as you, with your Claude login, with only the Read, Grep and Glob tools and no MCP servers. It may read and search files there; it cannot run commands or change anything. Your own Claude Code hooks still run.</p>
      ) : null}

      {implementing ? (
        <label className="flex items-start gap-2 rounded-md border p-3 text-sm">
          <input type="checkbox" checked={approved} onChange={event => setApproved(event.target.checked)} className="mt-1" />
          <span>
            I approve changes to this project for this task.
            <span className="block text-xs text-muted-foreground">Run the prompt in your own Claude Code or IDE, where you confirm each edit. Axio does not edit, stage or commit anything. Your approval and the current working tree are recorded.</span>
          </span>
        </label>
      ) : null}

      <FormError message={error} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={start} disabled={busy || loading || blocked || prompt.trim() === '' || (provider === 'claude-code' && !claudeUsable) || (implementing && !approved)}>
          {busy ? 'Starting…' : implementing ? 'Approve and start' : provider === 'manual' ? 'Start manual session' : 'Start with Claude Code'}
        </Button>
        {onCancel ? <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button> : null}
      </div>
    </section>
  );
}
