import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { HOOK_EVENTS, parseActivityLine, reduceTurn, type ActivityEvent, type TurnView } from '../build-activity';

/*
 * Build activity (AGENTS.md, *Build activity*): Claude Code's own lifecycle hooks tell
 * Axio what a Build terminal's Claude is doing. For each Build terminal Axio writes, in
 * its data home, a settings file that holds hooks only, and passes it with `--settings`.
 * Each hook runs a small relay (this Node, exec form: no shell) that appends one line —
 * the event's name, the time, Claude's session and prompt ids, a tool's name and a
 * notification's kind — to that terminal's events file, then exits 0 with no output, so
 * it never blocks, answers or adds context. No prompt text, tool input or output is kept.
 *
 * Hook entries add to the person's own hooks; nothing in ~/.claude or the project changes.
 * If hooks never fire (trust not yet accepted, hooks disabled, an older Claude Code), the
 * turn is "no signal" and shown as unknown — never as working.
 */

export const MAX_EVENTS_BYTES = 1024 * 1024;
const TERMINAL_ID = /^term-[0-9a-f]{12}$/;

/**
 * The relay, written to the data home. Self-contained: Node built-ins only. Its readable
 * source is kept beside this file as hook-relay.mjs (lib/server/hook-relay.mjs); a unit test
 * checks the two are identical.
 */
export const RELAY_SOURCE: string = "// Axio build-activity relay: records one Claude Code hook event, never blocks, never prints.\n// Written by Axio into its data home; see lib/server/activity.ts. Exits 0 with no output.\nimport { appendFileSync, statSync } from 'node:fs';\n\nconst MAX_EVENTS = 1048576;\nconst ID = /^[A-Za-z0-9_.:-]{1,100}$/;\nconst NAME = /^[A-Za-z0-9_.:-]{1,60}$/;\nconst pick = (value, pattern) => (typeof value === 'string' && pattern.test(value) ? value : undefined);\n\nconst activityFile = process.env.AXIO_ACTIVITY_FILE || '';\n\nfunction sizeOf(path) { try { return statSync(path).size; } catch { return 0; } }\n\nlet input = '';\nprocess.stdin.setEncoding('utf8');\nprocess.stdin.on('data', chunk => { if (input.length < 4000000) input += chunk; });\nprocess.stdin.on('end', () => {\n  try {\n    const data = JSON.parse(input);\n    const event = pick(data.hook_event_name, /^[A-Za-z]{1,40}$/);\n    if (!event) process.exit(0);\n    const at = Date.now();\n    const sessionId = pick(data.session_id, ID);\n    const promptId = pick(data.prompt_id, ID);\n    const tool = pick(data.tool_name, NAME);\n    if (/[\\\\/]activity[\\\\/]term-[0-9a-f]{12}\\.jsonl$/.test(activityFile) && sizeOf(activityFile) <= MAX_EVENTS) {\n      const kind = pick(data.notification_type, NAME) ?? pick(data.type, NAME);\n      appendFileSync(activityFile, JSON.stringify({ at, event, sessionId, promptId, tool, kind }) + '\\n');\n    }\n  } catch {}\n  process.exit(0);\n});\n";

export interface ActivityFiles { settingsPath: string; eventsPath: string }

const dir = (home: string) => join(home, 'activity');

/** The settings Claude Code receives with --settings: hooks only, one relay per event. */
export function activitySettings(node: string, relay: string): { hooks: Record<string, { hooks: { type: 'command'; command: string; args: string[]; timeout: number }[] }[]> } {
  return {
    hooks: Object.fromEntries(HOOK_EVENTS.map(event => [event, [{ hooks: [{ type: 'command' as const, command: node, args: [relay], timeout: 10 }] }]])),
  };
}

export async function prepareActivity(home: string, terminalId: string, node = process.execPath): Promise<ActivityFiles> {
  if (!TERMINAL_ID.test(terminalId)) throw new Error('Not a terminal id.');
  await mkdir(dir(home), { recursive: true, mode: 0o700 });
  const relay = join(dir(home), 'hook-relay.mjs');
  await writeFile(relay, RELAY_SOURCE, { mode: 0o600 });
  const settingsPath = join(dir(home), `${terminalId}.settings.json`);
  const eventsPath = join(dir(home), `${terminalId}.jsonl`);
  await writeFile(settingsPath, `${JSON.stringify(activitySettings(node, relay), null, 2)}\n`, { mode: 0o600 });
  await writeFile(eventsPath, '', { mode: 0o600 });
  return { settingsPath, eventsPath };
}

export async function readActivityEvents(home: string, terminalId: string): Promise<ActivityEvent[]> {
  if (!TERMINAL_ID.test(terminalId)) return [];
  const file = join(dir(home), `${terminalId}.jsonl`);
  try {
    if ((await stat(file)).size > MAX_EVENTS_BYTES * 2) return [];
    const text = await readFile(file, 'utf8');
    const events: ActivityEvent[] = [];
    let seq = 0;
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      seq += 1;
      const parsed = parseActivityLine(line, seq);
      if (parsed) events.push(parsed);
    }
    return events;
  } catch {
    return [];
  }
}

export async function readTurn(home: string, terminalId: string): Promise<TurnView> {
  return reduceTurn(await readActivityEvents(home, terminalId));
}

/** A closed terminal's files go with it. */
export async function forgetActivity(home: string, terminalId: string): Promise<void> {
  if (!TERMINAL_ID.test(terminalId)) return;
  await Promise.all([
    rm(join(dir(home), `${terminalId}.jsonl`), { force: true }),
    rm(join(dir(home), `${terminalId}.settings.json`), { force: true }),
  ]);
}
