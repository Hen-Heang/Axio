'use client';

import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { X } from 'lucide-react';
import { SCREENS, type ScreenId } from '@/lib/content';
import { cn } from '@ax-harness/reference/lib/utils';

/**
 * A real Axio screenshot (synthetic data), in the theme the page is showing. The image
 * for the other theme is display:none, which a browser does not download while lazy.
 */
export function Screenshot({ id, priority = false, className, caption = true }: { id: ScreenId; priority?: boolean; className?: string; caption?: boolean }) {
  const screen = SCREENS.find(item => item.id === id)!;
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const props = { width: 1440, height: 900, loading: priority ? 'eager' as const : 'lazy' as const, decoding: 'async' as const };

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    else if (!open && element.open) element.close();
  }, [open]);

  function closeOnBackdrop(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === event.currentTarget) setOpen(false);
  }

  return (
    <figure className={cn('flex flex-col gap-2', className)}>
      <div className="overflow-hidden rounded-lg border bg-card shadow-sm">
        <div aria-hidden className="flex h-7 items-center gap-1.5 border-b bg-muted px-3">
          <span className="size-2.5 rounded-full bg-border" />
          <span className="size-2.5 rounded-full bg-border" />
          <span className="size-2.5 rounded-full bg-border" />
          <span className="ml-3 truncate font-mono text-[0.6875rem] text-muted-foreground">127.0.0.1:4317</span>
        </div>
        <button
          type="button"
          aria-label={`Enlarge screenshot: ${screen.label}`}
          onClick={() => setOpen(true)}
          className="block w-full cursor-zoom-in text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- a static export serves the file as it is */}
          <img src={`/screens/${id}-light.jpg`} alt={screen.alt} className="block h-auto w-full dark:hidden" {...props} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/screens/${id}-dark.jpg`} alt={screen.alt} className="hidden h-auto w-full dark:block" {...props} />
        </button>
      </div>
      {caption ? <figcaption className="text-xs text-muted-foreground text-pretty">{screen.caption}</figcaption> : null}
      <dialog
        ref={dialog}
        aria-label={`${screen.label} screenshot`}
        onCancel={event => { event.preventDefault(); setOpen(false); }}
        onClick={closeOnBackdrop}
        className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-7xl overflow-auto rounded-xl border border-border bg-background p-3 text-foreground shadow-2xl backdrop:bg-black/80"
      >
        <div className="flex items-center justify-between gap-4 pb-3">
          <h2 className="text-sm font-semibold">{screen.label}</h2>
          <button
            type="button"
            autoFocus
            onClick={() => setOpen(false)}
            className="inline-flex min-h-9 items-center gap-2 rounded-md px-3 text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-4" aria-hidden />
            Close image
          </button>
        </div>
        <div className="overflow-hidden rounded-lg border bg-card">
          {/* eslint-disable-next-line @next/next/no-img-element -- the image is loaded only after opening */}
          <img src={`/screens/${id}-light.jpg`} alt={screen.alt} className="mx-auto max-h-[calc(100dvh-10rem)] w-full object-contain dark:hidden" loading="lazy" decoding="async" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/screens/${id}-dark.jpg`} alt={screen.alt} className="mx-auto hidden max-h-[calc(100dvh-10rem)] w-full object-contain dark:block" loading="lazy" decoding="async" />
        </div>
        <p className="pt-3 text-sm text-muted-foreground">
          {screen.caption} <span className="block pt-1 text-xs">Synthetic task data.</span>
        </p>
      </dialog>
    </figure>
  );
}
