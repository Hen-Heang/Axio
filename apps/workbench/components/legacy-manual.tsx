'use client';

import { useState } from 'react';
import { SquareTerminal } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { get } from '@/lib/client/api';

/*
 * An approved implementation saved in Manual mode, opened in Personal with Claude Code
 * available: one question instead of the copy-and-paste controls. Continuing opens the
 * person's own Claude Code with the task's implementation prompt (rendered again, not the
 * earlier conversation); staying keeps the Manual session exactly as it was. Nothing is
 * sent until they choose, and the session's records are not changed by the choice.
 */
export function LegacyManualChoice({ taskId, busy, onContinue, onStay }: {
  taskId: string;
  busy: boolean;
  onContinue: () => void;
  onStay: () => void;
}) {
  const [prompt, setPrompt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function load(open: boolean) {
    if (!open || prompt !== null) return;
    const reply = await get<{ prompt: string }>(`/api/terminals/claude-build?taskId=${encodeURIComponent(taskId)}&prompt=1`);
    if (reply.ok) setPrompt(reply.data.prompt);
    else setError(reply.error);
  }
  return (
    <section aria-label="Manual session" className="grid gap-2 rounded-xl border bg-card p-3 text-sm shadow-xs">
      <p>This session was started in Manual mode.</p>
      <details onToggle={event => void load((event.currentTarget as HTMLDetailsElement).open)} className="text-xs">
        <summary className="cursor-pointer text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">What Claude Code receives</summary>
        <p className="mt-1 text-muted-foreground">The task’s implementation prompt, not the earlier conversation.</p>
        {error ? <p role="alert" className="mt-1 text-destructive">{error}</p> : null}
        {prompt !== null ? <pre className="mt-1 max-h-48 overflow-auto rounded-md bg-muted p-2 font-mono text-[11px] whitespace-pre-wrap">{prompt}</pre> : null}
      </details>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" onClick={onContinue} disabled={busy} aria-busy={busy}><SquareTerminal aria-hidden />{busy ? 'Opening…' : 'Continue with Claude Code'}</Button>
        <Button type="button" size="sm" variant="outline" onClick={onStay}>Stay in Manual</Button>
      </div>
    </section>
  );
}
