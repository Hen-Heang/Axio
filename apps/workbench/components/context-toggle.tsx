'use client';

import { PanelRightClose, PanelRightOpen } from 'lucide-react';
import { setDrawerOpen, useDrawer } from '@/lib/client/task-drawer';

/**
 * Opens and closes the task details drawer: a column from 1280 px, an overlay below.
 */
export function ContextToggle({ controls }: { controls: string }) {
  const { open } = useDrawer();
  const label = open ? 'Hide task details' : 'Show task details';
  return (
    <button
      type="button"
      onClick={() => setDrawerOpen(!open)}
      aria-expanded={open}
      aria-controls={controls}
      aria-label={label}
      title={label}
      className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      {open ? <PanelRightClose className="size-4" aria-hidden /> : <PanelRightOpen className="size-4" aria-hidden />}
    </button>
  );
}
