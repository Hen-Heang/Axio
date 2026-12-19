import {
  checkInputValues, createSessionRecord, finishTurn, MAX_PROMPT_LENGTH, parseSessionResult, renderTemplate, RESULT_PROMPT, setBaseline, startTurn,
} from '@ax-harness/core';
import type { SessionEvent, SessionRecord, TurnEnd } from '@ax-harness/core';
import { templateValues } from './prompt-values';
import { claudeArgs, isTransientLine, launchOf, parseClaudeLine, resolveClaude } from './providers/claude-code';
import { clientEnvironment, runProcess, type ProcessEnd } from './providers/process';
import { sessionRoot } from './ideas';
import { readWorktree } from './task-review';
import { MAX_TURN_OUTPUT_BYTES, newSessionId, type StoreResult, type WorkbenchStore } from './store';

/**
 * Runs AI sessions: one conversation per session, one turn at a time, each turn
 * started by a person.
 *
 * At most one client process runs in the whole workbench. That keeps usage
 * "ordinary and individual", which is what a subscription assumes, and it means a
 * person can always see what is running. Every change to a session goes through
 * core's pure transitions and is written before anything is reported.
 *
 * Nothing here decides that work is correct. A turn ends completed when the client
 * says it finished; a result is the client's summary, stored as unverified claims.
 */

export type StreamMessage =
  | { type: 'event'; event: SessionEvent }
  | { type: 'turn-ended'; session: SessionRecord };

type Listener = (message: StreamMessage) => void;

interface Live {
  turn: number;
  /** Events of the running turn, without partial text, so a late subscriber can catch up. */
  events: SessionEvent[];
  listeners: Set<Listener>;
  cancel: () => void;
}

export interface TurnHistory {
  turn: number;
  events: SessionEvent[];
  note: string | null;
}

export const TURN_TIMEOUT_MS = 15 * 60 * 1000;
const MAX_HISTORY_EVENTS = 4000;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/;

function invalid(message: string): StoreResult<never> {
  return { ok: false, error: { code: 'invalid', message } };
}

function conflict(message: string): StoreResult<never> {
  return { ok: false, error: { code: 'conflict', message } };
}

function checkText(value: unknown, what: string): { ok: true; text: string } | { ok: false; message: string } {
  if (typeof value !== 'string' || value.trim() === '') return { ok: false, message: `Write a ${what}.` };
  const text = value.replace(/\r\n/g, '\n');
  if (text.length > MAX_PROMPT_LENGTH) return { ok: false, message: `A ${what} is at most ${MAX_PROMPT_LENGTH} characters.` };
  if (CONTROL.test(text)) return { ok: false, message: `The ${what} contains control characters.` };
  return { ok: true, text };
}

function lastLine(text: string): string {
  return text.trim().split(/\r?\n/).filter(Boolean).at(-1)?.slice(0, 500) ?? '';
}

export interface StartInput {
  taskId?: unknown;
  provider?: unknown;
  templateId?: unknown;
  prompt?: unknown;
  /** `implement` asks for an implementation session; anything else is a read-only one. */
  intent?: unknown;
  /** The person's explicit approval of an implementation session. Must be `true`. */
  approved?: unknown;
  /** What the person typed into the template's `{{input.*}}` blanks. */
  inputs?: unknown;
}

/**
 * Why Claude Code cannot be the client for an implementation session in Axio.
 * Editing headlessly needs `acceptEdits` or a bypass, which this repository forbids,
 * so the person's own interactive client, which asks before each change, does it.
 */
export const IMPLEMENTATION_PROVIDER_REFUSAL =
  'Axio starts Claude Code read-only, and never with acceptEdits or a bypass. Choose Manual: run the prompt in your own Claude Code or IDE, which asks you before each edit, then paste the reply back.';

/** What Claude Code prints when `--resume` names a conversation it no longer has. */
export const MISSING_CONVERSATION = /No conversation found with session ID/;
export const MISSING_CONVERSATION_MESSAGE =
  'Claude Code no longer has this conversation on this computer, so it could not be continued. Axio did not continue a different one. '
  + 'Start a new session on this task: its title, details, acceptance checks and last accepted result go with it.';

export class SessionManager {
  private readonly live = new Map<string, Live>();

  constructor(
    private readonly store: WorkbenchStore,
    private readonly options: { env?: Readonly<Record<string, string | undefined>>; now?: () => Date; timeoutMs?: number } = {},
  ) {}

  private now(): Date {
    return this.options.now?.() ?? new Date();
  }

  private get env(): Readonly<Record<string, string | undefined>> {
    return this.options.env ?? process.env;
  }

  /** The session whose client is running, if any. */
  running(): string | null {
    return this.live.keys().next().value ?? null;
  }

  isLive(id: string): boolean {
    return this.live.has(id);
  }

  /**
   * Reads a session. A client session recorded as running with no process behind it
   * was interrupted by a restart; it is recorded as failed rather than shown as busy.
   */
  async load(id: string): Promise<StoreResult<SessionRecord>> {
    const result = await this.store.getSession(id);
    if (!result.ok || result.value.status !== 'running' || result.value.provider === 'manual' || this.live.has(id)) return result;
    // The turn may have ended between that read and the check above: a finishing turn
    // saves its end and only then lets go of its live entry. So the recovery decides
    // again on the current record, under the store's write lock, and leaves it alone
    // unless it is still running with no process behind it.
    return this.store.updateSession(id, current => {
      if (current.status !== 'running' || current.provider === 'manual' || this.live.has(id)) return null;
      const ended = finishTurn(current, {
        status: 'failed',
        exitCode: null,
        error: 'Axio stopped while this turn was running. Output received before that is kept.',
      }, this.now());
      return ended.valid ? ended.record : null;
    });
  }

  async start(input: StartInput): Promise<StoreResult<SessionRecord>> {
    if (typeof input.taskId !== 'string') return invalid('Choose a task.');
    const task = await this.store.getTask(input.taskId);
    if (!task.ok) return task;
    const project = await this.store.getProject(task.value.projectId);
    if (!project) return invalid('The task’s project is no longer registered.');
    if (input.provider !== 'claude-code' && input.provider !== 'manual') return invalid('Choose Claude Code or Manual.');
    const prompt = checkText(input.prompt, 'prompt');
    if (!prompt.ok) return invalid(prompt.message);

    let template: SessionRecord['template'] = null;
    if (input.templateId !== undefined && input.templateId !== null) {
      if (typeof input.templateId !== 'string') return invalid('Choose a template.');
      const found = await this.store.getTemplate(input.templateId);
      if (!found) return invalid('That template does not exist.');
      const inputs = checkInputValues(input.inputs);
      if (!inputs.ok) return invalid(inputs.message);
      const { sessions } = await this.store.listSessions({ taskId: task.value.id });
      const rendered = renderTemplate(found, await templateValues(task.value, project, sessions), inputs.values);
      if (rendered.missing.length) return invalid(`The template needs values that are not filled in: ${rendered.missing.join(', ')}.`);
      template = { id: found.id, hash: found.hash, edited: rendered.text !== prompt.text };
    }

    const implementation = input.intent === 'implement';
    if (implementation) {
      if (task.value.phase !== 'implement') return conflict('Approve the plan first: implementation sessions start in the Implement phase.');
      if (project?.idea) return conflict('This is still an idea: create its project folder first, then build it.');
      if (input.provider !== 'manual') return invalid(IMPLEMENTATION_PROVIDER_REFUSAL);
      if (input.approved !== true) return invalid('Confirm that you approve changes to this project before starting.');
    }

    if (input.provider === 'claude-code') {
      const ready = await this.claudeReady();
      if (!ready.ok) return ready;
    }

    const sessionId = newSessionId();
    let approval: SessionRecord['approval'];
    if (implementation) {
      // The baseline is the tree at the moment of approval; later changes compare with it.
      const read = await readWorktree(project, this.store.home);
      approval = { scope: 'implementation', approvedAt: this.now().toISOString(), baselineFingerprint: read.ok ? read.snapshot.fingerprint : null };
      if (read.ok) {
        const baseline = await this.store.updateReview(task.value.id, review => setBaseline(review, read.snapshot, sessionId, this.now()));
        if (!baseline.ok) return baseline;
      }
    }

    const created = createSessionRecord({
      id: sessionId,
      ...(approval ? { approval } : {}),
      taskId: task.value.id,
      projectId: project.id,
      provider: input.provider,
      phase: task.value.phase,
      template,
    }, this.now());
    if (!created.valid) return { ok: false, error: { code: 'invalid', message: 'The session could not be created.', issues: created.issues } };
    const saved = await this.store.saveSession(created.record);
    if (!saved.ok) return saved;
    return this.begin(saved.value, 'message', prompt.text);
  }

  /** Sends a follow-up message in the same conversation. */
  async send(id: string, message: unknown): Promise<StoreResult<SessionRecord>> {
    const text = checkText(message, 'message');
    if (!text.ok) return invalid(text.message);
    const session = await this.load(id);
    if (!session.ok) return session;
    return this.begin(session.value, 'message', text.text);
  }

  /** Asks the client for its structured summary of the session. */
  async requestResult(id: string): Promise<StoreResult<SessionRecord>> {
    const session = await this.load(id);
    if (!session.ok) return session;
    if (session.value.provider === 'manual') return invalid('For a manual session, paste the structured result instead.');
    return this.begin(session.value, 'result', RESULT_PROMPT);
  }

  /** Manual sessions: records the reply a person pasted back from their client. */
  async manualReply(id: string, reply: unknown): Promise<StoreResult<SessionRecord>> {
    const text = checkText(reply, 'reply');
    if (!text.ok) return invalid(text.message);
    const session = await this.load(id);
    if (!session.ok) return session;
    if (session.value.provider !== 'manual') return invalid('Only a manual session takes a pasted reply.');
    const ended = finishTurn(session.value, { status: 'completed', exitCode: null, reply: text.text }, this.now());
    if (!ended.valid) return conflict(ended.issues[0]?.message ?? 'No reply is awaited.');
    return this.store.saveSession(ended.record);
  }

  /** Manual sessions: records a structured result a person pasted back as JSON. */
  async manualResult(id: string, value: unknown): Promise<StoreResult<SessionRecord>> {
    const session = await this.load(id);
    if (!session.ok) return session;
    if (session.value.provider !== 'manual') return invalid('Only a manual session takes a pasted result.');
    let parsedJson: unknown = value;
    if (typeof value === 'string') {
      try {
        parsedJson = JSON.parse(value);
      } catch {
        return invalid('The result is not valid JSON.');
      }
    }
    const parsed = parseSessionResult(parsedJson, this.now());
    if (!parsed.valid) return { ok: false, error: { code: 'invalid', message: 'The result does not have the expected fields.', issues: parsed.issues } };
    const started = startTurn(session.value, 'result', RESULT_PROMPT, this.now());
    if (!started.valid) return conflict(started.issues[0]?.message ?? 'The result cannot be recorded now.');
    const ended = finishTurn(started.record, { status: 'completed', exitCode: null, result: parsed.result }, this.now());
    if (!ended.valid) return invalid(ended.issues[0]?.message ?? 'The result cannot be recorded.');
    return this.store.saveSession(ended.record);
  }

  async stop(id: string): Promise<StoreResult<SessionRecord>> {
    const live = this.live.get(id);
    if (live) {
      live.cancel();
      // The turn is recorded as cancelled when the process has gone.
      const session = await this.store.getSession(id);
      return session;
    }
    const session = await this.load(id);
    if (!session.ok) return session;
    if (session.value.status !== 'running') return conflict('Nothing is running in this session.');
    const ended = finishTurn(session.value, { status: 'cancelled', exitCode: null, error: 'Stopped by you.' }, this.now());
    if (!ended.valid) return conflict(ended.issues[0]?.message ?? 'The session could not be stopped.');
    return this.store.saveSession(ended.record);
  }

  /** Subscribes to a running turn. Returns null when nothing is running. */
  subscribe(id: string, listener: Listener): { turn: number; replay: SessionEvent[]; unsubscribe: () => void } | null {
    const live = this.live.get(id);
    if (!live) return null;
    live.listeners.add(listener);
    return { turn: live.turn, replay: [...live.events], unsubscribe: () => live.listeners.delete(listener) };
  }

  /** Events of finished turns, read back from the recorded output. */
  async history(session: SessionRecord): Promise<TurnHistory[]> {
    const turns: TurnHistory[] = [];
    for (const turn of session.turns) {
      if (turn.status === 'running') continue;
      if (session.provider === 'manual') {
        turns.push({ turn: turn.index, events: turn.reply ? [{ kind: 'assistant-text', turn: turn.index, text: turn.reply }] : [], note: null });
        continue;
      }
      const output = await this.store.readTurnOutput(session.id, turn.index);
      if (!output.ok) {
        turns.push({ turn: turn.index, events: [], note: output.reason });
        continue;
      }
      const events: SessionEvent[] = [];
      for (const line of output.text.split('\n')) {
        if (line.trim() === '') continue;
        events.push(...parseClaudeLine(line, turn.index).filter(event => event.kind !== 'text-delta'));
        if (events.length >= MAX_HISTORY_EVENTS) break;
      }
      turns.push({ turn: turn.index, events, note: events.length >= MAX_HISTORY_EVENTS ? `Only the first ${MAX_HISTORY_EVENTS} events are shown.` : null });
    }
    return turns;
  }

  private async claudeReady(): Promise<StoreResult<null>> {
    const settings = await this.store.getSettings();
    if (!settings.claudeCode.enabled) return conflict('Claude Code is turned off. Turn it on in Settings first.');
    return { ok: true, value: null };
  }

  private async begin(session: SessionRecord, kind: 'message' | 'result', prompt: string): Promise<StoreResult<SessionRecord>> {
    if (session.provider === 'manual') {
      const started = startTurn(session, kind, prompt, this.now());
      if (!started.valid) return conflict(started.issues[0]?.message ?? 'The turn cannot start.');
      return this.store.saveSession(started.record);
    }
    return this.runClaude(session, kind, prompt);
  }

  private async runClaude(session: SessionRecord, kind: 'message' | 'result', prompt: string): Promise<StoreResult<SessionRecord>> {
    const busy = this.running();
    if (busy !== null) {
      return conflict(busy === session.id
        ? 'A turn is already running in this session.'
        : 'Another session is running. Axio runs one AI client at a time; wait for it or stop it.');
    }
    // Claim the single slot before anything asynchronous can let another turn in.
    const live: Live = { turn: 0, events: [], listeners: new Set(), cancel: () => undefined };
    this.live.set(session.id, live);
    try {
      const started = await this.prepareClaude(session, kind, prompt, live);
      if (!started.ok) this.live.delete(session.id);
      return started;
    } catch (error) {
      this.live.delete(session.id);
      throw error;
    }
  }

  private async prepareClaude(session: SessionRecord, kind: 'message' | 'result', prompt: string, live: Live): Promise<StoreResult<SessionRecord>> {
    const ready = await this.claudeReady();
    if (!ready.ok) return ready;
    const project = await this.store.getProject(session.projectId);
    if (!project) return invalid('The session’s project is no longer registered.');
    const root = await sessionRoot(project, this.store.home);
    if (!root.ok) return invalid('The project directory is no longer available.');
    const resolution = await resolveClaude(this.env);
    if (!resolution.ok) return invalid(resolution.reason);

    const started = startTurn(session, kind, prompt, this.now());
    if (!started.valid) return conflict(started.issues[0]?.message ?? 'The turn cannot start.');
    const args = claudeArgs({ resume: started.record.providerSessionId, structured: kind === 'result' });
    const saved = await this.store.saveSession(started.record);
    if (!saved.ok) return saved;

    const id = session.id;
    const turn = saved.value.turns.length;
    live.turn = turn;

    const emit = (message: StreamMessage) => {
      for (const listener of live.listeners) {
        try { listener(message); } catch { /* a closed stream */ }
      }
    };

    let conversation = saved.value.providerSessionId;
    let result: Extract<SessionEvent, { kind: 'result' }> | null = null;
    let writes: Promise<void> = Promise.resolve();
    let writeFailed = false;
    const launch = launchOf(resolution.executable, args);

    const handle = runProcess({
      file: launch.file,
      args: launch.args,
      cwd: root.root,
      env: clientEnvironment(this.env),
      stdin: prompt,
      timeoutMs: this.options.timeoutMs ?? TURN_TIMEOUT_MS,
      maxOutputBytes: MAX_TURN_OUTPUT_BYTES,
      onLine: line => {
        if (!isTransientLine(line)) {
          writes = writes.then(() => this.store.appendTurnOutput(id, turn, `${line}\n`)).catch(() => { writeFailed = true; });
        }
        for (const event of parseClaudeLine(line, turn)) {
          if (event.kind === 'started' && event.providerSessionId) conversation = event.providerSessionId;
          if (event.kind === 'result') result = event;
          if (event.kind !== 'text-delta') live.events.push(event);
          emit({ type: 'event', event });
        }
      },
    });
    live.cancel = handle.cancel;

    void handle.done.then(async end => {
      await writes;
      const outcome = this.outcome(end, kind, result, writeFailed);
      const current = await this.store.getSession(id);
      let finalRecord: SessionRecord | null = null;
      if (current.ok) {
        const ended = finishTurn(current.value, { ...outcome, providerSessionId: conversation }, this.now());
        if (ended.valid) {
          const stored = await this.store.saveSession(ended.record);
          if (stored.ok) finalRecord = stored.value;
        }
      }
      this.live.delete(id);
      if (finalRecord) emit({ type: 'turn-ended', session: finalRecord });
      live.listeners.clear();
    });

    return saved;
  }

  private outcome(
    end: ProcessEnd,
    kind: 'message' | 'result',
    result: Extract<SessionEvent, { kind: 'result' }> | null,
    writeFailed: boolean,
  ): TurnEnd {
    const failed = (error: string): TurnEnd => ({ status: 'failed', exitCode: end.exitCode, error });
    switch (end.reason) {
      case 'cancelled': return { status: 'cancelled', exitCode: end.exitCode, error: 'Stopped by you.' };
      case 'timeout': return failed(`The turn ran longer than ${Math.round((this.options.timeoutMs ?? TURN_TIMEOUT_MS) / 60000)} minutes and was stopped.`);
      case 'overflow': return failed('The client printed more output than one turn may keep, and was stopped.');
      case 'spawn-error': return failed(`Claude Code could not be started: ${end.message}`);
      case 'exit': break;
    }
    // The exact conversation this session continues is gone (Claude Code reports
    // `resume_target_not_found`). Axio never falls back to "the latest" conversation.
    if (MISSING_CONVERSATION.test(end.stderr) || (result && MISSING_CONVERSATION.test(result.text))) return failed(MISSING_CONVERSATION_MESSAGE);
    if (!result) return failed(lastLine(end.stderr) || `Claude Code ended (exit code ${end.exitCode ?? 'none'}) without reporting a result.`);
    if (result.isError || end.exitCode !== 0) {
      return failed(result.text.trim().slice(0, 500) || lastLine(end.stderr) || `Claude Code exited with code ${end.exitCode ?? 'none'}.`);
    }
    if (writeFailed) return failed('The output could not be written to the session log.');
    if (kind === 'result') {
      const parsed = parseSessionResult(result.structured, this.now());
      if (!parsed.valid) {
        return failed(`The structured result did not have the expected shape: ${parsed.issues.slice(0, 3).map(issue => `${issue.path} ${issue.message}`).join('; ')}`);
      }
      return { status: 'completed', exitCode: end.exitCode, result: parsed.result };
    }
    return { status: 'completed', exitCode: end.exitCode };
  }
}
