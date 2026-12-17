'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';
import { trapTab } from '@/lib/client/focus-trap';

/**
 * Axio's modal dialog: a native <dialog> opened with showModal(), so the page behind is
 * inert. Tab stays inside, Escape closes, and focus returns to what opened it. Below
 * 640 px it fills the width; its body scrolls rather than clipping.
 */
export function Dialog({ open, onClose, title, description, children, footer, className, testId }: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
  testId?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const id = useId();

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      element.showModal();
    }
    if (!open && element.open) element.close();
  }, [open]);

  function closed() {
    onClose();
    const target = returnTo.current;
    returnTo.current = null;
    // The opener may have gone (a closed menu): then the page itself takes focus.
    window.setTimeout(() => ((target?.isConnected && target.getClientRects().length > 0 ? target : document.getElementById('main')))?.focus(), 0);
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      aria-describedby={description ? `${id}-description` : undefined}
      onClose={closed}
      onKeyDown={trapTab}
      onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}
      data-testid={testId}
      className={cn('m-auto w-[min(40rem,calc(100vw-2rem))] rounded-xl border bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/50', className)}
    >
      {open ? (
        <div className="grid max-h-[85dvh] grid-rows-[auto_minmax(0,1fr)_auto]">
          <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-3">
            <div className="grid gap-0.5">
              <h2 id={`${id}-title`} className="text-section-title">{title}</h2>
              {description ? <p id={`${id}-description`} className="text-body-sm text-muted-foreground">{description}</p> : null}
            </div>
            <button type="button" aria-label="Close" title="Close" onClick={() => dialog.current?.close()} className="-mr-1 grid size-control-compact shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
              <X className="size-4" aria-hidden />
            </button>
          </div>
          <div className="overflow-y-auto px-5 pb-4">{children}</div>
          {footer ? <div className="flex flex-wrap items-center justify-end gap-2 border-t px-5 py-3">{footer}</div> : null}
        </div>
      ) : null}
    </dialog>
  );
}
