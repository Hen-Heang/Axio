'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@ax-harness/reference/components/ui/button';
import { FormError } from '@/components/fields';
import { get, send } from '@/lib/client/api';
import type { ProviderStatus } from '@/lib/client/types';

/**
 * The opt-in for starting Claude Code from the workbench, with what it does and the
 * unresolved terms question stated plainly before anyone switches it on.
 */
export function ProviderSettings({ status: initial }: { status: ProviderStatus }) {
  const router = useRouter();
  const [status, setStatus] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const claude = status.claudeCode;

  async function toggle() {
    setBusy(true);
    setError(null);
    const result = await send<{ settings: { claudeCode: { enabled: boolean } } }>('PUT', '/api/settings', { claudeCodeEnabled: !claude.enabled });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setStatus(current => ({ ...current, claudeCode: { ...current.claudeCode, enabled: result.data.settings.claudeCode.enabled } }));
    router.refresh();
  }

  async function recheck() {
    setBusy(true);
    const result = await get<{ claudeCode: ProviderStatus['claudeCode']; running: string | null }>('/api/providers?fresh=1');
    setBusy(false);
    if (result.ok) setStatus({ claudeCode: result.data.claudeCode, running: result.data.running });
    else setError(result.error);
  }

  return (
    <section aria-labelledby="providers-heading" className="grid gap-4">
      <h2 id="providers-heading" className="text-lg font-semibold tracking-tight">Assistants</h2>

      <div className="grid gap-3 rounded-lg border p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-medium">Claude Code</h3>
          <span className="text-sm">
            {claude.available ? `Installed, version ${claude.version}` : 'Not available'} · <strong>{claude.enabled ? 'On' : 'Off'}</strong>
          </span>
        </div>
        {!claude.available && claude.reason ? <p className="text-sm text-muted-foreground">{claude.reason}</p> : null}
        <div className="grid gap-2 text-sm">
          <p>When this is on, starting a session runs <em>your own installed</em> <code className="font-mono text-xs">claude</code> program in the task’s project folder, as you, on the login you already set up in Claude Code. Axio:</p>
          <ul className="list-disc pl-5 text-muted-foreground">
            <li>gives it only the Read, Grep and Glob tools and no MCP servers, in plan mode: it may read and search the project, but cannot run commands or change files;</li>
            <li>sends your prompt on standard input and records what it prints;</li>
            <li>never reads, copies or forwards Claude Code’s credentials or transcript files, and withholds API keys from it;</li>
            <li>runs one session at a time, only when you press a button, never in a loop.</li>
          </ul>
          <p className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2">
            Terms: Anthropic’s documentation permits you to sign in to the unmodified Claude Code program with your own subscription, and forbids third parties from offering Claude login or routing plan credentials on behalf of their users. It does not say either way whether a personal tool you run for yourself may start that program for you. Turn this on only if you accept that uncertainty; manual sessions work without it.
          </p>
        </div>
        <FormError message={error} />
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={toggle} disabled={busy} variant={claude.enabled ? 'outline' : 'default'}>
            {claude.enabled ? 'Turn Claude Code off' : 'Turn Claude Code on'}
          </Button>
          <Button type="button" variant="ghost" onClick={recheck} disabled={busy}>Check again</Button>
        </div>
      </div>

      <div className="grid gap-1 rounded-lg border p-4 text-sm">
        <h3 className="font-medium">Manual</h3>
        <p className="text-muted-foreground">Always available. Copy a prompt into any assistant you are allowed to use and paste its reply and structured result back.</p>
      </div>
    </section>
  );
}
