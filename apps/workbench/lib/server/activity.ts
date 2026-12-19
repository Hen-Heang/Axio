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
export const RELAY_SOURCE: string = "// Axio build-activity relay: records one Claude Code hook event, never blocks, never prints.\n// Written by Axio into its data home; see lib/server/activity.ts. Exits 0 with no output.\nimport { appendFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';\nimport { createHash } from 'node:crypto';\nimport { isAbsolute, join, relative, resolve, sep } from 'node:path';\n\nconst MAX_EVENTS = 1048576;\nconst MAX_FILE = 524288;\nconst MAX_STORE = 104857600;\nconst CAPTURED = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);\nconst TURN_EVENTS = new Set(['UserPromptSubmit', 'Stop', 'StopFailure', 'Interrupt']);\nconst SECRET = /(^|\\/)(\\.env(\\..*)?|\\.npmrc|\\.netrc|\\.pypirc|id_rsa[^/]*|id_ed25519[^/]*|credentials[^/]*|[^/]*\\.(pem|key|p12|pfx|jks|keystore))$|(^|\\/)(secrets?|\\.ssh|\\.aws|\\.gnupg)\\//i;\nconst ID = /^[A-Za-z0-9_.:-]{1,100}$/;\nconst NAME = /^[A-Za-z0-9_.:-]{1,60}$/;\nconst pick = (value, pattern) => (typeof value === 'string' && pattern.test(value) ? value : undefined);\n\nconst activityFile = process.env.AXIO_ACTIVITY_FILE || '';\nconst checkpointDir = process.env.AXIO_CHECKPOINT_DIR || '';\nconst projectRoot = process.env.AXIO_PROJECT_ROOT || '';\nconst terminalId = pick(process.env.AXIO_TERMINAL_ID, /^term-[0-9a-f]{12}$/);\n\nfunction sizeOf(path) { try { return statSync(path).size; } catch { return 0; } }\n\nfunction storeUsage(blobs) {\n  let total = 0;\n  try { for (const name of readdirSync(blobs)) total += sizeOf(join(blobs, name)); } catch {}\n  return total;\n}\n\nfunction branchOf(root) {\n  try {\n    const head = readFileSync(join(root, '.git', 'HEAD'), 'utf8').trim();\n    const match = /^ref: refs\\/heads\\/(.{1,200})$/.exec(head);\n    return match ? match[1] : 'detached';\n  } catch { return undefined; }\n}\n\n// One file's state, copied by content into the store: never a link, never outside the\n// project, never a secret, .git, a binary or a large file (those are recorded as such).\nfunction capture(target) {\n  if (typeof target !== 'string' || !target) return { note: 'no-path' };\n  const root = resolve(projectRoot);\n  const absolute = resolve(root, target);\n  const rel = relative(root, absolute);\n  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return { note: 'outside' };\n  const path = rel.split(sep).join('/');\n  if (path.length > 500) return { note: 'outside' };\n  if (/(^|\\/)\\.git(\\/|$)/.test(path) || SECRET.test(path)) return { path, note: 'excluded' };\n  let info;\n  try { info = lstatSync(absolute); } catch { return { path, hash: null }; }\n  if (info.isSymbolicLink() || !info.isFile()) return { path, note: 'not-a-file' };\n  try {\n    const realRoot = realpathSync(root);\n    const realRel = relative(realRoot, realpathSync(absolute));\n    if (realRel.startsWith('..') || isAbsolute(realRel)) return { path, note: 'outside' };\n  } catch { return { path, note: 'unreadable' }; }\n  if (info.size > MAX_FILE) return { path, note: 'too-large' };\n  let content;\n  try { content = readFileSync(absolute); } catch { return { path, note: 'unreadable' }; }\n  if (content.includes(0)) return { path, note: 'binary' };\n  const hash = createHash('sha256').update(content).digest('hex');\n  const blobs = join(checkpointDir, 'blobs');\n  const blob = join(blobs, hash);\n  if (!existsSync(blob)) {\n    if (storeUsage(blobs) + content.length > MAX_STORE) return { path, note: 'storage-full' };\n    mkdirSync(blobs, { recursive: true, mode: 0o700 });\n    writeFileSync(blob, content, { mode: 0o600 });\n  }\n  return { path, hash };\n}\n\nlet input = '';\nprocess.stdin.setEncoding('utf8');\nprocess.stdin.on('data', chunk => { if (input.length < 4000000) input += chunk; });\nprocess.stdin.on('end', () => {\n  try {\n    const data = JSON.parse(input);\n    const event = pick(data.hook_event_name, /^[A-Za-z]{1,40}$/);\n    if (!event) process.exit(0);\n    const at = Date.now();\n    const sessionId = pick(data.session_id, ID);\n    const promptId = pick(data.prompt_id, ID);\n    const tool = pick(data.tool_name, NAME);\n    if (/[\\\\/]activity[\\\\/]term-[0-9a-f]{12}\\.jsonl$/.test(activityFile) && sizeOf(activityFile) <= MAX_EVENTS) {\n      const kind = pick(data.notification_type, NAME) ?? pick(data.type, NAME);\n      appendFileSync(activityFile, JSON.stringify({ at, event, sessionId, promptId, tool, kind }) + '\\n');\n    }\n    // Checkpoints: the turn's boundaries, each edited file before and after, and shell use.\n    if (checkpointDir && projectRoot && terminalId && /[\\\\/]checkpoints[\\\\/][A-Za-z0-9_.-]{1,100}$/.test(checkpointDir)) {\n      const log = join(checkpointDir, 'log.jsonl');\n      let line = null;\n      if (TURN_EVENTS.has(event)) {\n        line = { at, event, terminalId, sessionId, promptId, ...(event === 'UserPromptSubmit' ? { branch: branchOf(projectRoot) } : {}) };\n      } else if ((event === 'PreToolUse' || event === 'PostToolUse') && tool && CAPTURED.has(tool)) {\n        const target = data.tool_input && (data.tool_input.file_path ?? data.tool_input.notebook_path);\n        line = { at, event, terminalId, sessionId, promptId, tool, ...capture(target) };\n      } else if (event === 'PreToolUse' && tool === 'Bash') {\n        line = { at, event, terminalId, sessionId, promptId, tool };\n      }\n      if (line && sizeOf(log) <= MAX_EVENTS * 8) {\n        mkdirSync(checkpointDir, { recursive: true, mode: 0o700 });\n        appendFileSync(log, JSON.stringify(line) + '\\n');\n      }\n    }\n  } catch {}\n  process.exit(0);\n});\n";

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
