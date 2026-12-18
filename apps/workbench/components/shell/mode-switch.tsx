'use client';

import { useRouter } from 'next/navigation';
import { createContext, useContext, useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { Briefcase, User } from 'lucide-react';
import { cn } from '@ax-harness/reference/lib/utils';
import { MODE_CHANGED, MODE_COOKIE, modeFromCookieHeader, type Mode } from '@/lib/mode';
import { RECORDS_CHANGED } from '@/lib/workspace-tree';

/** Written on every switch so other tabs (which share the cookie) hear a 'storage' event. */
const MODE_SIGNAL = 'axio-mode-signal';
/** This tab's own last switch, so a change made in another tab can be told apart. */
const OWN_SWITCH = 'axio-mode-own';
/** Set when this tab followed a switch made in another tab: the mode it was in before. */
export const FOLLOWED_FROM = 'axio-mode-followed-from';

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

/**
 * The mode the server rendered this page in. Hydration starts from it, so a page loaded in
 * Work mode does not first read as Personal and then render itself a second time.
 */
const RenderedMode = createContext<Mode>('personal');
export function ModeProvider({ mode, children }: { mode: Mode; children: ReactNode }) {
  return <RenderedMode.Provider value={mode}>{children}</RenderedMode.Provider>;
}

export function useMode(): Mode {
  const rendered = useContext(RenderedMode);
  return useSyncExternalStore(subscribe, () => modeFromCookieHeader(document.cookie), () => rendered);
}

export function setMode(mode: Mode): void {
  document.cookie = `${MODE_COOKIE}=${mode}; path=/; max-age=31536000; samesite=strict`;
  try { window.sessionStorage.setItem(OWN_SWITCH, mode); window.sessionStorage.removeItem(FOLLOWED_FROM); } catch { /* storage blocked */ }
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
    // Switched in another tab: remember what this tab was in, so the page can say so.
    try { if (window.sessionStorage.getItem(OWN_SWITCH) !== mode) window.sessionStorage.setItem(FOLLOWED_FROM, rendered.current); } catch { /* storage blocked */ }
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
