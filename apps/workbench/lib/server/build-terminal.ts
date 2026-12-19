import { renderTemplate } from '@ax-harness/core';
import type { SessionRecord } from '@ax-harness/core';
import { templateValues } from './prompt-values';
import { FORBIDDEN_FLAGS, launchOf, resolveClaude } from './providers/claude-code';
import type { Environment } from './providers/process';
import type { WorkbenchStore } from './store';

/*
 * Build in a terminal (Personal only; AGENTS.md, decision of 2026-12-19).
 *
 * After the person approved an implementation session, one task terminal may run their
 * own interactive `claude` instead of a shell. Everything about the start is decided
 * here, on the server:
 *
 * - the program is the one Axio resolves for its read-only sessions (resolveClaude,
 *   whose test override is honoured only in a test run);
 * - the argument vector is exactly one argument: the implementation prompt rendered
 *   here from the task, its project, its sessions (the approved plan's accepted result)
 *   and the template the approved session used. Nothing typed in a request reaches it;
 * - no permission flag is ever passed, so Claude Code asks the person before each edit
 *   and each command, in that terminal. Axio types nothing into it and starts no turn.
 *
 * This module starts nothing itself: lib/server/terminals.ts does, with the folder
 * checked again and the token and API keys withheld, as for every task terminal.
 */

/** The title of the terminal, so it is never mistaken for a shell. */
export const BUILD_TITLE = 'Claude Code · build';

/**
 * Said at the end of every build prompt: Axio's Changes, Files and Stage and commit read
 * the registered folder only, so work in a separate worktree or clone would be invisible.
 * A request, not a boundary: Axio also shows the repository's other worktrees.
 */
export const WORK_HERE = 'Work in this folder, on the branch that is checked out now. Do not create a git worktree, another clone or a new branch unless I ask: Axio shows and commits changes only from this folder.';

/** The template an implementation session uses when it named none. */
export const BUILD_TEMPLATE = 'implement-feature';

/**
 * The largest prompt passed as an argument. Windows builds one command line of at most
 * 32,767 characters for the whole process, so the cap there is lower.
 */
export const MAX_BUILD_PROMPT_BYTES = 64 * 1024;
export const MAX_BUILD_PROMPT_CHARS_WINDOWS = 30_000;

/** Characters a prompt may not carry into an argument: NUL and other controls but tab and newline. */
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/;

export type BuildResult<T> = { ok: true; value: T } | { ok: false; status: number; error: string };

/**
 * The argument vector for the build terminal: exactly [prompt]. Refuses a prompt that is
 * empty, too large, carries control characters, or could be read as an option.
 */
export function buildArgs(prompt: string, platform: NodeJS.Platform = process.platform): BuildResult<string[]> {
  const text = prompt.replace(/\r\n/g, '\n').trim();
  if (!text) return { ok: false, status: 409, error: 'The implementation prompt is empty.' };
  if (platform === 'win32' ? text.length > MAX_BUILD_PROMPT_CHARS_WINDOWS : Buffer.byteLength(text) > MAX_BUILD_PROMPT_BYTES) {
    return { ok: false, status: 413, error: 'The implementation prompt is too long to pass to Claude Code. Copy the prompt and paste it instead.' };
  }
  if (CONTROL.test(text)) return { ok: false, status: 409, error: 'The implementation prompt contains control characters. Copy the prompt and paste it instead.' };
  // An argument that starts with "-" would be read as an option, never as the prompt.
  if (text.startsWith('-')) return { ok: false, status: 409, error: 'The implementation prompt starts with "-". Copy the prompt and paste it instead.' };
  const args = [text];
  if (args.some(arg => FORBIDDEN_FLAGS.includes(arg))) return { ok: false, status: 500, error: 'Refusing a forbidden flag.' };
  return { ok: true, value: args };
}

/** The approved implementation session of the task, latest first: the one the person just approved. */
export function approvedSession(sessions: readonly SessionRecord[]): SessionRecord | null {
  return [...sessions]
    .filter(session => session.approval?.scope === 'implementation' && session.provider === 'manual')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
}

/** The implementation prompt, rendered here as the session form renders it. */
export async function buildPrompt(store: WorkbenchStore, taskId: string): Promise<BuildResult<{ prompt: string; sessionId: string }>> {
  const task = await store.getTask(taskId);
  if (!task.ok) return { ok: false, status: task.error.code === 'not-found' ? 404 : 500, error: task.error.message };
  const project = await store.getProject(task.value.projectId);
  if (!project) return { ok: false, status: 404, error: 'The task project is no longer registered.' };
  if (task.value.phase !== 'implement') return { ok: false, status: 409, error: 'Approve the plan first: building starts in the Implement phase.' };
  const { sessions } = await store.listSessions({ taskId: task.value.id });
  const approved = approvedSession(sessions);
  if (!approved) return { ok: false, status: 409, error: 'Approve an implementation session for this task first.' };
  // The template the approved session used, when it is still there and needs no typed
  // blanks (those were request text); otherwise the built-in implementation template.
  const values = await templateValues(task.value, project, sessions);
  let rendered = null;
  const chosen = approved.template?.id ? await store.getTemplate(approved.template.id) : undefined;
  if (chosen) {
    const attempt = renderTemplate(chosen, values);
    if (attempt.missing.length === 0) rendered = attempt;
  }
  if (!rendered) {
    const builtIn = await store.getTemplate(BUILD_TEMPLATE);
    if (!builtIn) return { ok: false, status: 500, error: 'The implementation template is missing.' };
    rendered = renderTemplate(builtIn, values);
    if (rendered.missing.length) return { ok: false, status: 409, error: `The implementation prompt needs values that are not available: ${rendered.missing.join(', ')}.` };
  }
  return { ok: true, value: { prompt: `${rendered.text.trimEnd()}\n\n${WORK_HERE}`, sessionId: approved.id } };
}

export interface BuildLaunch { file: string; args: string[]; name: string }

/**
 * Everything the build terminal needs before it starts: Claude Code turned on in
 * Settings, the task in the Implement phase with an approved implementation session,
 * the prompt rendered here, and the program resolved.
 */
export async function prepareBuild(store: WorkbenchStore, taskId: string, env: Environment, platform: NodeJS.Platform = process.platform, settingsPath: string | null = null): Promise<BuildResult<BuildLaunch>> {
  const settings = await store.getSettings();
  if (!settings.claudeCode.enabled) return { ok: false, status: 409, error: 'Claude Code is turned off. Turn it on in Settings first.' };
  const prompt = await buildPrompt(store, taskId);
  if (!prompt.ok) return prompt;
  const args = buildArgs(prompt.value.prompt, platform);
  if (!args.ok) return args;
  const resolved = await resolveClaude(env, platform);
  if (!resolved.ok) return { ok: false, status: 503, error: resolved.reason };
  // The one option: Axio's hooks-only settings file in its data home (Build activity).
  // It holds no permission setting; the prompt stays the last, single argument.
  const launch = launchOf(resolved.executable, settingsPath ? ['--settings', settingsPath, ...args.value] : args.value);
  return { ok: true, value: { file: launch.file, args: launch.args, name: BUILD_TITLE } };
}
