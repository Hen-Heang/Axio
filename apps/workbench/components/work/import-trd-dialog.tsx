'use client';

import { useEffect, useId, useRef, useState, type SubmitEvent } from 'react';
import { useRouter } from 'next/navigation';
import { X } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import { cn } from '@ax-harness/reference/lib/utils';
import { Field, FormError, TextArea, TextInput } from '@/components/fields';
import { send } from '@/lib/client/api';
import { trapTab } from '@/lib/client/focus-trap';

/**
 * Manual TRD import, the fallback when WE-ADP is not connected: paste the JSON that
 * `get_trd` returned in Claude Code, or type the TRD number, title and criteria. The
 * text is stored as data and shown; nothing in it is run.
 */
export function ImportTrdDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<'form' | 'json'>('form');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = useId();

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const body = tab === 'json'
      ? { json: String(data.get('json') ?? '') }
      : { externalId: String(data.get('externalId') ?? ''), title: String(data.get('title') ?? ''), description: String(data.get('description') ?? ''), criteria: String(data.get('criteria') ?? '') };
    setBusy(true);
    setError(null);
    const reply = await send<{ record: { key: string } }>('POST', '/api/work/import', body);
    setBusy(false);
    if (!reply.ok) {
      setError(reply.error);
      return;
    }
    onClose();
    router.push(`/work/${reply.data.record.key}`);
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      onClose={onClose}
      onKeyDown={trapTab}
      className="m-auto w-[min(40rem,calc(100vw-2rem))] rounded-lg border bg-background p-0 text-foreground shadow-lg backdrop:bg-black/40"
    >
      <form onSubmit={submit} className="grid max-h-[85dvh] grid-cols-1 gap-4 overflow-y-auto p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id={`${id}-title`} className="text-base font-semibold">Import a TRD</h2>
            <p className="text-sm text-muted-foreground">Stored on this computer only, as a manual import. Axio sends nothing to WE-ADP.</p>
          </div>
          <Button type="button" variant="ghost" size="icon" aria-label="Close" onClick={onClose}><X className="size-4" aria-hidden /></Button>
        </div>
        <div role="group" aria-label="Import from" className="flex gap-1">
          {(['form', 'json'] as const).map(option => (
            <button key={option} type="button" aria-pressed={tab === option} onClick={() => setTab(option)}
              className={cn('h-7 rounded-md border px-2.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring', tab === option ? 'bg-muted font-medium' : 'text-muted-foreground')}>
              {option === 'form' ? 'Type it' : 'Paste get_trd JSON'}
            </button>
          ))}
        </div>
        {tab === 'json' ? (
          <Field label="get_trd result (JSON)" htmlFor={`${id}-json`} hint="In Claude Code, ask for the TRD with the developer MCP and copy the JSON it returned.">
            <TextArea id={`${id}-json`} name="json" required className="min-h-48 font-mono text-xs" spellCheck={false} />
          </Field>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[12rem_1fr]">
              <Field label="TRD number" htmlFor={`${id}-number`}>
                <TextInput id={`${id}-number`} name="externalId" required placeholder="TRD-000000-001" autoComplete="off" />
              </Field>
              <Field label="Title" htmlFor={`${id}-trd-title`}>
                <TextInput id={`${id}-trd-title`} name="title" required autoComplete="off" />
              </Field>
            </div>
            <Field label="Requirement" htmlFor={`${id}-description`}>
              <TextArea id={`${id}-description`} name="description" />
            </Field>
            <Field label="Acceptance criteria" htmlFor={`${id}-criteria`} hint="One per line. A line may start with its number, e.g. AC-01 Login is required.">
              <TextArea id={`${id}-criteria`} name="criteria" />
            </Field>
          </>
        )}
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy}>{busy ? 'Importing…' : 'Import'}</Button>
        </div>
      </form>
    </dialog>
  );
}
