'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type UIEvent } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowDown, Columns2, Ellipsis, FileJson, ListCollapse, ListTree, Lock, Plus, Sparkles, X } from 'lucide-react';
import type { SessionEvent, SessionRecord, TaskRecord } from '@ax-harness/core';
import { Conversation } from '@/components/session-conversation';
import { ConversationSearch } from '@/components/conversation-search';
import { DecisionCards } from '@/components/decision-cards';
import type { DecisionCard } from '@/lib/decision-cards';
import { SessionResult } from '@/components/session-result';
import { SessionStart } from '@/components/session-start';
import { SessionStatusIndicator } from '@/components/session-status-indicator';
import { Button } from '@ax-harness/reference/components/ui/button';
import { cn } from '@ax-harness/reference/lib/utils';
import { FormError, Select, TextArea } from '@/components/fields';
import { POPOVER, POPOVER_ITEM, usePopover } from '@/components/popover';
import { setPreference, usePreference } from '@/components/shell/preferences';
import { get, send } from '@/lib/client/api';
import { useDraft } from '@/lib/client/drafts';
import type { ProviderStatus, SessionDetail, TemplateSummary } from '@/lib/client/types';
import { status as statusOf, type Status } from '@/lib/session-status';
import { withView } from '@/lib/workspace-view';
import { formatWhen } from '@/lib/format';

/**
 * The AI session workspace for one task, laid out like a chat tool: a compact bar to
 * pick, start or split sessions; the conversation in its own scroll container; and the
 * composer fixed at its foot. Everything shown comes from the session record or the
 * client's recorded output; while a turn runs, its events arrive over server-sent events.
 *
 * Scrolling: a session opens at its latest turn, or where you left it in this page view.
 * New output keeps the view at the bottom only while you are at the bottom; reading
 * further up is never interrupted, and Jump to latest brings you back.
 */

const SESSION_STATUS: Record<SessionRecord['status'], string> = {
  running: 'Running',
  idle: 'Ready for a follow-up',
  failed: 'Last turn failed',
  cancelled: 'Stopped',
};

/** The session's own state, in the shared status vocabulary; never a claim about the task. */
const SESSION_MARK: Record<SessionRecord['status'], Status> = {
  running: statusOf('running', 'Responding'),
  idle: statusOf('finished', 'Ready for a follow-up'),
  failed: statusOf('failed', 'Last turn failed'),
  cancelled: statusOf('stopped', 'Stopped'),
};

export const CONVERSATION_MODE_KEY = 'ax-workbench-conversation-mode';

/** Where each session was scrolled to, for this page view. */
const scrollMemory = new Map<string, number>();

function assistantName(session: SessionRecord): string {
  return session.approval ? 'Implementation' : session.provider === 'manual' ? 'Manual' : 'Claude Code';
}

function sessionLabel(session: SessionRecord): string {
  return `${assistantName(session)} · ${session.template?.id ?? 'no template'} · ${formatWhen(session.createdAt)} · ${SESSION_STATUS[session.status]}`;
}

/** ⌘/Ctrl+Enter sends from a composer field, as in most chat and code tools. */
function submitOnModEnter(event: KeyboardEvent<HTMLTextAreaElement>, submit: () => void) {
  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) {
    event.preventDefault();
    submit();
  }
}

function resultRequest(schema: unknown): string {
  return [
    'Summarise this session as JSON only, with exactly these fields:',
    JSON.stringify(schema, null, 2),
    'Report only what actually happened. Do not claim a check ran unless you ran it.',
  ].join('\n\n');
}

const BAR_BUTTON = 'grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50';
const CHIP = 'inline-flex h-6 shrink-0 items-center gap-1 rounded-md border px-1.5 text-xs text-muted-foreground';

export function SessionWorkspace({
  task,
  sessions,
  templates,
  providers,
  initial,
  resultSchema,
  decisions = [],
  pane = 'main',
  beside = null,
  projectName,
  otherProject = false,
}: {
  task: TaskRecord;
  sessions: SessionRecord[];
  templates: TemplateSummary[];
  providers: ProviderStatus;
  initial: SessionDetail | null;
  resultSchema: unknown;
  /** The decisions the task waits on, shown in the conversation before the composer. */
  decisions?: DecisionCard[];
  /**
   * Split view. The main pane is the task page's own session and can open another
   * session beside it; the beside pane shows one existing session, with its own stream,
   * draft and controls, and can be closed.
   */
  pane?: 'main' | 'beside';
  beside?: null | {
    /** The session open beside the main one, if any. */
    current: string | null;
    /** Sessions that can be opened beside, newest first. */
    options: { id: string; label: string }[];
    /** The main pane's task page, so either pane can keep or drop the other in the URL. */
    mainPath: string;
    mainSession: string | null;
  };
  /** The project this pane's task belongs to, so its target is always named. */
  projectName?: string;
  /** The beside pane belongs to a different project from the main one. */
  otherProject?: boolean;
}) {
  const router = useRouter();
  const uid = useId();
  const besideMode = pane === 'beside';
  const mainHref = (main: string | null, other: string | null) => {
    const query = new URLSearchParams();
    if (main) query.set('session', main);
    if (other) query.set('beside', other);
    // The workspace view (Code, Agent, Review) is kept; only the sessions change.
    return `${beside?.mainPath ?? `/tasks/${task.id}`}${withView(window.location.search, query)}`;
  };
  const target = projectName ? `${task.title} · ${projectName}` : task.title;
  const [detail, setDetail] = useState<SessionDetail | null>(initial);
  const [starting, setStarting] = useState(initial === null);
  const [liveEvents, setLiveEvents] = useState<SessionEvent[]>([]);
  const [streaming, setStreaming] = useState('');
  // Unsent text is kept per session, so switching sessions, views or tasks never loses it.
  const draftKey = detail?.session.id ?? 'none';
  const [message, setMessage] = useDraft(`${draftKey}:message`);
  const [reply, setReply] = useDraft(`${draftKey}:reply`);
  const [pastedResult, setPastedResult] = useDraft(`${draftKey}:result`);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [asking, setAsking] = useState<'summary' | 'paste' | null>(null);
  const detailed = usePreference(CONVERSATION_MODE_KEY) === 'detailed';
  const source = useRef<EventSource | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const [away, setAway] = useState(false);

  const session = detail?.session ?? null;
  const running = session?.status === 'running';
  const clientRunning = running && session?.provider === 'claude-code';

  const load = useCallback(async (id: string) => {
    const result = await get<SessionDetail>(`/api/sessions/${id}`);
    if (result.ok) setDetail(result.data);
    else setError(result.error);
    return result.ok ? result.data : null;
  }, []);

  // Follow a running client turn over server-sent events.
  useEffect(() => {
    if (!session || !clientRunning) return;
    const events = new EventSource(`/api/sessions/${session.id}/events`);
    source.current = events;
    // The server replays the running turn from its start after the stream opens.
    events.onopen = () => {
      setLiveEvents([]);
      setStreaming('');
    };
    events.addEventListener('session-event', (raw: MessageEvent<string>) => {
      const event = JSON.parse(raw.data) as SessionEvent;
      if (event.kind === 'text-delta') {
        setStreaming(text => text + event.text);
        return;
      }
      if (event.kind === 'assistant-text') setStreaming('');
      setLiveEvents(list => [...list, event]);
    });
    const finish = () => {
      events.close();
      void load(session.id).then(() => router.refresh());
    };
    events.addEventListener('turn-ended', finish);
    events.addEventListener('idle', finish);
    events.onerror = () => {
      // The stream closes after turn-ended; a real error leaves the record to tell.
      if (events.readyState === EventSource.CLOSED) finish();
    };
    return () => {
      events.close();
      source.current = null;
    };
  }, [session?.id, clientRunning, load, router]); // eslint-disable-line react-hooks/exhaustive-deps

  // Opening a session: where it was left in this page view, else its latest turn.
  const shownId = starting ? null : session?.id ?? null;
  useLayoutEffect(() => {
    const box = scroller.current;
    if (!box || !shownId) return;
    const remembered = scrollMemory.get(shownId);
    box.scrollTop = remembered ?? box.scrollHeight;
    atBottom.current = remembered === undefined || box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  }, [shownId]);

  // New output follows the latest turn only while the reader is already at the bottom.
  const contentSize = `${session?.turns.length ?? 0}:${session?.status}:${liveEvents.length}:${streaming.length}:${detail?.history.length ?? 0}`;
  useLayoutEffect(() => {
    const box = scroller.current;
    if (!box || !atBottom.current) return;
    box.scrollTop = box.scrollHeight;
  }, [contentSize]);

  function onScroll(event: UIEvent<HTMLDivElement>) {
    const box = event.currentTarget;
    const distance = box.scrollHeight - box.scrollTop - box.clientHeight;
    atBottom.current = distance < 80;
    if (shownId) scrollMemory.set(shownId, box.scrollTop);
    const isAway = distance > 240;
    if (isAway !== away) setAway(isAway);
  }

  function jumpToLatest() {
    const box = scroller.current;
    if (!box) return;
    box.scrollTo({ top: box.scrollHeight, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  async function act(path: string, body: unknown, after?: () => void) {
    if (!session) return;
    setBusy(true);
    setError(null);
    const result = await send<{ session: SessionRecord }>('POST', `/api/sessions/${session.id}/${path}`, body);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    after?.();
    atBottom.current = true;
    await load(session.id);
    router.refresh();
  }

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
    } catch {
      setCopied('Copy failed; select the text and copy it yourself.');
    }
  }

  function choose(id: string) {
    if (id === '') {
      setStarting(true);
      return;
    }
    setStarting(false);
    setError(null);
    setAsking(null);
    void load(id);
    router.replace(mainHref(id, beside?.current === id ? null : beside?.current ?? null), { scroll: false });
  }

  function openBeside(id: string) {
    if (!beside) return;
    router.replace(mainHref(beside.mainSession ?? session?.id ?? null, id || null), { scroll: false });
  }

  const lastTurn = session?.turns.at(-1);
  const canSummarize = session?.provider === 'claude-code' && !running && session.status !== 'cancelled' && session.providerSessionId !== null;
  const canPasteResult = session?.provider === 'manual' && !running && session.status !== 'cancelled';
  const conversationLabel = besideMode ? 'Conversation beside' : 'Conversation';

  return (
    <section aria-labelledby={`${uid}-sessions`} className="flex min-h-0 min-w-0 flex-1 flex-col">
      {/* The session bar: which session, its state, and what can be done with sessions. */}
      <div className="flex h-11 min-w-0 shrink-0 items-center gap-1.5 border-b px-3">
        {besideMode ? (
          <>
            <h2 id={`${uid}-sessions`} className="min-w-0 truncate text-sm font-medium" title={target}>Beside: {task.title}</h2>
            {otherProject ? <><span className="shrink-0 rounded-full border border-warning/50 px-2 py-0.5 text-xs text-warning">Different project</span>{projectName ? <span className="min-w-0 truncate text-xs text-muted-foreground">{projectName}</span> : null}</> : null}
          </>
        ) : (
          <h2 id={`${uid}-sessions`} className="sr-only">AI sessions</h2>
        )}
        {!besideMode && sessions.length > 0 ? (
          <div className="flex min-w-0 items-center gap-1">
            {session && !starting ? <SessionStatusIndicator status={SESSION_MARK[session.status]} decorative /> : null}
            <Select
              id={`${uid}-picker`}
              aria-label="Open session"
              value={starting ? '' : session?.id ?? ''}
              onChange={event => choose(event.target.value)}
              className="h-8 max-w-full min-w-0 border-transparent bg-transparent py-0 font-medium shadow-none hover:bg-muted sm:w-80"
            >
              {/* Starting a session is the New session button's job; this only names the empty choice while one is being set up. */}
              {starting || !session ? <option value="" disabled>New session (not started yet)</option> : null}
              {sessions.map(item => <option key={item.id} value={item.id}>{sessionLabel(item)}</option>)}
            </Select>
          </div>
        ) : !besideMode ? (
          <span className="min-w-0 truncate text-sm font-medium">New session</span>
        ) : null}
        <span className="flex-1" />
        {session && !starting ? (
          <span className="shrink-0 text-xs text-muted-foreground max-md:sr-only">{SESSION_STATUS[session.status]}</span>
        ) : null}
        {!besideMode && !starting ? (
          <button type="button" onClick={() => setStarting(true)} disabled={clientRunning} aria-label="New session" title={clientRunning ? 'A turn is running: stop it or wait before starting another session' : 'New session'} className={BAR_BUTTON}>
            <Plus className="size-4" aria-hidden />
          </button>
        ) : null}
        {!besideMode && beside && !starting ? <SplitMenu beside={beside} onOpen={openBeside} /> : null}
        {besideMode && beside ? (
          <button type="button" onClick={() => router.replace(mainHref(beside.mainSession, null), { scroll: false })} aria-label="Close this session" title="Close this session" className={BAR_BUTTON}>
            <X className="size-4" aria-hidden />
          </button>
        ) : null}
        {session && !starting ? (
          <SessionMenu
            detailed={detailed}
            canSummarize={canSummarize}
            canPasteResult={canPasteResult}
            onSummarize={() => setAsking('summary')}
            onPasteResult={() => setAsking('paste')}
          />
        ) : null}
      </div>

      {/* The conversation scrolls on its own; the bar above and the composer below stay put. */}
      <div ref={scroller} onScroll={onScroll} className="relative min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid w-full max-w-3xl min-w-0 grid-cols-1 gap-5 px-4 py-4 lg:px-6">
          {starting && !besideMode ? <DecisionCards cards={decisions} taskId={task.id} onSetUpImplementation={() => setStarting(true)} /> : null}
          {starting && !besideMode ? (
            <SessionStart
              // A new phase changes what the form may offer (implementation starts only in
              // Implement), so the form starts over rather than keep the old phase's choice.
              key={task.phase}
              task={task}
              templates={templates}
              providers={providers}
              onStarted={started => {
                setStarting(false);
                setDetail({ session: started, history: [], live: started.status === 'running' });
                router.replace(mainHref(started.id, beside?.current ?? null), { scroll: false });
                router.refresh();
              }}
              {...(session ? { onCancel: () => setStarting(false) } : {})}
            />
          ) : null}

          {!starting && session && detail ? (
            <>
              <ConversationSearch label={conversationLabel}>
                <Conversation session={session} history={detail.history} liveEvents={liveEvents} streaming={streaming} label={conversationLabel} detailed={detailed} />
              </ConversationSearch>
              {session.result ? <SessionResult key={session.id + session.result.producedAt} session={session} task={task} /> : null}
              <DecisionCards
                cards={besideMode ? [] : decisions}
                taskId={task.id}
                onSetUpImplementation={() => setStarting(true)}
              />
            </>
          ) : null}
        </div>
        {away && !starting ? (
          <div className="pointer-events-none sticky bottom-3 z-20 flex justify-center">
            <button
              type="button"
              onClick={jumpToLatest}
              className="pointer-events-auto flex h-7 items-center gap-1 rounded-full border bg-background px-3 text-xs shadow-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowDown className="size-3.5" aria-hidden />
              Jump to latest
            </button>
          </div>
        ) : null}
      </div>

      {/* The composer, fixed at the foot of the conversation. Every send, stop and result here acts on this pane's session only. */}
      {!starting && session && detail ? (
        <div className="shrink-0 border-t bg-background px-3 pt-2 pb-3">
          <div className="mx-auto grid w-full max-w-3xl min-w-0 gap-2">
            <FormError message={error} />
            <span className="sr-only">Composer target: {target}</span>
            {session.approval ? (
              <p className="text-xs text-muted-foreground">Implementation · approved {formatWhen(session.approval.approvedAt)} · manual: your own client makes the changes.</p>
            ) : null}

            {asking === 'summary' && canSummarize ? (
              <div role="group" aria-label="Summarize this session" className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-xs">
                <span className="min-w-0 flex-1">Summarize asks Claude for a structured summary of this session. It is one more turn on your plan’s usage.</span>
                <Button type="button" size="sm" onClick={() => act('result', {}, () => setAsking(null))} disabled={busy}>Summarize</Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(null)}>Cancel</Button>
              </div>
            ) : null}

            {asking === 'paste' && canPasteResult ? (
              <div role="group" aria-label="Paste a structured result" className="grid gap-2 rounded-lg border bg-muted/40 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => copy(resultRequest(resultSchema), 'Result request copied.')}>Copy result request</Button>
                  {copied ? <span aria-live="polite" className="text-xs text-muted-foreground">{copied}</span> : null}
                  <span className="flex-1" />
                  <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(null)}>Cancel</Button>
                </div>
                <TextArea aria-label="Result JSON" value={pastedResult} onChange={event => setPastedResult(event.target.value)} className="min-h-28 font-mono text-xs" />
                <div><Button type="button" size="sm" onClick={() => act('manual-result', { result: pastedResult }, () => { setPastedResult(''); setAsking(null); })} disabled={busy || pastedResult.trim() === ''}>Record result</Button></div>
              </div>
            ) : null}

            {clientRunning ? (
              <div className="flex items-center gap-3 rounded-lg border px-3 py-2">
                <SessionStatusIndicator status={SESSION_MARK.running} decorative />
                <span className="min-w-0 flex-1 text-sm text-muted-foreground">Claude Code is working on this turn.</span>
                <Button type="button" size="sm" variant="destructive" onClick={() => act('stop', {})} disabled={busy}>Stop</Button>
              </div>
            ) : null}

            {session.provider === 'claude-code' && !running && session.status !== 'cancelled' ? (
              session.providerSessionId === null ? (
                <p className="text-xs text-muted-foreground">Claude Code never reported a conversation for this session, so it cannot be continued. Start a new one.</p>
              ) : (
                <Composer
                  label="Message Claude"
                  placeholder="Message Claude…"
                  value={message}
                  onChange={setMessage}
                  busy={busy}
                  submitLabel="Send"
                  onSubmit={() => act('messages', { text: message }, () => setMessage(''))}
                  chips={<>
                    <span className={CHIP}>{assistantName(session)}</span>
                    <span className={CHIP} title="Read-only plan mode: Claude can read the project but cannot change files or run commands.">
                      <Lock className="size-3" aria-hidden /> Read-only
                    </span>
                  </>}
                />
              )
            ) : null}

            {session.provider === 'manual' && running && lastTurn ? (
              <div className="grid gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => copy(lastTurn.prompt, 'Prompt copied.')}>Copy prompt</Button>
                  {copied ? <span aria-live="polite" className="text-xs text-muted-foreground">{copied}</span> : null}
                  <span className="flex-1" />
                  <Button type="button" size="sm" variant="ghost" onClick={() => act('stop', {})} disabled={busy}>Abandon turn</Button>
                </div>
                <Composer
                  label="Paste the reply"
                  placeholder="Paste the assistant’s reply…"
                  value={reply}
                  onChange={setReply}
                  busy={busy}
                  submitLabel="Record reply"
                  onSubmit={() => act('reply', { reply }, () => setReply(''))}
                />
              </div>
            ) : null}

            {session.provider === 'manual' && !running && session.status !== 'cancelled' ? (
              <Composer
                label="Next prompt"
                placeholder="Next prompt…"
                value={message}
                onChange={setMessage}
                busy={busy}
                submitLabel="Add prompt"
                onSubmit={() => act('messages', { text: message }, () => setMessage(''))}
                chips={<span className={CHIP}>Manual</span>}
              />
            ) : null}

            {session.status === 'cancelled' ? <p className="text-sm text-muted-foreground">This session was stopped. Start a new session to continue.</p> : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}

/** A message box that grows with its text, with its controls underneath, as in chat tools. */
function Composer({ label, placeholder, value, onChange, busy, submitLabel, onSubmit, chips }: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  busy: boolean;
  submitLabel: string;
  onSubmit: () => void;
  chips?: ReactNode;
}) {
  const empty = value.trim() === '';
  return (
    <form
      className="grid min-w-0 rounded-lg border bg-card focus-within:ring-2 focus-within:ring-ring/50"
      onSubmit={event => {
        event.preventDefault();
        if (empty || busy) return;
        onSubmit();
      }}
    >
      <textarea
        aria-label={label}
        value={value}
        onChange={event => onChange(event.target.value)}
        onKeyDown={event => submitOnModEnter(event, () => event.currentTarget.form?.requestSubmit())}
        placeholder={placeholder}
        rows={2}
        className="field-sizing-content max-h-60 min-h-14 w-full resize-none bg-transparent px-3 pt-2.5 pb-1 text-sm leading-relaxed outline-none placeholder:text-muted-foreground"
      />
      <div className="flex min-w-0 items-center gap-1.5 px-2 pb-2">
        {chips}
        <span className="flex-1" />
        <kbd className="font-mono text-[11px] text-muted-foreground max-sm:hidden" title="⌘ or Ctrl + Enter">⌘/Ctrl ↵</kbd>
        <Button type="submit" size="sm" disabled={busy || empty}>{submitLabel}</Button>
      </div>
    </form>
  );
}

/** Opens one more existing session beside this one, or closes the one open there. */
function SplitMenu({ beside, onOpen }: {
  beside: { current: string | null; options: { id: string; label: string }[] };
  onOpen: (id: string) => void;
}) {
  const { open, setOpen, box, trigger, onKeyDown } = usePopover();
  const uid = useId();
  if (beside.options.length === 0 && !beside.current) return null;
  return (
    <div ref={box} className="relative" onKeyDown={onKeyDown}>
      <button
        ref={trigger}
        type="button"
        aria-expanded={open}
        aria-controls={uid}
        aria-pressed={beside.current !== null}
        aria-label="Split view"
        title="Split view: open a session beside this one"
        onClick={() => setOpen(value => !value)}
        className={cn(BAR_BUTTON, beside.current && 'bg-muted text-foreground')}
      >
        <Columns2 className="size-4" aria-hidden />
      </button>
      {open ? (
        <div id={uid} role="region" aria-label="Split view" className={cn(POPOVER, 'right-0 grid w-80 max-w-[calc(100vw-1rem)] gap-2 p-3')}>
          <label htmlFor={`${uid}-beside`} className="text-xs font-medium text-muted-foreground">Open beside</label>
          <Select id={`${uid}-beside`} value={beside.current ?? ''} onChange={event => { onOpen(event.target.value); setOpen(false); }} className="w-full">
            <option value="">No second session</option>
            {beside.options.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
          </Select>
          <p className="text-xs text-muted-foreground">Any task’s session, with its own composer. Shown when the window is wide enough for both.</p>
        </div>
      ) : null}
    </div>
  );
}

/** The session's secondary actions: how much to show, and asking for a summary. */
function SessionMenu({ detailed, canSummarize, canPasteResult, onSummarize, onPasteResult }: {
  detailed: boolean;
  canSummarize: boolean;
  canPasteResult: boolean;
  onSummarize: () => void;
  onPasteResult: () => void;
}) {
  const { open, setOpen, box, trigger, onKeyDown } = usePopover();
  const uid = useId();
  const modes = [
    { value: 'compact', label: 'Compact', hint: 'Tool steps folded', Icon: ListCollapse },
    { value: 'detailed', label: 'Detailed', hint: 'Every tool step open', Icon: ListTree },
  ] as const;
  return (
    <div ref={box} className="relative" onKeyDown={onKeyDown}>
      <button
        ref={trigger}
        type="button"
        aria-expanded={open}
        aria-controls={uid}
        aria-label="Session actions"
        title="Session actions"
        onClick={() => setOpen(value => !value)}
        className={BAR_BUTTON}
      >
        <Ellipsis className="size-4" aria-hidden />
      </button>
      {open ? (
        <div id={uid} role="region" aria-label="Session actions" className={cn(POPOVER, 'right-0 grid w-72')}>
          <div role="group" aria-label="Conversation detail" className="grid">
            <p className="px-2 pt-1 pb-0.5 text-xs font-medium text-muted-foreground">Show</p>
            {modes.map(({ value, label, hint, Icon }) => {
              const pressed = (value === 'detailed') === detailed;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={pressed}
                  onClick={() => { setPreference(CONVERSATION_MODE_KEY, value); setOpen(false); }}
                  className={cn(POPOVER_ITEM, pressed && 'bg-muted')}
                >
                  <Icon className="size-4 text-muted-foreground" aria-hidden />
                  {label}
                  <span className="ml-auto text-xs text-muted-foreground">{hint}</span>
                </button>
              );
            })}
          </div>
          {canSummarize || canPasteResult ? <div className="my-1 border-t" /> : null}
          {canSummarize ? (
            <button type="button" className={POPOVER_ITEM} onClick={() => { setOpen(false); onSummarize(); }}>
              <Sparkles className="size-4 text-muted-foreground" aria-hidden /> Summarize…
              <span className="ml-auto text-xs text-muted-foreground">1 more turn</span>
            </button>
          ) : null}
          {canPasteResult ? (
            <button type="button" className={POPOVER_ITEM} onClick={() => { setOpen(false); onPasteResult(); }}>
              <FileJson className="size-4 text-muted-foreground" aria-hidden /> Paste a structured result…
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
