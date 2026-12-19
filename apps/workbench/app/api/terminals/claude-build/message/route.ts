import { NextResponse } from 'next/server';
import { isIdentifier } from '@ax-harness/core';
import { readTurn } from '@/lib/server/activity';
import { jsonBody, refused, store, terminals } from '@/lib/server/context';
import { personalOnly } from '@/lib/server/personal';

export const dynamic = 'force-dynamic';

const REQUEST_ID = /^[A-Za-z0-9-]{8,64}$/;
// Printable text, tabs and newlines: no escape sequence or other control character.
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/;
const CONFIRM_MS = 8000;

/**
 * A follow-up typed in Axio's composer, delivered to the task's running Claude Code
 * (AGENTS.md, *Follow-ups*): Personal only, only into that task's Build terminal, only when
 * Claude Code's hooks say its last turn is over (no turn running, no permission or input
 * question) and the person has not typed in the terminal since. Delivery counts only when
 * Claude Code's own UserPromptSubmit hook reports a new prompt; otherwise the reply says it
 * was not confirmed. The same request id is never typed twice.
 */
export async function POST(request: Request) {
  const denied = refused(request);
  if (denied) return denied;
  const scope = await personalOnly(request);
  if (!scope.ok) return scope.response;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const { taskId, text, requestId } = body.value;
  if (!isIdentifier(taskId)) return NextResponse.json({ error: 'No such task.' }, { status: 404 });
  const task = await store().getTask(taskId);
  if (!task.ok || !scope.keep(task.value.projectId)) return NextResponse.json({ error: 'No such task.' }, { status: 404 });
  if (typeof requestId !== 'string' || !REQUEST_ID.test(requestId)) return NextResponse.json({ error: 'A request id is required.' }, { status: 400 });
  if (typeof text !== 'string' || text.trim() === '') return NextResponse.json({ error: 'Write a message first.' }, { status: 400 });
  const message = text.replace(/\r\n?/g, '\n').trim();
  if (message.length > 8000) return NextResponse.json({ error: 'That message is too long (8,000 characters at most).' }, { status: 413 });
  if (CONTROL.test(message)) return NextResponse.json({ error: 'The message contains control characters.' }, { status: 400 });
  if (message.startsWith('/') || message.startsWith('!') || message.startsWith('#')) {
    // Claude Code reads these as commands, shell escapes or memory: type them in the terminal.
    return NextResponse.json({ error: 'A message starting with /, ! or # is a Claude Code command. Type it in the terminal.', code: 'command' }, { status: 400 });
  }

  const build = terminals().buildTerminal(taskId);
  if (!build) return NextResponse.json({ error: 'Claude Code is not open for this task. Build again to reopen it.', code: 'closed' }, { status: 409 });
  // A repeated request (a double click, a retry) is answered, never typed again.
  if (terminals().followUpDelivered(build.id, requestId)) return NextResponse.json({ delivered: 'repeated' });
  const home = store().home;
  const before = await readTurn(home, build.id);
  const waiting: Record<string, string> = {
    working: 'Claude Code is still working. Wait for its answer, or Stop it.',
    'waiting-approval': 'Claude Code is waiting for your approval in the terminal. Answer it there first.',
    'waiting-input': 'Claude Code is asking you something in the terminal. Answer it there first.',
    'no-signal': 'Claude Code’s activity is unknown (for example, its folder-trust question may be open). Check the terminal.',
    ended: 'Claude Code’s session ended. Build again to reopen it.',
  };
  if (waiting[before.turn]) return NextResponse.json({ error: waiting[before.turn], code: before.turn }, { status: 409 });
  if (build.lastInput > (before.since ?? 0)) {
    return NextResponse.json({ error: 'You typed in the terminal since Claude Code’s last answer. Send it there, or clear it, so nothing is mixed.', code: 'typed' }, { status: 409 });
  }

  const sent = terminals().deliverFollowUp(build.id, message, requestId);
  if (!sent.ok) return NextResponse.json({ error: sent.error }, { status: sent.status });
  if (sent.value.repeated) return NextResponse.json({ delivered: 'repeated' }, { status: 200 });

  // Confirmed only by Claude Code's own hook: a new prompt was submitted.
  const until = Date.now() + CONFIRM_MS;
  while (Date.now() < until) {
    await new Promise(resolve => setTimeout(resolve, 250));
    const now = await readTurn(home, build.id);
    if (now.prompts > before.prompts) return NextResponse.json({ delivered: true, turn: now.turn });
  }
  return NextResponse.json({ delivered: false, error: 'Typed into Claude Code, but it has not confirmed the message yet. Check the terminal.' }, { status: 202 });
}
