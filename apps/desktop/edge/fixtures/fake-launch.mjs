// Test stand-in for apps/workbench/scripts/launch.mjs: prints the unlock line the
// real launcher prints, answers /unlock in Axio's words, checks the access cookie,
// reports FAKE_TERMINALS running terminals, and keeps one child process (as a
// terminal would) so process-tree cleanup can be checked. Synthetic only.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';

const port = Number(process.env.AX_WORKBENCH_PORT);
const token = randomBytes(32).toString('hex');
const terminals = Number(process.env.FAKE_TERMINALS ?? 0);
const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true });
if (process.env.FAKE_PIDS) writeFileSync(process.env.FAKE_PIDS, JSON.stringify({ launch: process.pid, child: child.pid }));

const cookie = request => Object.fromEntries((request.headers.cookie ?? '').split(/;\s*/).filter(Boolean).map(pair => pair.split('=')));

createServer((request, response) => {
  const url = new URL(request.url, 'http://x');
  const jar = cookie(request);
  if (url.pathname === '/unlock') {
    response.writeHead(403, { 'content-type': 'text/plain' }).end('This link is not valid for the running Axio. Use the link printed when it started.');
    return;
  }
  if (jar.ax_workbench !== token) {
    response.writeHead(403, { 'content-type': 'text/plain' }).end('Open Axio with the link its launcher printed.');
    return;
  }
  if (url.pathname === '/api/terminals') {
    response.writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify({ terminals: jar.axio_mode === 'work' ? Array.from({ length: terminals }, (_, i) => ({ id: `t${i}`, status: 'running' })) : [] }));
    return;
  }
  if (url.pathname === '/api/sessions') {
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ sessions: [] }));
    return;
  }
  response.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><title>Axio</title><h1 id="who">AUTHENTICATED ${jar.axio_mode ?? 'no-mode'}</h1>`);
}).listen(port, '127.0.0.1', () => {
  console.log('Build is up to date.');
  console.log(`\nAxio (start) — open this link to unlock it for this run:\n\n  http://127.0.0.1:${port}/unlock?token=${token}\n`);
});
