'use client';

import { useEffect, useState } from 'react';
import { cn } from '../../lib/utils';

/**
 * "On this page": the guide's sections, with the one being read marked. The marker follows
 * the last section whose heading has scrolled past the top fifth of the viewport. Without
 * JavaScript the links still work; only the marker is missing.
 */
export function DocsOutline({ sections }: { sections: readonly (readonly [string, string])[] }) {
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    const ids = sections.map(([id]) => id);
    function update() {
      const line = window.innerHeight * 0.2;
      let current: string | null = ids[0] ?? null;
      for (const id of ids) {
        const element = document.getElementById(id);
        if (element && element.getBoundingClientRect().top <= line) current = id;
      }
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      setActive(atBottom ? ids[ids.length - 1] ?? current : current);
    }
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [sections]);

  return (
    <nav aria-label="On this page" className="sticky top-20 max-h-[calc(100dvh-6rem)] overflow-y-auto">
      <p className="pb-2 pl-3 text-xs font-semibold tracking-wide text-foreground uppercase">On this page</p>
      <ul className="border-l">
        {sections.map(([id, label]) => (
          <li key={id}>
            <a
              href={`#${id}`}
              aria-current={active === id ? 'location' : undefined}
              className={cn(
                '-ml-px block border-l-2 border-transparent py-1.5 pr-2 pl-3 text-[0.8125rem] leading-5 text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
                'aria-[current=location]:border-primary aria-[current=location]:font-medium aria-[current=location]:text-foreground',
              )}
            >
              {label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
