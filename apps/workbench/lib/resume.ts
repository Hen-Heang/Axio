import { conversationState, type ConversationTone } from './session-status';

/*
 * The project page's Continue card: where the last piece of work stands, from records and
 * what Git says now. Pure, so the page and its unit tests share it. Every line is an
 * observed fact or a recorded state; nothing is restarted, and the suggested next step is
 * only a suggestion.
 */

export interface ResumeInput {
  task: { id: string; title: string; status: string };
  /** The task's most recent conversation. Without one there is nothing to continue. */
  session: { id: string; provider: 'manual' | 'claude-code'; status: 'idle' | 'running' | 'failed' | 'cancelled'; turns: number; updatedAt: string } | null;
  /** What Git reports now; null when it could not be read. */
  worktree: { branch: string | null; changed: number } | null;
  /** The branch recorded when the task's changes were approved, if they were. */
  baselineBranch: string | null;
  run:
    | { state: 'none' | 'unavailable' }
    | { state: 'attached'; finalStatus: 'pass' | 'fail' | 'incomplete' | null; current: boolean };
}

export interface ResumeView {
  href: string;
  title: string;
  conversation: { label: string; tone: ConversationTone };
  updatedAt: string;
  branch: string | null;
  /** Uncommitted files Git reports; null when Git was not read. */
  changed: number | null;
  verification: { label: string; tone: 'neutral' | 'success' | 'danger' | 'warning' };
  /** Why the work may have moved on, such as another branch than at approval. */
  stale: string | null;
  next: string;
}

export function verification(run: ResumeInput['run']): ResumeView['verification'] {
  if (run.state === 'unavailable') return { label: 'Checks unreadable', tone: 'warning' };
  if (run.state !== 'attached') return { label: 'Checks not run', tone: 'neutral' };
  // A run of an older tree says nothing about the current one.
  if (!run.current) return { label: 'Checks need a recheck', tone: 'warning' };
  if (run.finalStatus === 'pass') return { label: 'Checks passed', tone: 'success' };
  if (run.finalStatus === 'fail') return { label: 'Checks failed', tone: 'danger' };
  return { label: 'Checks incomplete', tone: 'warning' };
}

/** Null when there is nothing to continue: no open task, or one never talked about. */
export function resumeView(input: ResumeInput): ResumeView | null {
  const { task, session, worktree, baselineBranch, run } = input;
  if (!session || (task.status !== 'open' && task.status !== 'blocked')) return null;
  const conversation = conversationState(session);
  const checks = verification(run);
  const branch = worktree?.branch ?? null;
  const stale = baselineBranch && branch && baselineBranch !== branch
    ? `The approved changes were on ${baselineBranch}; the project is now on ${branch}.`
    : null;
  const changed = worktree ? worktree.changed : null;

  const next = suggestNext({ stale: stale !== null, session, checks: checks.tone, changed });

  return {
    href: `/tasks/${encodeURIComponent(task.id)}?session=${encodeURIComponent(session.id)}`,
    title: task.title,
    conversation,
    updatedAt: session.updatedAt,
    branch,
    changed,
    verification: checks,
    stale,
    next,
  };
}

/**
 * The one suggested next step, from recorded states only. Shared by Continue and Verify,
 * so both say the same thing. It is a suggestion: nothing runs because of it.
 */
export function suggestNext(facts: {
  stale?: boolean;
  session?: Pick<NonNullable<ResumeInput['session']>, 'status' | 'provider'> | null;
  checks: ResumeView['verification']['tone'];
  changed: number | null;
}): string {
  const { session } = facts;
  if (facts.stale) return 'Check the branch before continuing';
  if (session?.status === 'running' && session.provider === 'manual') return 'Paste the assistant’s reply';
  if (session?.status === 'running') return 'Watch the running turn';
  if (session?.status === 'failed') return 'Review why the last turn failed';
  if (facts.checks === 'danger') return 'Review the failed checks';
  if (facts.changed && facts.changed > 0 && facts.checks !== 'success') return 'Review the changes and run the checks';
  if (facts.changed && facts.changed > 0) return 'Review the changes';
  return session ? 'Continue the conversation' : 'Run the unit tests, or ask the assistant';
}
