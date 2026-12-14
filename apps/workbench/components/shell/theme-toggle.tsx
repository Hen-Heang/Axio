'use client';

import { useEffect } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';
import { setPreference, THEME_KEY, usePreference, type ThemePreference } from './preferences';

const OPTIONS: { value: ThemePreference; label: string; Icon: typeof Sun }[] = [
  { value: 'system', label: 'System', Icon: Monitor },
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
];

function apply(preference: ThemePreference) {
  const dark = preference === 'dark' || (preference === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
}

/** Chooses the theme and applies it at once; the toggle and the command palette share it. */
export function setTheme(preference: ThemePreference) {
  setPreference(THEME_KEY, preference);
  apply(preference);
}

/**
 * System, light or dark. Expanded, it is a three-button group; in the collapsed rail it
 * is one button that cycles, labelled with the current choice.
 */
export function ThemeToggle() {
  const stored = usePreference(THEME_KEY);
  const preference: ThemePreference = stored === 'light' || stored === 'dark' ? stored : 'system';

  // The pre-paint script sets the class before first paint, but hydrating <html> can
  // drop it, so the stored choice is applied again once the page is interactive.
  // Following the system means following its changes too.
  useEffect(() => {
    // Read storage itself: during hydration `preference` is still the server's "system".
    let actual = preference;
    try {
      const saved = window.localStorage.getItem(THEME_KEY);
      if (saved === 'light' || saved === 'dark') actual = saved;
    } catch {
      // Storage blocked: the in-memory preference is all there is.
    }
    apply(actual);
    if (preference !== 'system') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const follow = () => apply('system');
    media.addEventListener('change', follow);
    return () => media.removeEventListener('change', follow);
  }, [preference]);

  function choose(value: ThemePreference) {
    setTheme(value);
  }

  const index = OPTIONS.findIndex(option => option.value === preference);
  const current = OPTIONS[index]!;
  const next = OPTIONS[(index + 1) % OPTIONS.length]!;

  return (
    <>
      <div role="group" aria-label="Theme" className="flex rounded-md border border-sidebar-border p-0.5 collapsed:hidden">
        {OPTIONS.map(({ value, label, Icon }) => (
          <button
            key={value}
            type="button"
            aria-pressed={preference === value}
            onClick={() => choose(value)}
            className={cn(
              'flex h-7 flex-1 items-center justify-center gap-1.5 rounded-sm text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
              preference === value ? 'bg-sidebar-accent text-sidebar-accent-foreground' : 'text-sidebar-foreground hover:text-sidebar-accent-foreground',
            )}
          >
            <Icon className="size-3.5" aria-hidden />
            {label}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={() => choose(next.value)}
        aria-label={`Theme: ${current.label}. Switch to ${next.label}`}
        title={`Theme: ${current.label}`}
        className="hidden size-8 items-center justify-center rounded-md text-sidebar-foreground outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring collapsed:flex"
      >
        <current.Icon className="size-4" aria-hidden />
      </button>
    </>
  );
}
