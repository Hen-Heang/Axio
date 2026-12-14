import { execFile } from 'node:child_process';
import { access, constants, realpath, stat } from 'node:fs/promises';
import { delimiter, extname, isAbsolute, join } from 'node:path';
import { RESULT_OUTPUT_SCHEMA } from '@ax-harness/core';
import type { SessionEvent } from '@ax-harness/core';

/**
 * Claude Code, run as the person's own installed, unmodified `claude` program on
 * their own login.
 *
 * Only documented non-interactive options are used: `-p` with `stream-json`
 * output, `--resume` to continue a conversation, `--permission-mode plan` so the
 * client may read the project but not change it, and `--json-schema` for the
 * structured summary. The workbench never reads Claude Code's credential or
 * transcript files; what it records is what the program prints on standard output.
 *
 * Arguments are a fixed vector built here. Nothing from a request reaches it except
 * a conversation id that has matched a strict pattern; the prompt goes to stdin.
 */

export type Executable = { file: string; viaNode: boolean };
export type Resolution = { ok: true; executable: Executable } | { ok: false; reason: string };

const NPM_SHIM_TARGET = ['node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'];

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

/**
 * Finds the `claude` program on PATH.
 *
 * On Windows an npm installation puts a `claude.cmd` batch shim on PATH, which can
 * only run under cmd.exe. Rather than hand a command line to cmd.exe, the shim's
 * target — the `claude.exe` beside it in the npm prefix — is started directly.
 *
 * Browser tests substitute a script that replays recorded output. That override is
 * honoured only when the process is marked as a test run.
 */
export async function resolveClaude(
  env: Readonly<Record<string, string | undefined>> = process.env,
  platform: NodeJS.Platform = process.platform,
): Promise<Resolution> {
  const override = env['AX_WORKBENCH_CLAUDE_BIN'];
  if (override && env['AX_WORKBENCH_TEST'] === '1') {
    if (!isAbsolute(override) || !(await isFile(override))) return { ok: false, reason: 'The test client does not exist.' };
    return { ok: true, executable: { file: override, viaNode: ['.js', '.mjs'].includes(extname(override)) } };
  }

  const directories = (env['PATH'] ?? env['Path'] ?? '').split(delimiter).filter(dir => dir && isAbsolute(dir));
  let shimOnly = false;
  for (const dir of directories) {
    if (platform === 'win32') {
      const exe = join(dir, 'claude.exe');
      if (await isFile(exe)) return { ok: true, executable: { file: await realpath(exe), viaNode: false } };
      if (await isFile(join(dir, 'claude.cmd'))) {
        const target = join(dir, ...NPM_SHIM_TARGET);
        if (await isFile(target)) return { ok: true, executable: { file: await realpath(target), viaNode: false } };
        shimOnly = true;
      }
    } else {
      const file = join(dir, 'claude');
      try {
        await access(file, constants.X_OK);
        if (await isFile(file)) return { ok: true, executable: { file: await realpath(file), viaNode: false } };
      } catch {
        // not here
      }
    }
  }
  return {
    ok: false,
    reason: shimOnly
      ? 'Found claude.cmd on PATH but not the claude.exe it starts. Axio does not run AI clients through cmd.exe.'
      : 'Claude Code was not found on PATH. Install it and sign in with `claude` in a terminal first.',
  };
}

/** How to start an executable: scripts (tests only) run under this Node. */
export function launchOf(executable: Executable, args: readonly string[]): { file: string; args: string[] } {
  return executable.viaNode
    ? { file: process.execPath, args: [executable.file, ...args] }
    : { file: executable.file, args: [...args] };
}

export type Detection = { available: true; version: string; file: string } | { available: false; reason: string };

let cached: { at: number; value: Detection } | undefined;

/** Resolves the program and asks it for its version. Cached for a minute. */
export async function detectClaude(env: Readonly<Record<string, string | undefined>> = process.env, fresh = false): Promise<Detection> {
  if (!fresh && cached && Date.now() - cached.at < 60_000) return cached.value;
  const resolution = await resolveClaude(env);
  let value: Detection;
  if (!resolution.ok) {
    value = { available: false, reason: resolution.reason };
  } else {
    const launch = launchOf(resolution.executable, ['--version']);
    value = await new Promise<Detection>(resolve => {
      execFile(launch.file, launch.args, { timeout: 10_000, windowsHide: true, maxBuffer: 64 * 1024 }, (error, stdout) => {
        const version = /\d+\.\d+\.\d+/.exec(String(stdout))?.[0];
        if (error || !version) resolve({ available: false, reason: 'Claude Code is installed but did not report its version.' });
        else resolve({ available: true, version, file: resolution.executable.file });
      });
    });
  }
  cached = { at: Date.now(), value };
  return value;
}

const CONVERSATION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{7,127}$/;

export interface ClaudeTurn {
  /** The conversation to continue, from an earlier turn's init event. */
  resume: string | null;
  /** Ask for the structured result instead of a free reply. */
  structured: boolean;
}

/** Flags that must never appear, whatever changes later. Checked by the tests. */
export const FORBIDDEN_FLAGS = ['--bare', '--dangerously-skip-permissions', '--allow-dangerously-skip-permissions', 'bypassPermissions', 'acceptEdits', '--add-dir', '--mcp-config'];

/**
 * The only built-in tools a read-only session has. Plan mode alone is not enough: a
 * live run showed it running `npm test` through Bash (approved by the person's own
 * allow rules) and writing its plan file under ~/.claude/plans. With `--tools` the
 * other built-ins do not exist in the session, whatever the person's settings allow.
 */
export const READ_ONLY_TOOLS = 'Read,Grep,Glob';

export function claudeArgs(turn: ClaudeTurn): string[] {
  const args = [
    '-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
    '--permission-mode', 'plan',
    '--tools', READ_ONLY_TOOLS,
    // No --mcp-config, so no MCP server is loaded: a person's MCP tools can write to
    // other services, and their allow rules could approve them.
    '--strict-mcp-config',
  ];
  if (turn.resume !== null) {
    if (!CONVERSATION_ID.test(turn.resume)) throw new Error('Refusing to resume a conversation with an unexpected identifier.');
    args.push('--resume', turn.resume);
  }
  if (turn.structured) args.push('--json-schema', JSON.stringify(RESULT_OUTPUT_SCHEMA));
  return args;
}

// ── Output parsing ───────────────────────────────────────────────────────────

const SUMMARY = 300;

function clip(text: string, length = SUMMARY): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > length ? `${flat.slice(0, length - 1)}…` : flat;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function str(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** A one-line description of a tool call, from the input fields that identify it. */
function describeInput(input: unknown): string {
  const fields = record(input);
  if (!fields) return '';
  for (const key of ['file_path', 'path', 'pattern', 'command', 'url', 'query', 'description', 'prompt']) {
    const value = str(fields[key]);
    if (value) return clip(value, 160);
  }
  return '';
}

function contentText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map(part => str(record(part)?.['text']) ?? '').filter(Boolean).join('\n');
  }
  return '';
}

/**
 * Turns one line of `stream-json` output into session events.
 *
 * Unknown shapes are not errors: they become `other` events and stay in the raw log,
 * so a newer client that prints something new is shown honestly rather than
 * breaking the page.
 */
export function parseClaudeLine(line: string, turn: number): SessionEvent[] {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return [{ kind: 'notice', turn, level: 'warning', text: `Unparsed output: ${clip(line, 200)}` }];
  }
  const event = record(value);
  const type = str(event?.['type']);
  if (!event || !type) return [{ kind: 'other', turn, type: 'unknown' }];

  if (type === 'system') {
    const subtype = str(event['subtype']);
    if (subtype === 'init') {
      return [{ kind: 'started', turn, providerSessionId: str(event['session_id']), model: str(event['model']) }];
    }
    if (subtype === 'api_retry') {
      return [{ kind: 'notice', turn, level: 'warning', text: `Claude Code is retrying a request${num(event['attempt']) ? ` (attempt ${num(event['attempt'])})` : ''}.` }];
    }
    return [{ kind: 'other', turn, type: `system/${subtype ?? '?'}` }];
  }

  if (type === 'stream_event') {
    const inner = record(event['event']);
    const delta = record(inner?.['delta']);
    if (str(inner?.['type']) === 'content_block_delta' && str(delta?.['type']) === 'text_delta') {
      const text = str(delta?.['text']);
      return text ? [{ kind: 'text-delta', turn, text }] : [];
    }
    return [];
  }

  if (type === 'assistant' || type === 'user') {
    const content = record(event['message'])?.['content'];
    if (!Array.isArray(content)) return type === 'user' ? [] : [{ kind: 'other', turn, type }];
    const events: SessionEvent[] = [];
    for (const block of content) {
      const part = record(block);
      const kind = str(part?.['type']);
      if (!part || !kind) continue;
      if (kind === 'text' && type === 'assistant') {
        const text = str(part['text']);
        if (text && text.trim()) events.push({ kind: 'assistant-text', turn, text });
      } else if (kind === 'tool_use') {
        events.push({ kind: 'tool-use', turn, id: str(part['id']) ?? '', name: str(part['name']) ?? 'tool', summary: describeInput(part['input']) });
      } else if (kind === 'tool_result') {
        events.push({
          kind: 'tool-result', turn, toolUseId: str(part['tool_use_id']) ?? '', isError: part['is_error'] === true,
          summary: clip(contentText(part['content'])),
        });
      }
    }
    return events;
  }

  if (type === 'result') {
    const events: SessionEvent[] = [];
    const denials = Array.isArray(event['permission_denials']) ? event['permission_denials'] : [];
    for (const denial of denials) {
      const entry = record(denial);
      events.push({ kind: 'permission-denied', turn, tool: str(entry?.['tool_name']) ?? 'tool', summary: describeInput(entry?.['tool_input']) });
    }
    events.push({
      kind: 'result',
      turn,
      isError: event['is_error'] === true || (str(event['subtype']) ?? 'success') !== 'success',
      text: str(event['result']) ?? '',
      durationMs: num(event['duration_ms']),
      costUsd: num(event['total_cost_usd']),
      structured: event['structured_output'] ?? null,
    });
    return events;
  }

  return [{ kind: 'other', turn, type }];
}

/** Lines that only carry partial text are shown live but not kept in the log. */
export function isTransientLine(line: string): boolean {
  return line.startsWith('{"type":"stream_event"');
}
