'use client';

import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { Button } from '@ax-harness/reference/components/ui/button';
import {
  clearPreference, CONTEXT_KEY, INSPECTOR_TAB_KEY, INSPECTOR_WIDTH_KEY, SIDEBAR_KEY, TREE_KEY,
} from '@/components/shell/preferences';
import { WORKSPACE_VIEWS } from '@/lib/workspace-view';

/**
 * Puts the layout back to its defaults: the sidebar expanded, the task panel shown at
 * its first width and on its first tab in every view, and the project tree closed.
 * These are per-browser conveniences, so this changes no record. It leaves the theme
 * (chosen in the sidebar) and every unsent draft alone.
 */
const LAYOUT_KEYS = [
  SIDEBAR_KEY, CONTEXT_KEY, INSPECTOR_WIDTH_KEY, TREE_KEY,
  ...WORKSPACE_VIEWS.map(view => (view === 'agent' ? INSPECTOR_TAB_KEY : `${INSPECTOR_TAB_KEY}:${view}`)),
];

export function LayoutSettings() {
  const [done, setDone] = useState(false);

  function reset() {
    for (const key of LAYOUT_KEYS) clearPreference(key);
    const root = document.documentElement;
    delete root.dataset['sidebar'];
    delete root.dataset['context'];
    root.style.removeProperty('--inspector-width');
    setDone(true);
  }

  return (
    <section aria-labelledby="layout-heading" className="grid grid-cols-1 gap-3 border-t pt-6">
      <div>
        <h2 id="layout-heading" className="text-sm font-semibold">Layout</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          The sidebar, the task panel&rsquo;s width and visibility, its tab in each view, and the open rows of the project tree are remembered in this browser. The theme is in the sidebar.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" onClick={reset}>
          <RotateCcw className="size-4" aria-hidden />
          Reset layout
        </Button>
        <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
          {done ? 'Layout reset. Drafts, theme and records were not changed.' : ''}
        </p>
      </div>
    </section>
  );
}
