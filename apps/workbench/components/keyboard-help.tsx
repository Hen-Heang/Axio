'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Keyboard } from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';

/*
 * A small "Keyboard shortcuts" button that shows the keys for the screen it sits on,
 * in place of a paragraph that explained them. A disclosure, not a dialog: Escape or a
 * click elsewhere closes it, and focus goes back to the button.
 */

export interface Shortcut { keys: string; action: string }

export function KeyboardHelp({ shortcuts, className, align = 'right', placement = 'above' }: {
  shortcuts: readonly Shortcut[];
  className?: string;
  align?: 'left' | 'right';
  placement?: 'above' | 'below';
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!panel.current?.contains(event.target as Node) && !button.current?.contains(event.target as Node)) setOpen(false);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  return (
    <div className={cn('relative inline-flex', className)}>
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label="Keyboard shortcuts"
        title="Keyboard shortcuts"
        onClick={() => setOpen(value => !value)}
        className="grid size-6 place-items-center rounded-md outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Keyboard className="size-3.5" aria-hidden />
      </button>
      <div
        ref={panel}
        id={id}
        role="region"
        aria-label="Keyboard shortcuts"
        hidden={!open}
        className={cn(
          'absolute z-40 w-64 rounded-lg border bg-popover p-2 text-xs text-popover-foreground shadow-lg',
          placement === 'above' ? 'bottom-full mb-1' : 'top-full mt-1',
          align === 'right' ? 'right-0' : 'left-0',
        )}
      >
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5">
          {shortcuts.map(item => (
            <div key={item.keys} className="contents">
              <dt><kbd className="rounded border px-1 font-mono text-[0.6875rem] whitespace-nowrap">{item.keys}</kbd></dt>
              <dd className="text-muted-foreground">{item.action}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
