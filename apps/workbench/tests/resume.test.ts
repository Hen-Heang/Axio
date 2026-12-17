import assert from 'node:assert/strict';
import test from 'node:test';
import { resumeView, type ResumeInput } from '../lib/resume';

const base: ResumeInput = {
  task: { id: 'task-0123456789', title: 'Check the unit tests', status: 'open' },
  session: { id: 'session-0123456789', provider: 'claude-code', status: 'idle', turns: 1, updatedAt: '2026-12-17T09:00:00.000Z' },
  worktree: { branch: 'main', changed: 0 },
  baselineBranch: null,
  run: { state: 'none' },
};
const view = (change: Partial<ResumeInput>) => resumeView({ ...base, ...change });

test('nothing to continue without a conversation or once the task is closed', () => {
  assert.equal(view({ session: null }), null);
  assert.equal(view({ task: { ...base.task, status: 'done' } }), null);
  assert.equal(view({ task: { ...base.task, status: 'abandoned' } }), null);
  assert.notEqual(view({ task: { ...base.task, status: 'blocked' } }), null);
});

test('a finished reply is a response ready, and checks stay not run without a recorded run', () => {
  const card = view({})!;
  assert.equal(card.href, '/tasks/task-0123456789?session=session-0123456789');
  assert.deepEqual(card.conversation, { label: 'Response ready', tone: 'neutral' });
  assert.deepEqual(card.verification, { label: 'Checks not run', tone: 'neutral' });
  assert.equal(card.next, 'Continue the conversation');
});

test('verification comes only from a recorded run, and an old run needs a recheck', () => {
  assert.equal(view({ run: { state: 'attached', finalStatus: 'pass', current: true } })!.verification.label, 'Checks passed');
  assert.equal(view({ run: { state: 'attached', finalStatus: 'fail', current: true } })!.verification.label, 'Checks failed');
  assert.equal(view({ run: { state: 'attached', finalStatus: 'pass', current: false } })!.verification.label, 'Checks need a recheck');
  assert.equal(view({ run: { state: 'attached', finalStatus: 'incomplete', current: true } })!.verification.label, 'Checks incomplete');
  assert.equal(view({ run: { state: 'unavailable' } })!.verification.label, 'Checks unreadable');
});

test('a branch other than the one approved is called out before continuing', () => {
  const card = view({ baselineBranch: 'feature/cancel', worktree: { branch: 'main', changed: 2 } })!;
  assert.match(card.stale!, /feature\/cancel.*main/);
  assert.equal(card.next, 'Check the branch before continuing');
  assert.equal(view({ baselineBranch: 'main' })!.stale, null);
  assert.equal(view({ baselineBranch: 'main', worktree: null })!.stale, null, 'unreadable Git is not a branch change');
});

test('the next step follows the recorded state, and changes without passing checks ask for them', () => {
  assert.equal(view({ session: { ...base.session!, status: 'running', provider: 'manual' } })!.next, 'Paste the assistant’s reply');
  assert.equal(view({ session: { ...base.session!, status: 'running' } })!.next, 'Watch the running turn');
  assert.equal(view({ session: { ...base.session!, status: 'failed' } })!.next, 'Review why the last turn failed');
  assert.equal(view({ worktree: { branch: 'main', changed: 3 } })!.next, 'Review the changes and run the checks');
  assert.equal(view({ worktree: { branch: 'main', changed: 3 }, run: { state: 'attached', finalStatus: 'pass', current: true } })!.next, 'Review the changes');
  assert.equal(view({ run: { state: 'attached', finalStatus: 'fail', current: true } })!.next, 'Review the failed checks');
  assert.equal(view({ worktree: null })!.changed, null, 'unread Git is not zero changes');
});
