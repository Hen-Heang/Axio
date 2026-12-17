'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { chromeVariables, parseTerminalSettings, TERMINAL_SETTINGS_KEY } from '@/lib/terminal-settings';
import { usePreference } from '@/components/shell/preferences';
import { parseSection, type SettingsSection } from '@/lib/settings-sections';
import { SettingsView } from './settings-view';
import { trapTab } from '@/lib/client/focus-trap';

/*
 * Settings as a dialog over whatever is open, so a running terminal or a conversation
 * keeps going underneath: nothing on the page unmounts, and every terminal keeps its
 * connection. Opened with ⌘, / Ctrl+, (outside a terminal, whose keys belong to the
 * shell), from the sidebar, or from the command palette.
 *
 * A native modal <dialog>: the page behind it is inert, so focus stays inside; Escape
 * and a click outside ask before discarding unsaved terminal settings; focus returns to
 * where it was. Below 768 px it fills the screen. /settings stays a page of its own, for
 * direct links and ?section= deep links.
 */

export const OPEN_SETTINGS = 'axio:open-settings';

export function openSettings(section?: SettingsSection) {
  window.dispatchEvent(new CustomEvent(OPEN_SETTINGS, { detail: { section } }));
}

/** ⌘, on a Mac, Ctrl+, elsewhere. */
export function isSettingsKey(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>): boolean {
  return (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key === ',';
}

export function SettingsDialog() {
  const dialog = useRef<HTMLDialogElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const closeRequest = useRef<(() => void) | null>(null);
  const [open, setOpen] = useState<{ section: SettingsSection; key: number } | null>(null);

  const show = useCallback((section?: SettingsSection) => {
    if (document.activeElement instanceof HTMLElement && !dialog.current?.contains(document.activeElement)) returnTo.current = document.activeElement;
    setOpen(current => ({ section: section ?? current?.section ?? 'general', key: (current?.key ?? 0) + 1 }));
  }, []);

  const close = useCallback(() => {
    setOpen(null);
    dialog.current?.close();
    const target = returnTo.current;
    returnTo.current = null;
    // Back to what opened it; if that has gone or is hidden (a closed menu, the mobile
    // sheet), to the Settings link that is showing, else the page, never the bare body.
    window.setTimeout(() => {
      const shown = (element: Element | null | undefined): element is HTMLElement =>
        element instanceof HTMLElement && element.isConnected && element.getClientRects().length > 0;
      const link = [...document.querySelectorAll('a[href="/settings"]')].find(shown);
      const next = shown(target) ? target : link ?? document.getElementById('main');
      next?.focus();
    }, 0);
  }, []);

  useEffect(() => {
    const onOpen = (event: Event) => show(parseSection((event as CustomEvent<{ section?: string }>).detail?.section ?? null));
    const onKey = (event: KeyboardEvent) => {
      if (!isSettingsKey(event) || event.defaultPrevented) return;
      event.preventDefault();
      // The Settings page is already showing everything the dialog would.
      if (window.location.pathname === '/settings') return;
      show();
    };
    window.addEventListener(OPEN_SETTINGS, onOpen);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener(OPEN_SETTINGS, onOpen);
      window.removeEventListener('keydown', onKey);
    };
  }, [show]);

  useEffect(() => {
    const element = dialog.current;
    if (open && element && !element.open) element.showModal();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      aria-label="Settings"
      onCancel={event => { event.preventDefault(); (closeRequest.current ?? close)(); }}
      onKeyDown={trapTab}
      onClick={event => { if (event.target === event.currentTarget) (closeRequest.current ?? close)(); }}
      className="m-auto overflow-hidden border bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/50 max-md:h-dvh max-md:max-h-none max-md:w-screen max-md:max-w-none max-md:rounded-none md:h-[min(80vh,640px)] md:w-[860px] md:max-w-[calc(100vw-2rem)] md:rounded-xl"
    >
      {open ? (
        <div className="h-full">
          <SettingsView key={open.key} mode="dialog" initialSection={open.section} onClose={close} closeRequestRef={closeRequest} />
        </div>
      ) : null}
    </dialog>
  );
}

/**
 * Applies the terminal theme to the terminal's surroundings (tab strips, pane headers,
 * borders) wherever they are drawn, as CSS variables on the document.
 */
export function TerminalChrome() {
  const theme = parseTerminalSettings(usePreference(TERMINAL_SETTINGS_KEY)).theme;
  useEffect(() => {
    const root = document.documentElement;
    const variables = chromeVariables(theme);
    for (const [name, value] of Object.entries(variables)) root.style.setProperty(name, value);
    return () => { for (const name of Object.keys(variables)) root.style.removeProperty(name); };
  }, [theme]);
  return null;
}
