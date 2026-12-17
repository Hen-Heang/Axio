// Pieces of the Edge launcher that need no Windows calls, kept apart so they can be
// tested: the secret's handling, the one-time handoff server and the loading page.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';

/** The words Axio's /unlock answers with when no secret is given (proxy.ts). */
export const AXIO_REFUSAL = /not valid for the running (Axio|workbench)/;

/** The secret in the line `launch.mjs` prints, or null. The line itself is never logged. */
export function tokenFrom(line) {
  return /\/unlock\?token=([0-9a-f]{64})\b/.exec(line)?.[1] ?? null;
}

/** Anything that looks like a secret or a handoff code is removed before logging. */
export function redact(text) {
  return String(text)
    .replace(/token=[^\s&"']+/gi, 'token=[removed]')
    .replace(/\b[0-9a-f]{64}\b/gi, '[removed]')
    .replace(/\/(h|w|s)\/[A-Za-z0-9_-]{20,}/g, '/$1/[removed]');
}

/** Expands %NAME% from `env`; unknown names stay as written. */
export function expandEnv(value, env = process.env) {
  return String(value).replace(/%([^%]+)%/g, (whole, name) => env[name] ?? env[Object.keys(env).find(key => key.toLowerCase() === name.toLowerCase()) ?? ''] ?? whole);
}

/** PATH as a new terminal would see it: machine, then user, then what was inherited. */
export function mergePath(machine, user, inherited, separator = ';') {
  const seen = new Set();
  const parts = [];
  for (const part of [machine, user, inherited].filter(Boolean).join(separator).split(separator)) {
    const key = part.trim().replace(/[\\/]+$/, '').toLowerCase();
    if (key && !seen.has(key)) {
      seen.add(key);
      parts.push(part.trim());
    }
  }
  return parts.join(separator);
}

/** Reads a REG_SZ / REG_EXPAND_SZ value from `reg query` output. */
export function regValue(output, name) {
  const line = String(output).split(/\r?\n/).find(row => new RegExp(`^\\s+${name}\\s+REG_(EXPAND_)?SZ\\s+`, 'i').test(row));
  return line ? line.replace(new RegExp(`^\\s+${name}\\s+REG_(EXPAND_)?SZ\\s+`, 'i'), '') : null;
}

/** The process ids listening on 127.0.0.1:port (or 0.0.0.0:port), from `netstat -ano`. */
export function listenersFrom(netstat, port) {
  const pids = new Set();
  for (const line of String(netstat).split(/\r?\n/)) {
    const columns = line.trim().split(/\s+/);
    if (columns[0] !== 'TCP' || !/LISTEN/i.test(columns[3] ?? '')) continue;
    if (columns[1] === `127.0.0.1:${port}` || columns[1] === `0.0.0.0:${port}`) pids.add(Number(columns[4]));
  }
  return [...pids].filter(Number.isInteger);
}

/** True when every pid is `root` or one of its descendants, given [{pid, parent}] rows. */
export function allDescendants(pids, root, rows) {
  if (!pids.length) return false;
  const parentOf = new Map(rows.map(row => [row.pid, row.parent]));
  return pids.every(pid => {
    const seen = new Set();
    for (let current = pid; current && !seen.has(current); current = parentOf.get(current)) {
      if (current === root) return true;
      seen.add(current);
    }
    return false;
  });
}

const sameText = (a, b) => {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && timingSafeEqual(left, right);
};

/**
 * Turns one line of the Axio launcher's output into a loading step, or null when
 * the line says nothing about progress. Percentages are a rough guide to the
 * build's usual proportions, never a promise of time left.
 */
export function progressFrom(line) {
  const text = String(line).replace(/\u001b\[[0-9;]*m/g, '').trim();
  let match;
  if (/^Building @ax-harness\/core/.test(text)) return { message: "Building Axio's core…", percent: 8, building: true };
  if (/^Building @ax-harness\/workbench/.test(text)) return { message: 'Preparing the build…', percent: 12, building: true };
  if (/Creating an optimized production build/.test(text)) return { message: 'Compiling Axio…', percent: 18, building: true };
  if (/Compiled successfully/.test(text)) return { message: 'Compiled. Checking types…', percent: 50, building: true };
  if (/Running TypeScript/.test(text)) return { message: 'Checking types…', percent: 52, building: true };
  if (/Collecting page data/.test(text)) return { message: 'Collecting page data…', percent: 70, building: true };
  if ((match = /Generating static pages.*\((\d+)\/(\d+)\)/.exec(text)) && Number(match[2]) > 0) {
    return { message: `Preparing pages (${match[1]}/${match[2]})…`, percent: 75 + Math.round((15 * Number(match[1])) / Number(match[2])), building: true };
  }
  if (/^Build is up to date/.test(text)) return { message: 'Starting the local server…', percent: 85, building: false };
  if (/^▲ Next\.js/.test(text) && !/Turbopack/.test(text)) return { message: 'Starting the local server…', percent: 92, building: false };
  if (/Ready in/.test(text)) return { message: 'Signing you in…', percent: 97 };
  return null;
}

const LOADING_HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Axio</title><link rel="stylesheet" href="/a/loading.css"></head>
<body><main aria-labelledby="t"><div class="mark" aria-hidden="true">A</div>
<h1 id="t">Starting Axio…</h1>
<div class="row"><span class="spin" id="s" aria-hidden="true"></span><p id="m" role="status" aria-live="polite">Starting the local server…</p><span id="c" class="time" aria-hidden="true"></span></div>
<div class="bar" id="b" role="progressbar" aria-label="Starting Axio" aria-valuemin="0" aria-valuemax="100"><span id="f"></span></div>
<p id="h" class="hint" hidden>The first start after an update builds Axio. This usually takes a minute or two.</p>
<pre id="e" hidden></pre><p class="note">Axio runs only on this computer.</p></main>
<script src="/a/loading.js"></script></body></html>`;

const LOADING_CSS = `:root{color-scheme:dark}html,body{height:100%;margin:0}body{display:grid;place-items:center;background:#111113;color:#ededef;font:14px/1.5 "Segoe UI Variable","Segoe UI","Malgun Gothic",system-ui,sans-serif}
main{width:min(34rem,90vw);display:grid;gap:10px}.mark{width:40px;height:40px;border-radius:10px;display:grid;place-items:center;background:#8b9cf6;color:#0b0e14;font-weight:700;font-size:20px}
h1{margin:4px 0 0;font-size:20px;font-weight:600}#m,.note{margin:0;color:#a1a1aa}.note{font-size:12px;margin-top:8px}
.row{display:flex;align-items:center;gap:10px;min-height:22px}.row #m{flex:1}
.spin{width:14px;height:14px;flex:none;border-radius:50%;border:2px solid #2f2f36;border-top-color:#8b9cf6;animation:spin .8s linear infinite}
.time{color:#71717a;font-variant-numeric:tabular-nums;font-size:12px}
.bar{position:relative;height:4px;border-radius:2px;background:#232329;overflow:hidden}
.bar>span{position:absolute;inset:0 auto 0 0;width:4%;border-radius:2px;background:#8b9cf6;transition:width .6s ease}
.bar.indeterminate>span{width:30%;animation:slide 1.4s ease-in-out infinite}
.hint{margin:0;color:#a1a1aa;font-size:12px}
body.failed .spin,body.failed .bar,body.failed .time,body.failed .hint{display:none}
@keyframes spin{to{transform:rotate(360deg)}}@keyframes slide{0%{left:-30%}100%{left:100%}}
@media (prefers-reduced-motion:reduce){.spin,.bar.indeterminate>span{animation:none}.bar>span{transition:none}.bar.indeterminate>span{left:0;width:100%;opacity:.35}}
pre{margin:0;padding:12px;border:1px solid #2a2a2e;border-radius:8px;background:#18181b;white-space:pre-wrap;font:12px/1.5 Consolas,monospace;max-height:40vh;overflow:auto}`;

// The code is the page's own last path segment: it never contains the secret.
const LOADING_JS = `(() => {
  const code = location.pathname.split('/').pop();
  const $ = id => document.getElementById(id);
  const message = $('m'), error = $('e'), title = $('t'), bar = $('b'), fill = $('f'), clock = $('c'), hint = $('h');
  const started = Date.now();
  let timer = setInterval(() => {
    const s = Math.floor((Date.now() - started) / 1000);
    clock.textContent = s < 60 ? s + ' s' : Math.floor(s / 60) + ' min ' + String(s % 60).padStart(2, '0') + ' s';
  }, 1000);
  function progress(percent) {
    if (typeof percent === 'number') {
      bar.classList.remove('indeterminate');
      fill.style.width = Math.max(4, Math.min(100, percent)) + '%';
      bar.setAttribute('aria-valuenow', String(percent));
    } else {
      bar.classList.add('indeterminate');
      bar.removeAttribute('aria-valuenow');
    }
  }
  function stop() { clearInterval(timer); document.body.classList.add('failed'); }
  progress();
  async function poll() {
    try {
      const response = await fetch('/s/' + code, { cache: 'no-store' });
      if (response.status === 404) { stop(); title.textContent = 'This Axio window has expired'; message.textContent = 'Open Axio again from its shortcut.'; return; }
      const status = await response.json();
      if (status.state === 'ready') { progress(100); message.textContent = 'Opening Axio…'; location.replace('/h/' + code); return; }
      if (status.state === 'failed') { stop(); title.textContent = 'Axio could not start'; message.textContent = 'Nothing was changed. The details are below.'; error.hidden = false; error.textContent = status.detail || ''; return; }
      message.textContent = status.message || 'Starting the local server…';
      progress(status.percent);
      hint.hidden = !status.building;
    } catch { message.textContent = 'Waiting for the launcher…'; }
    setTimeout(poll, 500);
  }
  poll();
})();`;

/**
 * A loopback server that turns a one-time code into Axio's access cookie.
 *
 * - `/w/<code>` shows a loading page; `/s/<code>` says whether Axio is ready.
 * - `/h/<code>`, once Axio is ready, sets `ax_workbench=<secret>` (httpOnly,
 *   SameSite=Strict, host-wide as cookies are, so Axio's port receives it) and
 *   redirects to Axio. The code is then spent.
 *
 * The secret is never in a URL: Edge is started with `/w/<code>` only.
 */
export function createHandoff({ status, secret, target, ttlMs = 10 * 60_000, now = Date.now }) {
  const codes = new Map();
  let port = 0;
  const headers = {
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
  };
  const valid = code => {
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(code ?? '')) return false;
    const entry = [...codes.keys()].find(known => sameText(known, code));
    if (!entry) return false;
    if (codes.get(entry) < now()) {
      codes.delete(entry);
      return false;
    }
    return entry;
  };
  const server = createServer((request, response) => {
    // Only this exact loopback address: a page on another name cannot use it.
    if (request.method !== 'GET' || request.headers.host !== `127.0.0.1:${port}`) {
      response.writeHead(403, headers).end();
      return;
    }
    const [, kind, code] = /^\/(w|s|h|a)\/([^/?#]+)$/.exec(new URL(request.url ?? '/', 'http://x').pathname) ?? [];
    if (kind === 'a') {
      const asset = { 'loading.js': ['text/javascript', LOADING_JS], 'loading.css': ['text/css', LOADING_CSS] }[code];
      if (!asset) return void response.writeHead(404, headers).end();
      response.writeHead(200, { ...headers, 'content-type': `${asset[0]}; charset=utf-8` }).end(asset[1]);
      return;
    }
    const entry = kind ? valid(code) : false;
    if (!entry) return void response.writeHead(404, headers).end();
    const current = status();
    if (kind === 'w') {
      response.writeHead(200, {
        ...headers,
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'",
      }).end(LOADING_HTML);
      return;
    }
    if (kind === 's') {
      response.writeHead(200, { ...headers, 'content-type': 'application/json' })
        .end(JSON.stringify({ state: current.state, message: current.message ?? '', percent: typeof current.percent === 'number' ? current.percent : null, building: !!current.building, detail: current.state === 'failed' ? current.detail ?? '' : '' }));
      return;
    }
    // kind === 'h'
    if (current.state !== 'ready' || !secret()) return void response.writeHead(409, headers).end();
    codes.delete(entry);
    response.writeHead(303, {
      ...headers,
      location: `${target}/`,
      'set-cookie': `ax_workbench=${secret()}; Path=/; HttpOnly; SameSite=Strict`,
    }).end();
  });
  return {
    server,
    async listen() {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
      });
      port = server.address().port;
      return port;
    },
    /** A new one-time code and the address that opens it. */
    issue() {
      const code = randomBytes(24).toString('base64url');
      codes.set(code, now() + ttlMs);
      return `http://127.0.0.1:${port}/w/${code}`;
    },
    get pending() {
      return codes.size;
    },
    close() {
      server.closeAllConnections?.();
      return new Promise(resolve => server.close(() => resolve()));
    },
  };
}
