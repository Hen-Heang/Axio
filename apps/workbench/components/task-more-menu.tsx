'use client';

import Link from 'next/link';
import { useId, useState } from 'react';
import { Check, Copy, Ellipsis, Pencil, SquareTerminal, TerminalSquare } from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';
import { POPOVER, POPOVER_ITEM, usePopover } from '@/components/popover';
import { TERMINAL_OPEN_EVENT } from '@/components/terminal-panel';
import { requestTaskEdit, setDrawerOpen } from '@/lib/client/task-drawer';
import { setPreference } from '@/components/shell/preferences';

/**
 * The task header's "More actions": what is needed now and then but should not sit in
 * the header. Edit task opens the details drawer with the editor; Open terminal shows the
 * bottom panel (starting a terminal only if none is open, as its button would).
 */
export function TaskMoreMenu({ taskId, detailsTabKey, hasProject }: {
  taskId: string;
  /** Where the drawer remembers its tab for the current view, so Edit task can choose Details. */
  detailsTabKey: string;
  hasProject: boolean;
}) {
  const { open, setOpen, box, trigger, onKeyDown } = usePopover();
  const [copied, setCopied] = useState(false);
  const uid = useId();

  function editTask() {
    setOpen(false);
    setPreference(detailsTabKey, 'details');
    setDrawerOpen(true);
    requestTaskEdit();
  }

  async function copyId() {
    try {
      await navigator.clipboard.writeText(taskId);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div ref={box} className="relative" onKeyDown={onKeyDown}>
      <button
        ref={trigger}
        type="button"
        aria-expanded={open}
        aria-controls={uid}
        aria-label="More actions"
        title="More actions"
        onClick={() => setOpen(value => !value)}
        className="grid size-8 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Ellipsis className="size-4" aria-hidden />
      </button>
      {open ? (
        <div id={uid} role="region" aria-label="More actions" className={cn(POPOVER, 'right-0 grid w-64')}>
          <button type="button" className={POPOVER_ITEM} onClick={editTask}>
            <Pencil className="size-4 text-muted-foreground" aria-hidden /> Edit task…
          </button>
          {hasProject ? (
            <>
              <button type="button" className={POPOVER_ITEM} onClick={() => { setOpen(false); window.dispatchEvent(new Event(TERMINAL_OPEN_EVENT)); }}>
                <TerminalSquare className="size-4 text-muted-foreground" aria-hidden /> Open terminal
                <kbd className="ml-auto font-mono text-[11px] text-muted-foreground">Ctrl+`</kbd>
              </button>
              <Link href={`/terminals?task=${encodeURIComponent(taskId)}`} className={POPOVER_ITEM} onClick={() => setOpen(false)}>
                <SquareTerminal className="size-4 text-muted-foreground" aria-hidden /> Open in Terminal workspace
              </Link>
            </>
          ) : null}
          <button type="button" className={POPOVER_ITEM} onClick={() => void copyId()}>
            {copied ? <Check className="size-4 text-success" aria-hidden /> : <Copy className="size-4 text-muted-foreground" aria-hidden />}
            {copied ? 'Copied' : 'Copy task ID'}
            <span className="ml-auto truncate font-mono text-[11px] text-muted-foreground">{taskId}</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
