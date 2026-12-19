/*
 * What Claude Code is doing in a Build terminal, from its own lifecycle hooks — never from
 * the terminal's text, its silence, a spinner or the process being alive. Five domains are
 * kept apart (AGENTS.md, *Build activity*):
 *
 * - the AI turn (this file), from hook events;
 * - the terminal process (running, exited), from the terminal manager;
 * - the app preview, the checks and the task, each from their own records.
 *
 * A running process says nothing about the turn: an idle Claude at its prompt is a live
 * process. A Stop event ends a response; it does not say the change works.
 *
 * Pure, so the server, the client and the tests share one reducer.
 */

export const HOOK_EVENTS = [
  'SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure',
  'PermissionRequest', 'PermissionDenied', 'Notification', 'Stop', 'StopFailure', 'Interrupt', 'SessionEnd',
] as const;
export type HookEvent = (typeof HOOK_EVENTS)[number];

/** One observed hook, as the relay records it: no prompt text, no tool input, no output. */
export interface ActivityEvent {
  /** Order of arrival in the relay file (1, 2, …); the primary order. */
  seq: number;
  /** Milliseconds since the epoch, stamped by the relay. */
  at: number;
  event: HookEvent;
  /** Claude's own session and prompt ids, when the event carried them. */
  sessionId: string | null;
  promptId: string | null;
  /** PreToolUse/PostToolUse/PermissionRequest: the tool's name only. */
  tool: string | null;
  /** Notification: its kind (permission_prompt, idle_prompt, …), when given. */
  kind: string | null;
}

export type TurnState =
  | 'no-signal'        // no hook has arrived: lifecycle unknown (trust not accepted yet, hooks disabled, old Claude Code)
  | 'idle'             // a session started and no prompt is being worked on
  | 'working'
  | 'waiting-approval' // Claude asks for a permission decision, in the terminal
  | 'waiting-input'    // Claude waits for the person (idle prompt, a question)
  | 'ready'            // the response ended (Stop)
  | 'failed'           // the turn ended on an API error (StopFailure)
  | 'interrupted'      // the turn was interrupted (Interrupt)
  | 'ended';           // the Claude session ended (SessionEnd)

export type ProcessState = 'starting' | 'running' | 'exited' | 'stopped' | 'closed' | 'unknown';

export interface TurnView {
  turn: TurnState;
  /** When the current turn state began (ms), for "Working · 14s". */
  since: number | null;
  /** The tool in use, while working or asking. */
  tool: string | null;
  /** The number of prompts submitted in this terminal. */
  prompts: number;
  /** The newest event seen, for de-duplication by the client. */
  lastSeq: number;
}

const NO_SIGNAL: TurnView = { turn: 'no-signal', since: null, tool: null, prompts: 0, lastSeq: 0 };

/**
 * The turn as the events say. Events are applied in arrival order, once each (a repeated
 * seq is ignored), and an event that belongs to an earlier prompt than the current one
 * (by prompt id, or by time when there is none) cannot end the current turn: a late Stop
 * from turn 1 never completes turn 2.
 */
export function reduceTurn(events: readonly ActivityEvent[]): TurnView {
  let view = NO_SIGNAL;
  let promptId: string | null = null;
  let promptAt = 0;
  const seen = new Set<number>();
  for (const item of [...events].sort((a, b) => a.seq - b.seq)) {
    if (seen.has(item.seq)) continue;
    seen.add(item.seq);
    // An event of an earlier prompt: never let it move the current turn.
    const stale = (promptId !== null && item.promptId !== null && item.promptId !== promptId)
      || (item.promptId === null && item.at < promptAt);
    const at = (turn: TurnState, tool: string | null = null): TurnView => ({ ...view, turn, since: view.turn === turn && view.tool === tool ? view.since : item.at, tool, lastSeq: item.seq });
    switch (item.event) {
      case 'SessionStart':
        if (view.turn === 'no-signal' || view.turn === 'ended') view = at('idle');
        else view = { ...view, lastSeq: item.seq };
        break;
      case 'UserPromptSubmit':
        promptId = item.promptId;
        promptAt = item.at;
        view = { ...at('working'), since: item.at, prompts: view.prompts + 1 };
        break;
      case 'PreToolUse':
        if (stale) break;
        view = at('working', item.tool);
        break;
      case 'PostToolUse':
      case 'PostToolUseFailure':
      case 'PermissionDenied':
        if (stale) break;
        view = at('working');
        break;
      case 'PermissionRequest':
        if (stale) break;
        view = at('waiting-approval', item.tool);
        break;
      case 'Notification':
        if (stale) break;
        if (item.kind === 'permission_prompt') view = at('waiting-approval', view.tool);
        else if (item.kind === 'idle_prompt' || item.kind === 'elicitation_dialog' || item.kind === 'agent_needs_input') {
          // Idle after a finished response stays "ready"; otherwise Claude waits for the person.
          if (view.turn !== 'ready' && view.turn !== 'idle') view = at('waiting-input');
        }
        break;
      case 'Stop':
        if (stale) break;
        view = at('ready');
        break;
      case 'StopFailure':
        if (stale) break;
        view = at('failed');
        break;
      case 'Interrupt':
        if (stale) break;
        view = at('interrupted');
        break;
      case 'SessionEnd':
        view = at('ended');
        break;
    }
  }
  return view;
}

/** What the person sees: the turn when there is a signal, the process otherwise. Never "working" from a live process. */
export function activityLabel(turn: TurnState, process: ProcessState): { label: string; tone: 'neutral' | 'active' | 'attention' | 'done' | 'error' | 'muted'; animate: boolean } {
  if (process === 'exited' || process === 'stopped' || process === 'closed') {
    return { label: process === 'stopped' ? 'Stopped' : process === 'closed' ? 'Terminal closed' : turn === 'ready' ? 'Response ready · Claude Code exited' : 'Claude Code exited', tone: 'muted', animate: false };
  }
  switch (turn) {
    case 'working': return { label: 'Working', tone: 'active', animate: true };
    case 'waiting-approval': return { label: 'Waiting for your approval', tone: 'attention', animate: false };
    case 'waiting-input': return { label: 'Waiting for your input', tone: 'attention', animate: false };
    case 'ready': return { label: 'Response ready', tone: 'done', animate: false };
    case 'failed': return { label: 'Response failed', tone: 'error', animate: false };
    case 'interrupted': return { label: 'Interrupted', tone: 'muted', animate: false };
    case 'ended': return { label: 'Session ended', tone: 'muted', animate: false };
    case 'idle': return { label: 'Ready for a request', tone: 'neutral', animate: false };
    case 'no-signal': return { label: process === 'starting' ? 'Starting' : 'Claude terminal open · activity unknown', tone: 'neutral', animate: false };
  }
}

/**
 * Whether the terminal needs the person now: Claude asks for approval or input, or there is
 * no signal at all (the trust question, a login, hooks unavailable — it may be waiting).
 * The layout opens the terminal for these and may fold it away only when this is false and
 * the turn is known to have ended.
 */
export function needsTerminal(turn: TurnState, process: ProcessState): boolean {
  if (process !== 'running' && process !== 'starting') return false;
  return turn === 'waiting-approval' || turn === 'waiting-input' || turn === 'no-signal';
}

/** The turn is known to be over: safe to fold an automatically opened terminal. */
export function turnSettled(turn: TurnState): boolean {
  return turn === 'ready' || turn === 'idle' || turn === 'failed' || turn === 'interrupted' || turn === 'ended';
}

const SAFE_ID = /^[A-Za-z0-9_.:-]{1,100}$/;
const SAFE_NAME = /^[A-Za-z0-9_.:-]{1,60}$/;

/** One relay line, checked: anything malformed is dropped, never guessed. */
export function parseActivityLine(line: string, seq: number): ActivityEvent | null {
  let value: unknown;
  try { value = JSON.parse(line); } catch { return null; }
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Record<string, unknown>;
  const event = record['event'];
  const at = record['at'];
  if (typeof event !== 'string' || !(HOOK_EVENTS as readonly string[]).includes(event)) return null;
  if (typeof at !== 'number' || !Number.isFinite(at)) return null;
  const pick = (key: string, pattern: RegExp) => { const item = record[key]; return typeof item === 'string' && pattern.test(item) ? item : null; };
  return { seq, at, event: event as HookEvent, sessionId: pick('sessionId', SAFE_ID), promptId: pick('promptId', SAFE_ID), tool: pick('tool', SAFE_NAME), kind: pick('kind', SAFE_NAME) };
}
