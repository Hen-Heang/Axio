'use client';

import { useRef, useState, type KeyboardEvent } from 'react';
import { cn } from '@ax-harness/reference/lib/utils';
import { SCREENS } from '@/lib/content';
import { Screenshot } from '@/components/screenshot';

/**
 * The product screenshots behind tabs, with the WAI-ARIA tabs keyboard model: arrow keys,
 * Home and End move between tabs, and the panel follows. Each image is a real capture of
 * Axio with synthetic data; the caption says what it shows.
 */
export function ProductPreview() {
  const [selected, setSelected] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const last = SCREENS.length - 1;
    const next = event.key === 'ArrowRight' ? (selected === last ? 0 : selected + 1)
      : event.key === 'ArrowLeft' ? (selected === 0 ? last : selected - 1)
        : event.key === 'Home' ? 0 : event.key === 'End' ? last : null;
    if (next === null) return;
    event.preventDefault();
    setSelected(next);
    tabs.current[next]?.focus();
  }

  return (
    <div className="flex flex-col gap-4">
      {/* The tab row scrolls sideways on a phone rather than widening the page. */}
      <div role="tablist" aria-label="Axio screens" onKeyDown={onKeyDown} className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 lg:mx-0 lg:px-0">
        {SCREENS.map((screen, index) => (
          <button
            key={screen.id}
            ref={element => { tabs.current[index] = element; }}
            role="tab"
            type="button"
            id={`screen-tab-${screen.id}`}
            aria-selected={selected === index}
            aria-controls={`screen-panel-${screen.id}`}
            tabIndex={selected === index ? 0 : -1}
            onClick={() => setSelected(index)}
            className={cn(
              'inline-flex h-9 shrink-0 items-center rounded-md px-3 text-sm whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
              selected === index ? 'bg-secondary font-medium text-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {screen.label}
          </button>
        ))}
      </div>
      {SCREENS.map((screen, index) => (
        <div
          key={screen.id}
          role="tabpanel"
          id={`screen-panel-${screen.id}`}
          aria-labelledby={`screen-tab-${screen.id}`}
          hidden={selected !== index}
          className="flex flex-col gap-2"
        >
          <Screenshot id={screen.id} priority={index === 0} caption={false} className="gap-0" />
          <p className="text-xs text-muted-foreground text-pretty">{screen.caption}</p>
        </div>
      ))}
    </div>
  );
}
