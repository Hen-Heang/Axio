'use client';

import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useRouter } from 'next/navigation';
import type { SessionEvent, SessionRecord, TaskRecord } from '@ax-harness/core';
import { Conversation } from '@/components/session-conversation';
import { ConversationSearch } from '@/components/conversation-search';
import { DecisionCards } from '@/components/decision-cards';
import type { DecisionCard } from '@/lib/decision-cards';
import { EvidenceCards } from '@/components/evidence-cards';
import type { EvidenceCard } from '@/lib/evidence-cards';
import { SessionResult } from '@/components/session-result';
import { SessionStart } from '@/components/session-start';
import { Button } from '@ax-harness/reference/components/ui/button';
import { Field, FormError, Select, TextArea } from '@/components/fields';
import { get, send } from '@/lib/client/api';
import { useDraft } from '@/lib/client/drafts';
import type { ProviderStatus, SessionDetail, TemplateSummary } from '@/lib/client/types';
import { withView } from '@/lib/workspace-view';
import { formatWhen } from '@/lib/format';

/**
 * The AI session workspace for one task: pick or start a session, follow the
 * conversation as it streams, send follow-ups, stop, and ask for the structured
 * result. Everything shown comes from the session record or the client's recorded
 * output; while a turn runs, its events arrive over server-sent events.
 */

const SESSION_STATUS: Record<SessionRecord['status'], string> = {
  running: 'Running',
  idle: 'Ready for a follow-up',
  failed: 'Last turn failed',
  cancelled: 'Stopped',
};

function sessionLabel(session: SessionRecord): string {
  const who = session.approval ? 'Implementation' : session.provider === 'manual' ? 'Manual' : 'Claude Code';
  return `${who} · ${session.template?.id ?? 'no template'} · ${formatWhen(session.createdAt)} · ${SESSION_STATUS[session.status]}`;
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

export function SessionWorkspace({
  task,
  sessions,
  templates,
  providers,
  initial,
  resultSchema,
  decisions = [],
  evidence = [],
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
  /** The task's evidence, each card naming its source; shown with the decisions. */
  evidence?: EvidenceCard[];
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
  // Unsent text is kept per session, so switching sessions or panels never loses it.
  const draftKey = detail?.session.id ?? 'none';
  const [message, setMessage] = useDraft(`${draftKey}:message`);
  const [reply, setReply] = useDraft(`${draftKey}:reply`);
  const [pastedResult, setPastedResult] = useDraft(`${draftKey}:result`);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const source = useRef<EventSource | null>(null);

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
    void load(id);
    router.replace(mainHref(id, beside?.current === id ? null : beside?.current ?? null), { scroll: false });
  }

  function openBeside(id: string) {
    if (!beside) return;
    router.replace(mainHref(beside.mainSession ?? session?.id ?? null, id || null), { scroll: false });
  }

  const lastTurn = session?.turns.at(-1);

  return (
    <section aria-labelledby={`${uid}-sessions`} className="grid min-w-0 gap-4">
      {besideMode ? (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id={`${uid}-sessions`} className="text-sm font-semibold">Beside: {task.title}</h2>
            {projectName ? (
              <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>{projectName}</span>
                {otherProject ? <span className="rounded-full border border-warning/50 px-2 py-0.5 text-warning">Different project</span> : null}
              </p>
            ) : null}
          </div>
          {beside ? (
            <Button type="button" variant="outline" size="sm" onClick={() => router.replace(mainHref(beside.mainSession, null), { scroll: false })}>
              Close this session
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id={`${uid}-sessions`} className="text-sm font-semibold">AI sessions</h2>
          <div className="flex min-w-0 flex-wrap items-end gap-2">
            {sessions.length > 0 ? (
              <Field label="Open session" htmlFor={`${uid}-picker`}>
                <Select id={`${uid}-picker`} value={starting ? '' : session?.id ?? ''} onChange={event => choose(event.target.value)} className="max-w-full sm:w-96">
                  {/* Starting a session is the New session button's job; this only names the empty choice while one is being set up. */}
                  {starting || !session ? <option value="" disabled>New session (not started yet)</option> : null}
                  {sessions.map(item => <option key={item.id} value={item.id}>{sessionLabel(item)}</option>)}
                </Select>
              </Field>
            ) : null}
            {beside && beside.options.length > 0 && !starting ? (
              <Field label="Open beside" htmlFor={`${uid}-beside`}>
                <Select id={`${uid}-beside`} value={beside.current ?? ''} onChange={event => openBeside(event.target.value)} className="max-w-full sm:w-72">
                  <option value="">No second session</option>
                  {beside.options.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
                </Select>
              </Field>
            ) : null}
            {!starting ? <Button type="button" variant="outline" onClick={() => setStarting(true)} disabled={clientRunning}>New session</Button> : null}
          </div>
        </div>
      )}

      {starting && !besideMode ? <EvidenceCards cards={evidence} /> : null}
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
        <div className="grid min-w-0 grid-cols-1 gap-5">
          <p className="text-xs text-muted-foreground">
            {session.approval ? `Implementation · approved ${formatWhen(session.approval.approvedAt)} · manual` : session.provider === 'manual' ? 'Manual session' : 'Claude Code · read-only plan mode'} · {SESSION_STATUS[session.status]}
            {session.template ? ` · template ${session.template.id}${session.template.edited ? ' (edited)' : ''}` : ''}
          </p>
          <ConversationSearch label={besideMode ? 'Conversation beside' : 'Conversation'}>
            <Conversation session={session} history={detail.history} liveEvents={liveEvents} streaming={streaming} label={besideMode ? 'Conversation beside' : 'Conversation'} />
          </ConversationSearch>

          <div className="grid min-w-0 gap-3 rounded-lg border p-3">
            <SessionResult key={session.id + (session.result?.producedAt ?? '')} session={session} task={task} />
            {session.provider === 'manual' && !running && session.status !== 'cancelled' ? (
              <details className="rounded-md border p-3">
                <summary className="cursor-pointer text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50">Paste a structured result</summary>
                <div className="mt-2 grid gap-2">
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => copy(resultRequest(resultSchema), 'Result request copied.')}>Copy result request</Button>
                    {copied ? <span aria-live="polite" className="text-xs text-muted-foreground">{copied}</span> : null}
                  </div>
                  <Field label="Result JSON" htmlFor={`${uid}-result-json`}>
                    <TextArea id={`${uid}-result-json`} value={pastedResult} onChange={event => setPastedResult(event.target.value)} className="min-h-28 font-mono text-xs" />
                  </Field>
                  <div><Button type="button" onClick={() => act('manual-result', { result: pastedResult }, () => setPastedResult(''))} disabled={busy || pastedResult.trim() === ''}>Record result</Button></div>
                </div>
              </details>
            ) : null}
          </div>

          {besideMode ? null : <EvidenceCards cards={evidence} />}

          <DecisionCards
            cards={besideMode ? [] : decisions}
            taskId={task.id}
            onSetUpImplementation={() => {
              setStarting(true);
              window.setTimeout(() => document.getElementById('start-heading')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 50);
            }}
          />

          {/* The composer stays at the foot of the conversation while it scrolls. */}
          <div className="sticky bottom-0 z-10 -mx-4 grid gap-2 border-t bg-background/95 px-4 pt-3 pb-4 backdrop-blur supports-backdrop-filter:bg-background/85 lg:-mx-6 lg:px-6">
            <FormError message={error} />
            {/* Every send, stop and result in this composer acts on this pane's session only. */}
            <p className="truncate text-xs text-muted-foreground" title={target}>
              <span className="sr-only">Composer target: </span>To {target}
            </p>

            {clientRunning ? (
              <div className="flex flex-wrap items-center gap-3">
                <Button type="button" variant="destructive" onClick={() => act('stop', {})} disabled={busy}>Stop</Button>
                <span className="text-xs text-muted-foreground">Claude Code is working on this turn.</span>
              </div>
            ) : null}

            {session.provider === 'claude-code' && !running && session.status !== 'cancelled' ? (
              <form
                className="grid gap-2"
                onSubmit={event => {
                  event.preventDefault();
                  if (message.trim() === '' || busy || session.providerSessionId === null) return;
                  void act('messages', { text: message }, () => setMessage(''));
                }}
              >
                <Field label="Message Claude" htmlFor={`${uid}-message`}>
                  <TextArea
                    id={`${uid}-message`}
                    value={message}
                    onChange={event => setMessage(event.target.value)}
                    onKeyDown={event => submitOnModEnter(event, () => event.currentTarget.form?.requestSubmit())}
                    className="max-h-60 min-h-20"
                    placeholder="Answer a question, narrow the scope, ask for the plan…"
                  />
                </Field>
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="submit" disabled={busy || message.trim() === '' || session.providerSessionId === null}>Send</Button>
                  <Button type="button" variant="outline" onClick={() => act('result', {})} disabled={busy || session.providerSessionId === null}>
                    Produce result
                  </Button>
                  <span className="text-xs text-muted-foreground">⌘/Ctrl + Enter sends</span>
                </div>
                {session.providerSessionId === null ? (
                  <p className="text-xs text-muted-foreground">Claude Code never reported a conversation for this session, so it cannot be continued. Start a new one.</p>
                ) : (
                  <p className="text-xs text-muted-foreground">Produce result asks Claude for a structured summary. It is one more turn on your plan’s usage.</p>
                )}
              </form>
            ) : null}

            {session.provider === 'manual' && running && lastTurn ? (
              <div className="grid gap-2">
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => copy(lastTurn.prompt, 'Prompt copied.')}>Copy prompt</Button>
                  {copied ? <span aria-live="polite" className="text-xs text-muted-foreground">{copied}</span> : null}
                </div>
                <Field label="Paste the reply" htmlFor={`${uid}-reply`}>
                  <TextArea
                    id={`${uid}-reply`}
                    value={reply}
                    onChange={event => setReply(event.target.value)}
                    onKeyDown={event => submitOnModEnter(event, () => { if (reply.trim() && !busy) void act('reply', { reply }, () => setReply('')); })}
                    className="max-h-60 min-h-28"
                  />
                </Field>
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" onClick={() => act('reply', { reply }, () => setReply(''))} disabled={busy || reply.trim() === ''}>Record reply</Button>
                  <Button type="button" variant="ghost" onClick={() => act('stop', {})} disabled={busy}>Abandon turn</Button>
                </div>
              </div>
            ) : null}

            {session.provider === 'manual' && !running && session.status !== 'cancelled' ? (
              <form
                className="grid gap-2"
                onSubmit={event => {
                  event.preventDefault();
                  if (message.trim() === '' || busy) return;
                  void act('messages', { text: message }, () => setMessage(''));
                }}
              >
                <Field label="Next prompt" htmlFor={`${uid}-message`}>
                  <TextArea
                    id={`${uid}-message`}
                    value={message}
                    onChange={event => setMessage(event.target.value)}
                    onKeyDown={event => submitOnModEnter(event, () => event.currentTarget.form?.requestSubmit())}
                    className="max-h-60 min-h-20"
                  />
                </Field>
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="submit" disabled={busy || message.trim() === ''}>Add prompt</Button>
                  <span className="text-xs text-muted-foreground">⌘/Ctrl + Enter adds it</span>
                </div>
              </form>
            ) : null}

            {session.status === 'cancelled' ? <p className="text-sm text-muted-foreground">This session was stopped. Start a new session to continue.</p> : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
