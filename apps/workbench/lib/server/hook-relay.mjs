// Axio build-activity relay: records one Claude Code hook event, never blocks, never prints.
// Written by Axio into its data home; see lib/server/activity.ts. Exits 0 with no output.
import { appendFileSync, statSync } from 'node:fs';

const MAX_EVENTS = 1048576;
const ID = /^[A-Za-z0-9_.:-]{1,100}$/;
const NAME = /^[A-Za-z0-9_.:-]{1,60}$/;
const pick = (value, pattern) => (typeof value === 'string' && pattern.test(value) ? value : undefined);

const activityFile = process.env.AXIO_ACTIVITY_FILE || '';

function sizeOf(path) { try { return statSync(path).size; } catch { return 0; } }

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
  } catch {}
  process.exit(0);
});
