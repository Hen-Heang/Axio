// Axio build-activity relay: records one Claude Code hook event, never blocks, never prints.
// Written by Axio into its data home; see lib/server/activity.ts. Exits 0 with no output.
import { appendFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

const MAX_EVENTS = 1048576;
const MAX_FILE = 524288;
const MAX_STORE = 104857600;
const CAPTURED = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
const TURN_EVENTS = new Set(['UserPromptSubmit', 'Stop', 'StopFailure', 'Interrupt']);
const SECRET = /(^|\/)(\.env(\..*)?|\.npmrc|\.netrc|\.pypirc|id_rsa[^/]*|id_ed25519[^/]*|credentials[^/]*|[^/]*\.(pem|key|p12|pfx|jks|keystore))$|(^|\/)(secrets?|\.ssh|\.aws|\.gnupg)\//i;
const ID = /^[A-Za-z0-9_.:-]{1,100}$/;
const NAME = /^[A-Za-z0-9_.:-]{1,60}$/;
const pick = (value, pattern) => (typeof value === 'string' && pattern.test(value) ? value : undefined);

const activityFile = process.env.AXIO_ACTIVITY_FILE || '';
const checkpointDir = process.env.AXIO_CHECKPOINT_DIR || '';
const projectRoot = process.env.AXIO_PROJECT_ROOT || '';
const terminalId = pick(process.env.AXIO_TERMINAL_ID, /^term-[0-9a-f]{12}$/);

function sizeOf(path) { try { return statSync(path).size; } catch { return 0; } }

function storeUsage(blobs) {
  let total = 0;
  try { for (const name of readdirSync(blobs)) total += sizeOf(join(blobs, name)); } catch {}
  return total;
}

function branchOf(root) {
  try {
    const head = readFileSync(join(root, '.git', 'HEAD'), 'utf8').trim();
    const match = /^ref: refs\/heads\/(.{1,200})$/.exec(head);
    return match ? match[1] : 'detached';
  } catch { return undefined; }
}

// One file's state, copied by content into the store: never a link, never outside the
// project, never a secret, .git, a binary or a large file (those are recorded as such).
function capture(target) {
  if (typeof target !== 'string' || !target) return { note: 'no-path' };
  const root = resolve(projectRoot);
  const absolute = resolve(root, target);
  const rel = relative(root, absolute);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return { note: 'outside' };
  const path = rel.split(sep).join('/');
  if (path.length > 500) return { note: 'outside' };
  if (/(^|\/)\.git(\/|$)/.test(path) || SECRET.test(path)) return { path, note: 'excluded' };
  let info;
  try { info = lstatSync(absolute); } catch { return { path, hash: null }; }
  if (info.isSymbolicLink() || !info.isFile()) return { path, note: 'not-a-file' };
  try {
    const realRoot = realpathSync(root);
    const realRel = relative(realRoot, realpathSync(absolute));
    if (realRel.startsWith('..') || isAbsolute(realRel)) return { path, note: 'outside' };
  } catch { return { path, note: 'unreadable' }; }
  if (info.size > MAX_FILE) return { path, note: 'too-large' };
  let content;
  try { content = readFileSync(absolute); } catch { return { path, note: 'unreadable' }; }
  if (content.includes(0)) return { path, note: 'binary' };
  const hash = createHash('sha256').update(content).digest('hex');
  const blobs = join(checkpointDir, 'blobs');
  const blob = join(blobs, hash);
  if (!existsSync(blob)) {
    if (storeUsage(blobs) + content.length > MAX_STORE) return { path, note: 'storage-full' };
    mkdirSync(blobs, { recursive: true, mode: 0o700 });
    writeFileSync(blob, content, { mode: 0o600 });
  }
  return { path, hash };
}

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { if (input.length < 4000000) input += chunk; });
process.stdin.on('end', () => {
  try {
    const data = JSON.parse(input);
    const event = pick(data.hook_event_name, /^[A-Za-z]{1,40}$/);
    if (!event) process.exit(0);
    const at = Date.now();
    const sessionId = pick(data.session_id, ID);
    const promptId = pick(data.prompt_id, ID);
    const tool = pick(data.tool_name, NAME);
    if (/[\\/]activity[\\/]term-[0-9a-f]{12}\.jsonl$/.test(activityFile) && sizeOf(activityFile) <= MAX_EVENTS) {
      const kind = pick(data.notification_type, NAME) ?? pick(data.type, NAME);
      appendFileSync(activityFile, JSON.stringify({ at, event, sessionId, promptId, tool, kind }) + '\n');
    }
    // Checkpoints: the turn's boundaries, each edited file before and after, and shell use.
    if (checkpointDir && projectRoot && terminalId && /[\\/]checkpoints[\\/][A-Za-z0-9_.-]{1,100}$/.test(checkpointDir)) {
      const log = join(checkpointDir, 'log.jsonl');
      let line = null;
      if (TURN_EVENTS.has(event)) {
        line = { at, event, terminalId, sessionId, promptId, ...(event === 'UserPromptSubmit' ? { branch: branchOf(projectRoot) } : {}) };
      } else if ((event === 'PreToolUse' || event === 'PostToolUse') && tool && CAPTURED.has(tool)) {
        const target = data.tool_input && (data.tool_input.file_path ?? data.tool_input.notebook_path);
        line = { at, event, terminalId, sessionId, promptId, tool, ...capture(target) };
      } else if (event === 'PreToolUse' && tool === 'Bash') {
        line = { at, event, terminalId, sessionId, promptId, tool };
      }
      if (line && sizeOf(log) <= MAX_EVENTS * 8) {
        mkdirSync(checkpointDir, { recursive: true, mode: 0o700 });
        appendFileSync(log, JSON.stringify(line) + '\n');
      }
    }
  } catch {}
  process.exit(0);
});
