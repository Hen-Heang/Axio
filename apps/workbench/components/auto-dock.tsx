'use client';

import { useEffect, useRef } from 'react';
import type { BuildActivity } from '@/components/claude-terminal-build';
import { getPreference } from '@/components/shell/preferences';
import { closeDock, openDock, TERMINAL_DOCK_KEY, TERMINAL_DOCK_REASON_KEY, TERMINAL_PIN_KEY } from '@/components/workspace-views';
import { needsTerminal, turnSettled } from '@/lib/build-activity';

/*
 * The terminal panel under a Personal Build conversation: there when Claude Code needs
 * the person, out of the way when it does not (AGENTS.md, *Build activity*).
 *
 * - Opens it (reason `auto`) when the turn starts needing the terminal: a permission or
 *   input question, or no signal at all (the folder-trust question, a login, hooks off).
 * - Folds it away, after a short delay, only when Axio opened it, it is not pinned, the
 *   turn is known to be over, the process did not fail, and the person has not typed in
 *   or selected text in the terminal in the last moments.
 * - Never closes a terminal: folding hides the panel; the process, its buffer and Claude
 *   Code's session keep running, and the panel's toggle brings it back.
 */

/** How long a settled turn waits before the panel folds: no flicker between events. */
export const COLLAPSE_DELAY_MS = 1500;
/** Typing or selecting in the terminal this recently keeps it open. */
const QUIET_MS = 2500;

const TERMINAL_PANEL = '#workspace-view-terminal';

export function useAutoDock(activity: BuildActivity | null): void {
  const needed = activity ? needsTerminal(activity.turn, activity.process) : false;
  const failedExit = activity?.process === 'exited' && activity.exitCode !== null && activity.exitCode !== 0;
  const settled = activity ? (turnSettled(activity.turn) || activity.process !== 'running') && !needed && !failedExit && activity.turn !== 'failed' : false;
  const lastInput = useRef(0);
  const wasNeeded = useRef(false);

  // The person typing or selecting in the terminal panel.
  useEffect(() => {
    function onInput(event: Event) {
      if (event.target instanceof Node && document.querySelector(TERMINAL_PANEL)?.contains(event.target)) lastInput.current = Date.now();
    }
    window.addEventListener('keydown', onInput, true);
    window.addEventListener('pointerdown', onInput, true);
    return () => { window.removeEventListener('keydown', onInput, true); window.removeEventListener('pointerdown', onInput, true); };
  }, []);

  // Open when the terminal becomes needed (an edge, so a person who folds it away while it
  // is still asking is not overruled on every poll).
  useEffect(() => {
    if (needed && !wasNeeded.current) openDock('auto');
    wasNeeded.current = needed;
  }, [needed]);

  // Fold away once it is safe.
  const key = activity ? `${activity.terminalId}:${activity.turn}:${activity.lastSeq}:${activity.process}` : '';
  useEffect(() => {
    if (!settled) return;
    let timer = 0;
    const attempt = () => {
      if (getPreference(TERMINAL_DOCK_KEY) !== 'open') return;
      if (getPreference(TERMINAL_DOCK_REASON_KEY) !== 'auto') return;
      if (getPreference(TERMINAL_PIN_KEY) === 'pinned') return;
      const selection = window.getSelection();
      const panel = document.querySelector(TERMINAL_PANEL);
      const selecting = Boolean(selection && !selection.isCollapsed && panel && selection.anchorNode && panel.contains(selection.anchorNode));
      const quiet = Date.now() - lastInput.current;
      if (selecting || quiet < QUIET_MS) { timer = window.setTimeout(attempt, Math.max(500, QUIET_MS - quiet)); return; }
      closeDock();
    };
    timer = window.setTimeout(attempt, COLLAPSE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [settled, key]);
}
