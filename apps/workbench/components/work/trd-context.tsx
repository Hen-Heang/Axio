'use client';

import { useId, useState } from 'react';
import { Check, ChevronDown, Copy, ShieldCheck } from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';
import {
  assembleContext, CONTEXT_PRESETS, CONTEXT_SECTION_LABEL, CONTEXT_SECTIONS,
  type ContextPreset, type ContextSection, type ContextSectionId,
} from '@/lib/work/context';

/**
 * The five AI actions. Each copies its prompt with the chosen context for the person to
 * paste into their own company-approved session; none runs, sends or edits anything.
 * Implement keeps the workspace's own rule: an implementation session needs the
 * person's approval there.
 */
export const AI_ACTIONS = [
  { id: 'understand', label: 'Understand', preset: 'standard', prompt: 'Read-only investigation. Explain this TRD: the business requirement, the relevant code, the affected modules and possible risks. Point out missing information. Do not edit files.' },
  { id: 'plan', label: 'Plan', preset: 'standard', prompt: 'Read-only. Prepare an implementation plan for this TRD: steps, files to inspect and likely to change, test cases for each acceptance criterion, risks and questions to ask before starting. Do not edit files.' },
  { id: 'implement', label: 'Implement', preset: 'standard', prompt: 'Implement this TRD following the approved plan, within its scope only. Keep to the existing conventions, add or update tests for the acceptance criteria, and run them. Report every changed file and quote the test output. Do not commit, push or change branches.' },
  { id: 'verify', label: 'Verify', preset: 'review', prompt: 'Compare the current implementation with the requirement and each acceptance criterion below. For each, say implemented / missing / untested, with file:line evidence and the test that proves it. Do not claim a test passed unless you ran it and quote its output.' },
  { id: 'summarize', label: 'Summarize', preset: 'review', prompt: 'Write a concise work report for this TRD from the evidence below only: what changed, which tests ran and their results, what is blocked, and what remains. Do not invent work or results.' },
] as const satisfies readonly { id: string; label: string; preset: ContextPreset; prompt: string }[];

/** Less common prompts, kept out of the main row. */
export const MORE_ACTIONS = [
  { id: 'review-failure', label: 'Analyze review failure', preset: 'review', prompt: 'WE-ADP\'s review lists failed items (below). Explain why each likely failed, which requirement may have been missed, which implementation to check and what evidence would show it is fixed. Keep your interpretation separate from the reviewer\'s words. Do not change files.' },
] as const satisfies readonly { id: string; label: string; preset: ContextPreset; prompt: string }[];

function presetIds(preset: ContextPreset, sections: readonly ContextSection[]): Set<ContextSectionId> {
  const available = new Set(sections.map(section => section.id));
  return new Set(CONTEXT_PRESETS[preset].sections.filter(id => available.has(id)));
}

export function actionText(action: { prompt: string; preset: ContextPreset }, sections: readonly ContextSection[]): string {
  return `${action.prompt}\n\n${assembleContext(sections, presetIds(action.preset, sections))}`;
}

/** A labelled copy button. */
export function CopyText({ value, children, primary = false, className }: { value: string; children: React.ReactNode; primary?: boolean; className?: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setState('copied');
    } catch {
      setState('failed');
    }
    window.setTimeout(() => setState('idle'), 2000);
  }
  return (
    <button
      type="button"
      onClick={copy}
      className={cn(
        'inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
        primary ? 'border-transparent bg-primary text-primary-foreground hover:bg-primary/90' : 'hover:bg-muted',
        className,
      )}
    >
      {state === 'copied' ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
      {children}
      <span role="status" className="sr-only">{state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : ''}</span>
    </button>
  );
}

/** Says plainly where the text may go: nowhere, until the person pastes it. */
export function ProviderNote() {
  return (
    <p className="flex items-start gap-2 rounded-md border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
      <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>
        <span className="font-medium text-foreground">Company data · copy only.</span> Axio sends nothing. Paste only into your company-approved Claude Code (the company subscription), never into a personal AI account.
      </span>
    </p>
  );
}

/** Understand · Plan · Implement · Verify · Summarize, then a More menu. */
export function AiActions({ sections }: { sections: readonly ContextSection[] }) {
  const [more, setMore] = useState(false);
  const id = useId();
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="AI actions">
      {AI_ACTIONS.map(action => (
        <CopyText key={action.id} value={actionText(action, sections)}>{action.label}</CopyText>
      ))}
      <div className="relative">
        <button type="button" aria-expanded={more} aria-controls={id} onClick={() => setMore(value => !value)} className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-sm text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          More<ChevronDown className="size-3.5" aria-hidden />
        </button>
        {more ? (
          <div id={id} className="absolute right-0 z-20 mt-1 grid min-w-56 gap-1 rounded-md border bg-popover p-1 shadow-md">
            {MORE_ACTIONS.map(action => <CopyText key={action.id} value={actionText(action, sections)} className="justify-start border-0">{action.label}</CopyText>)}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * The context preview: choose a preset or individual sections, see exactly what would
 * be copied, and copy it. Opening it sends nothing.
 */
export function TrdContextPanel({ sections }: { sections: readonly ContextSection[] }) {
  const [preset, setPreset] = useState<ContextPreset | 'custom'>('standard');
  const [chosen, setChosen] = useState<Set<ContextSectionId>>(() => presetIds('standard', sections));
  const available = new Set(sections.map(section => section.id));
  const text = assembleContext(sections, chosen);

  function choosePreset(next: ContextPreset) {
    setPreset(next);
    setChosen(presetIds(next, sections));
  }
  function toggle(sectionId: ContextSectionId) {
    setPreset('custom');
    setChosen(current => {
      const next = new Set(current);
      if (next.has(sectionId)) next.delete(sectionId);
      else next.add(sectionId);
      return next;
    });
  }

  return (
    <div className="grid gap-3">
      <ProviderNote />
      <div role="group" aria-label="Context preset" className="flex flex-wrap gap-1">
        {(Object.keys(CONTEXT_PRESETS) as ContextPreset[]).map(entry => (
          <button
            key={entry}
            type="button"
            aria-pressed={preset === entry}
            title={CONTEXT_PRESETS[entry].hint}
            onClick={() => choosePreset(entry)}
            className={cn('h-7 rounded-md border px-2.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring', preset === entry ? 'border-foreground/30 bg-muted font-medium' : 'text-muted-foreground hover:text-foreground')}
          >
            {CONTEXT_PRESETS[entry].label}{entry === 'standard' ? ' (recommended)' : ''}
          </button>
        ))}
      </div>
      <fieldset className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <legend className="sr-only">Sections</legend>
        {CONTEXT_SECTIONS.map(sectionId => (
          <label key={sectionId} className={cn('inline-flex items-center gap-1.5', !available.has(sectionId) && 'text-muted-foreground')}>
            <input type="checkbox" checked={chosen.has(sectionId)} disabled={!available.has(sectionId)} onChange={() => toggle(sectionId)} />
            {CONTEXT_SECTION_LABEL[sectionId]}
          </label>
        ))}
      </fieldset>
      <pre aria-label="Context preview" className="max-h-96 overflow-auto rounded-md border bg-muted/20 p-3 text-xs whitespace-pre-wrap break-words">{text || 'Nothing selected.'}</pre>
      <div className="flex flex-wrap items-center gap-2">
        <CopyText value={text} primary>Copy context</CopyText>
        <span className="text-xs text-muted-foreground tabular-nums">{text.length.toLocaleString()} characters</span>
      </div>
      <div className="grid gap-1">
        <h3 className="text-sm font-semibold">AI actions <span className="font-normal text-muted-foreground">· each copies its prompt with its own preset</span></h3>
        <AiActions sections={sections} />
      </div>
    </div>
  );
}
