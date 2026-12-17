'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { Briefcase, User } from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';
import { MODE_CHANGED, MODE_COOKIE, modeFromCookieHeader, type Mode } from '@/lib/mode';
import { RECORDS_CHANGED } from '@/lib/workspace-tree';

/** Written on every switch so other tabs (which share the cookie) hear a 'storage' event. */
const MODE_SIGNAL = 'axio-mode-signal';

function subscribe(onChange: () => void) {
  const fromOtherTab = (event: StorageEvent) => { if (event.key === MODE_SIGNAL) onChange(); };
  window.addEventListener(MODE_CHANGED, onChange);
  window.addEventListener('storage', fromOtherTab);
  window.addEventListener('focus', onChange);
  return () => {
    window.removeEventListener(MODE_CHANGED, onChange);
    window.removeEventListener('storage', fromOtherTab);
    window.removeEventListener('focus', onChange);
  };
}

export function useMode(): Mode {
  return useSyncExternalStore(subscribe, () => modeFromCookieHeader(document.cookie), () => 'personal');
}

export function setMode(mode: Mode): void {
  document.cookie = `${MODE_COOKIE}=${mode}; path=/; max-age=31536000; samesite=strict`;
  try { window.localStorage.setItem(MODE_SIGNAL, `${mode}:${Date.now()}`); } catch { /* storage blocked: other tabs catch up on focus */ }
  window.dispatchEvent(new Event(MODE_CHANGED));
  window.dispatchEvent(new Event(RECORDS_CHANGED));
}

const OPTIONS: { mode: Mode; label: string; Icon: typeof Briefcase }[] = [
  { mode: 'work', label: 'Work', Icon: Briefcase },
  { mode: 'personal', label: 'Personal', Icon: User },
];

/** Work / Personal. Switching lands on that mode's Home; nothing running is stopped. */
export function ModeSwitch() {
  const mode = useMode();
  const router = useRouter();
  // Another tab switched mode (the cookie is shared): this page was rendered for the old
  // one, so render it again; the server then shows only the new mode's records.
  const rendered = useRef(mode);
  useEffect(() => {
    if (rendered.current === mode) return;
    rendered.current = mode;
    window.dispatchEvent(new Event(RECORDS_CHANGED));
    router.refresh();
  }, [mode, router]);
  return (
    <div role="group" aria-label="Context" className="grid grid-cols-2 gap-0.5 rounded-md bg-background/50 p-0.5 collapsed:grid-cols-1">
      {OPTIONS.map(({ mode: option, label, Icon }) => (
        <button
          key={option}
          type="button"
          aria-pressed={mode === option}
          title={option === 'work' ? 'Work: WE-ADP TRDs and company projects' : 'Personal: your own projects'}
          onClick={() => {
            if (mode === option) return;
            setMode(option);
            router.push('/');
            router.refresh();
          }}
          className={cn(
            'flex h-7 items-center justify-center gap-1.5 rounded-[5px] px-2 text-[0.8125rem] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
            mode === option ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <Icon className="size-3.5 shrink-0" aria-hidden />
          <span className="collapsed:sr-only">{label}</span>
        </button>
      ))}
    </div>
  );
}
