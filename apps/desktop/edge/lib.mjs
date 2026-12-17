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

const LOADING_HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Axio</title><link rel="stylesheet" href="/a/loading.css"></head>
<body><main aria-labelledby="t"><div class="mark" aria-hidden="true">A</div>
<h1 id="t">Starting Axio…</h1><p id="m" role="status" aria-live="polite">Starting the local server</p>
<pre id="e" hidden></pre><p class="note">Axio runs only on this computer.</p></main>
<script src="/a/loading.js"></script></body></html>`;

const LOADING_CSS = `:root{color-scheme:dark}html,body{height:100%;margin:0}body{display:grid;place-items:center;background:#111113;color:#ededef;font:14px/1.5 "Segoe UI Variable","Segoe UI","Malgun Gothic",system-ui,sans-serif}
main{width:min(34rem,90vw);display:grid;gap:10px}.mark{width:40px;height:40px;border-radius:10px;display:grid;place-items:center;background:#8b9cf6;color:#0b0e14;font-weight:700;font-size:20px}
h1{margin:4px 0 0;font-size:20px;font-weight:600}#m,.note{margin:0;color:#a1a1aa}.note{font-size:12px;margin-top:8px}
pre{margin:0;padding:12px;border:1px solid #2a2a2e;border-radius:8px;background:#18181b;white-space:pre-wrap;font:12px/1.5 Consolas,monospace;max-height:40vh;overflow:auto}`;

// The code is the page's own last path segment: it never contains the secret.
const LOADING_JS = `(() => {
  const code = location.pathname.split('/').pop();
  const message = document.getElementById('m'), error = document.getElementById('e'), title = document.getElementById('t');
  async function poll() {
    try {
      const response = await fetch('/s/' + code, { cache: 'no-store' });
      if (response.status === 404) { title.textContent = 'This Axio window has expired'; message.textContent = 'Open Axio again from its shortcut.'; return; }
      const status = await response.json();
      if (status.state === 'ready') { location.replace('/h/' + code); return; }
      if (status.state === 'failed') { title.textContent = 'Axio could not start'; message.textContent = ''; error.hidden = false; error.textContent = status.detail || ''; return; }
      message.textContent = status.message || 'Starting the local server';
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
        .end(JSON.stringify({ state: current.state, message: current.message ?? '', detail: current.state === 'failed' ? current.detail ?? '' : '' }));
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
