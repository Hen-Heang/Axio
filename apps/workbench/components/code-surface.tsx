'use client';

import { useState, type ReactNode } from 'react';
import { t } from '@/lib/i18n';

type Part = 'changes' | 'files';

/**
 * The Code view's main surface: the task's changes, or the project's files. Files is
 * mounted the first time it is chosen, so its list is read only when wanted, and then
 * stays mounted (hidden) so a selected file survives switching back and forth.
 */
export function CodeSurface({ changes, files }: { changes: ReactNode; files: ReactNode }) {
  const [part, setPart] = useState<Part>('changes');
  const [filesSeen, setFilesSeen] = useState(false);
  const choose = (next: Part) => {
    setPart(next);
    if (next === 'files') setFilesSeen(true);
  };
  return (
    <div className="grid min-w-0 gap-4">
      <div role="group" aria-label={t('codeSurface.label')} className="inline-flex w-fit rounded-md border p-0.5">
        {(['changes', 'files'] as const).map(value => (
          <button
            key={value}
            type="button"
            aria-pressed={part === value}
            onClick={() => choose(value)}
            className="min-h-8 rounded px-3 text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-muted aria-pressed:font-medium"
          >
            {t(`codeSurface.${value}`)}
          </button>
        ))}
      </div>
      <div hidden={part !== 'changes'} className="min-w-0">{changes}</div>
      {filesSeen ? <div hidden={part !== 'files'} className="min-w-0">{files}</div> : null}
    </div>
  );
}
