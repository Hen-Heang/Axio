#!/usr/bin/env node
// A stand-in for the `claude` program, used only by tests.
//
// It prints `stream-json` lines in the shape Claude Code documents, so the workbench's
// process handling, parsing and session records can be tested without a real model or
// anyone's subscription. Behaviour is chosen by markers in the prompt:
//
//   FAKE:FAIL      the client reports an error result and exits 1
//   FAKE:NOLOGIN   prints only to stderr and exits 1, as an unauthenticated client would
//   FAKE:SLOW      starts, streams a little, then waits a minute (for stop tests)
//   FAKE:DENY      reports a denied tool call
//   FAKE:BADRESULT structured output with the wrong shape
//   FAKE:GONE      with --resume: the conversation no longer exists, printed the way
//                  Claude Code 2.1 prints it (resume_target_not_found)
//   FAKE:ACTIVITY  synthetic tool activity: a read and a search that succeed, a read
//                  that fails, a search left running for a few seconds, then a denied
//                  edit. Every path and value is made up for tests.
//
// It refuses to run, loudly, if it is given a flag the workbench must never pass.
// When AX_FAKE_CLAUDE_LOG is set, each invocation's arguments and prompt are appended
// there as one JSON line, so tests can assert what was actually sent.
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';

const COUNTER_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Counter</title>
<style>
  body { font-family: system-ui, sans-serif; display: grid; place-items: center; min-height: 100vh; margin: 0; }
  output { font-size: 4rem; display: block; text-align: center; }
  button { font-size: 1.5rem; padding: 0.5rem 1.5rem; color: #fff; background: #2563eb; border: 0; border-radius: 0.5rem; }
</style>
</head>
<body>
<main>
  <output id="count" aria-live="polite">0</output>
  <button id="inc" type="button">+1</button>
</main>
<script>
  let count = 0;
  const output = document.getElementById('count');
  document.getElementById('inc').addEventListener('click', () => { count += 1; output.textContent = String(count); });
</script>
</body>
</html>
`;

const TOGGLE_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Toggle</title>
<style>
  body { font-family: system-ui, sans-serif; display: grid; place-items: center; min-height: 100vh; margin: 0; background: #fff; color: #111; }
  body.dark { background: #111; color: #eee; }
  button { font-size: 1.5rem; padding: 0.5rem 1.5rem; color: #fff; background: #2563eb; border: 0; border-radius: 0.5rem; }
</style>
</head>
<body>
<button id="toggle" type="button" aria-pressed="false">OFF</button>
<button id="theme" type="button">Theme</button>
<script>
  const button = document.getElementById('toggle');
  const show = on => { button.setAttribute('aria-pressed', String(on)); button.textContent = on ? 'ON' : 'OFF'; };
  show(localStorage.getItem('toggle') === 'on');
  if (localStorage.getItem('theme') === 'dark') document.body.classList.add('dark');
  button.addEventListener('click', () => {
    const on = button.getAttribute('aria-pressed') !== 'true';
    localStorage.setItem('toggle', on ? 'on' : 'off');
    show(on);
  });
  document.getElementById('theme').addEventListener('click', () => {
    const dark = document.body.classList.toggle('dark');
    localStorage.setItem('theme', dark ? 'dark' : 'light');
  });
  const reset = document.getElementById('reset');
  if (reset) reset.addEventListener('click', () => { localStorage.setItem('toggle', 'off'); show(false); });
</script>
</body>
</html>
`;

const args = process.argv.slice(2);
const FORBIDDEN = ['--bare', '--dangerously-skip-permissions', '--allow-dangerously-skip-permissions', 'bypassPermissions', 'acceptEdits'];

if (args.includes('--version')) {
  process.stdout.write('9.9.9 (Fake Claude Code)\n');
  process.exit(0);
}

const bad = args.find(arg => FORBIDDEN.includes(arg));
if (bad) {
  process.stderr.write(`fake-claude: forbidden flag ${bad}\n`);
  process.exit(3);
}
// Interactive mode, as the build terminal starts it: exactly one argument, the prompt,
// and no option at all. It shows what it received (never the whole prompt), then
// answers each typed line, as the real client waits for the person.
// With Axio's Build activity it also receives `--settings <file>` first: a hooks-only
// settings file. Like Claude Code, the fake then runs those hooks (exec form, JSON on
// stdin) at each lifecycle step, so tests drive Axio's real relay and state.
const interactive = (args.length === 1 && !args[0].startsWith('-'))
  || (args.length === 3 && args[0] === '--settings' && !args[2].startsWith('-'));
if (interactive) {
  const prompt = args.at(-1);
  const settingsFile = args.length === 3 ? args[1] : null;
  let hooks = {};
  if (settingsFile) {
    const settings = JSON.parse(readFileSync(settingsFile, 'utf8'));
    const keys = Object.keys(settings);
    if (keys.length !== 1 || keys[0] !== 'hooks') { process.stderr.write('fake-claude: settings must hold hooks only\n'); process.exit(3); }
    hooks = settings.hooks;
  }
  const sessionId = `fake-session-${process.pid}`;
  let promptNumber = 0;
  let promptId = null;
  const hook = (event, extra = {}) => {
    for (const group of hooks[event] ?? []) {
      for (const handler of group.hooks ?? []) {
        if (handler.type !== 'command' || !Array.isArray(handler.args)) continue;
        spawnSync(handler.command, handler.args, { input: JSON.stringify({ hook_event_name: event, session_id: sessionId, prompt_id: promptId, cwd: process.cwd(), ...extra }), stdio: ['pipe', 'ignore', 'ignore'], env: process.env });
      }
    }
  };
  const submit = () => { promptNumber += 1; promptId = `fake-prompt-${promptNumber}`; hook('UserPromptSubmit', { prompt: '(not recorded)' }); };
  if (process.env.AX_FAKE_CLAUDE_LOG) {
    appendFileSync(process.env.AX_FAKE_CLAUDE_LOG, `${JSON.stringify({ args, interactive: true, cwd: process.cwd(), env: { ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY ?? null, AX_WORKBENCH_TOKEN: process.env.AX_WORKBENCH_TOKEN ?? null } })}\n`);
  }
  const firstLine = prompt.split('\n')[0].slice(0, 120);
  process.stdout.write(`FAKE-CLAUDE interactive args=1 settings=${settingsFile ? 'hooks' : 'none'} cwd=${process.cwd()} token=${process.env.AX_WORKBENCH_TOKEN ? 'present' : 'absent'} key=${process.env.ANTHROPIC_API_KEY ? 'present' : 'absent'}\r\n`);
  process.stdout.write(`prompt: ${firstLine}\r\n`);
  process.stdout.write(`task line: ${prompt.split('\n').find(line => line.startsWith('Task: ')) ?? '(none)'}\r\n`);
  // Simulated edits only where a test asks for them (the browser tests set this).
  const edits = process.env.AX_FAKE_CLAUDE_EDITS === '1';
  const page = /toggle/i.test(prompt) ? TOGGLE_PAGE : COUNTER_PAGE;
  hook('SessionStart', { source: 'startup' });
  submit();
  let pending = null;
  if (edits) {
    pending = 'create';
    hook('PreToolUse', { tool_name: 'Write', tool_input: { file_path: 'index.html' } });
    hook('PermissionRequest', { tool_name: 'Write' });
    hook('Notification', { notification_type: 'permission_prompt' });
  } else {
    hook('Stop');
  }
  process.stdout.write('Do you want to make this edit? (asks before each edit)\r\n> ');
  let buffer = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => {
    buffer += chunk;
    let end;
    while ((end = buffer.search(/\r|\n/)) !== -1) {
      // A pasted block arrives between bracketed-paste markers; the fake reads it as one line.
      const line = buffer.slice(0, end).replace(/\x1b\[20[01]~/g, '').trim();
      buffer = buffer.slice(end + 1);
      if (!line) continue;
      if (line === '/exit') { hook('SessionEnd', { reason: 'prompt_input_exit' }); process.exit(0); }
      // A simulated approved edit: "yes" answers the question on screen, as the person
      // would. The first writes the page; after "restyle", the next "yes" changes its
      // button colour. Only in the test folder.
      if (line === 'yes' && pending === 'create') {
        writeFileSync('index.html', page);
        pending = null;
        hook('PostToolUse', { tool_name: 'Write', tool_input: { file_path: 'index.html' } });
        hook('Stop');
        process.stdout.write('\r\nWrote index.html\r\nDone. Anything else?\r\n> ');
        continue;
      }
      if (edits && (line === 'restyle' || /green/i.test(line))) {
        submit();
        pending = /reset/i.test(line) ? 'green-reset' : 'restyle';
        hook('PreToolUse', { tool_name: 'Edit', tool_input: { file_path: 'index.html' } });
        hook('PermissionRequest', { tool_name: 'Edit' });
        process.stdout.write('\r\nDo you want to make this edit to index.html? (yes/no)\r\n> ');
        continue;
      }
      if (line === 'yes' && (pending === 'restyle' || pending === 'green-reset')) {
        let next = readFileSync('index.html', 'utf8').replace('background: #2563eb', 'background: #16a34a');
        if (pending === 'green-reset') next = next.replace('</button>\n', '</button>\n<button id="reset" type="button">Reset</button>\n');
        writeFileSync('index.html', next);
        pending = null;
        hook('PostToolUse', { tool_name: 'Edit', tool_input: { file_path: 'index.html' } });
        hook('Stop');
        process.stdout.write('\r\nUpdated index.html\r\n> ');
        continue;
      }
      submit();
      hook('Stop');
      process.stdout.write(`\r\nfake-claude heard: ${line}\r\n> `);
    }
  });
} else {
if (args.includes('--permission-mode') === false || args[args.indexOf('--permission-mode') + 1] !== 'plan') {
  process.stderr.write('fake-claude: expected --permission-mode plan\n');
  process.exit(3);
}
if (args[args.indexOf('--tools') + 1] !== 'Read,Grep,Glob' || !args.includes('--strict-mcp-config') || args.includes('--mcp-config')) {
  process.stderr.write('fake-claude: expected only read-only tools and no MCP servers\n');
  process.exit(3);
}

let prompt = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) prompt += chunk;

if (process.env.AX_FAKE_CLAUDE_LOG) {
  appendFileSync(process.env.AX_FAKE_CLAUDE_LOG, `${JSON.stringify({ args, prompt, cwd: process.cwd(), env: { ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY ?? null, AX_WORKBENCH_TOKEN: process.env.AX_WORKBENCH_TOKEN ?? null } })}\n`);
}

const resumeAt = args.indexOf('--resume');
const sessionId = resumeAt === -1 ? '0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0' : args[resumeAt + 1];
const structured = args.includes('--json-schema');
const line = value => process.stdout.write(`${JSON.stringify(value)}\n`);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

if (prompt.includes('FAKE:GONE') && resumeAt !== -1) {
  line({ type: 'result', subtype: 'error_during_execution', is_error: true, num_turns: 0, session_id: sessionId, total_cost_usd: 0, errors: [`No conversation found with session ID: ${sessionId}`], startup_failure_reason: 'resume_target_not_found' });
  process.stderr.write(`No conversation found with session ID: ${sessionId}\n`);
  process.exit(1);
}

if (prompt.includes('FAKE:NOLOGIN')) {
  process.stderr.write('Invalid API key · Please run /login\n');
  process.exit(1);
}

line({ type: 'system', subtype: 'init', session_id: sessionId, model: 'fake-model', cwd: process.cwd(), tools: ['Read', 'Grep', 'Glob'] });

if (structured) {
  const output = prompt.includes('FAKE:BADRESULT') || process.env.AX_FAKE_CLAUDE_BADRESULT === '1'
    ? { goal: 'x', status: 'finished' }
    : {
        goal: 'Add order cancellation',
        status: 'partial',
        completed: ['Read src/order-service.ts and test/orders.test.ts'],
        changedFiles: [],
        decisions: ['Refunds are out of scope'],
        blockers: [],
        failedAttempts: [],
        nextSteps: ['Add cancel() with a state guard', 'Add tests for each state'],
        validation: ['Nothing was run; this session was read-only'],
        proposedChecks: ['PENDING and PAID orders can be cancelled', 'SHIPPED orders cannot be cancelled', 'Cancelling twice fails with a clear error'],
      };
  line({ type: 'result', subtype: 'success', is_error: false, result: '', session_id: sessionId, duration_ms: 1200, total_cost_usd: 0, num_turns: 1, structured_output: output });
  process.exit(0);
}

if (prompt.includes('FAKE:ACTIVITY')) {
  const toolUse = (id, name, input) => line({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] }, session_id: sessionId });
  const result = (id, content, isError) => line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error: isError }] }, session_id: sessionId });
  line({ type: 'assistant', message: { content: [{ type: 'text', text: 'Looking at the demo invoice module.' }] }, session_id: sessionId });
  toolUse('toolu_a1', 'Read', { file_path: 'demo/invoice/InvoiceService.java' });
  result('toolu_a1', 'class InvoiceService { /* demo */ }', false);
  toolUse('toolu_a2', 'Grep', { pattern: 'cancelInvoice' });
  result('toolu_a2', 'demo/invoice/InvoiceService.java:12', false);
  toolUse('toolu_a3', 'Read', { file_path: 'demo/invoice/Missing.java' });
  result('toolu_a3', 'File does not exist: demo/invoice/Missing.java', true);
  toolUse('toolu_a4', 'Glob', { pattern: 'demo/**/*Test.java' });
  await sleep(Number(process.env.AX_FAKE_CLAUDE_ACTIVITY_MS ?? 5000));
  result('toolu_a4', 'demo/invoice/InvoiceServiceTest.java', false);
  const reply = 'Demo finding: cancelInvoice has no test for an already-paid invoice.';
  line({ type: 'assistant', message: { content: [{ type: 'text', text: reply }] }, session_id: sessionId });
  line({
    type: 'result', subtype: 'success', is_error: false, result: reply, session_id: sessionId, duration_ms: 5400, total_cost_usd: 0, num_turns: 3,
    permission_denials: [{ tool_name: 'Edit', tool_use_id: 'toolu_a5', tool_input: { file_path: 'demo/invoice/InvoiceService.java' } }],
  });
  process.exit(0);
}

line({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Reading the order ' } }, session_id: sessionId });
line({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'service first.' } }, session_id: sessionId });
line({ type: 'assistant', message: { content: [
  { type: 'text', text: 'Reading the order service first.' },
  { type: 'tool_use', id: 'toolu_1', name: 'Read', input: { file_path: 'src/order-service.ts' } },
] }, session_id: sessionId });
line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'export class OrderService { … }', is_error: false }] }, session_id: sessionId });

if (prompt.includes('FAKE:SLOW')) {
  await sleep(60_000);
}

if (prompt.includes('FAKE:FAIL')) {
  line({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'Fake failure while investigating.', session_id: sessionId, duration_ms: 900 });
  process.exit(1);
}

const reply = prompt.includes('Refunds')
  ? 'Understood: refunds stay out of scope. The plan keeps cancel() limited to PENDING and PAID.'
  : 'OrderService has PENDING → PAID → SHIPPED. A cancel() needs a guard for SHIPPED and for an order that is already cancelled.';
line({ type: 'assistant', message: { content: [{ type: 'text', text: reply }] }, session_id: sessionId });
line({
  type: 'result', subtype: 'success', is_error: false, result: reply, session_id: sessionId, duration_ms: 1500, total_cost_usd: 0, num_turns: 2,
  permission_denials: prompt.includes('FAKE:DENY') ? [{ tool_name: 'Edit', tool_use_id: 'toolu_9', tool_input: { file_path: 'src/order-service.ts' } }] : [],
});
}
