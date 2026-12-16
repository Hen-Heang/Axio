'use client';

import { useEffect } from 'react';
import { setPreference, THEME_KEY, usePreference, type ThemePreference } from './preferences';

function apply(preference: ThemePreference) {
  const dark = preference === 'dark' || (preference === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
}

/** Chooses the theme and applies it at once; Settings → Appearance and the command palette share it. */
export function setTheme(preference: ThemePreference) {
  setPreference(THEME_KEY, preference);
  apply(preference);
}

/**
 * Keeps the page's theme in step with the stored choice. The pre-paint script sets the
 * class before first paint, but hydrating <html> can drop it, so the stored choice is
 * applied again once the page is interactive; following the system means following its
 * changes too. Mounted once by the app shell; it renders nothing.
 */
export function ThemeSync() {
  const stored = usePreference(THEME_KEY);
  const preference: ThemePreference = stored === 'light' || stored === 'dark' ? stored : 'system';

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
    if (actual !== 'system') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const follow = () => apply('system');
    media.addEventListener('change', follow);
    return () => media.removeEventListener('change', follow);
  }, [preference]);

  return null;
}
