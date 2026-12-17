'use client';

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';

/** The panel a popover opens: below its button, above the page. */
export const POPOVER = 'absolute z-50 mt-1 rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg';

/** One row in a popover: an action or a choice. */
export const POPOVER_ITEM = 'flex min-h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50';

/**
 * A button and the panel it opens: closed by a click outside, by Escape (focus returns to
 * the button), or by choosing something. A disclosure, not an ARIA menu, because the
 * panels hold text and copy buttons as well as actions.
 */
export function usePopover<T extends HTMLElement = HTMLDivElement>() {
  const [open, setOpen] = useState(false);
  const box = useRef<T>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', outside);
    return () => window.removeEventListener('pointerdown', outside);
  }, [open]);
  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key !== 'Escape' || !open) return;
    event.stopPropagation();
    setOpen(false);
    trigger.current?.focus();
  };
  return { open, setOpen, box, trigger, onKeyDown };
}
