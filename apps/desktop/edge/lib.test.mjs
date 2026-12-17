import assert from 'node:assert/strict';
import test from 'node:test';
import { AXIO_REFUSAL, allDescendants, createHandoff, expandEnv, listenersFrom, mergePath, redact, regValue, tokenFrom } from './lib.mjs';

const SECRET = 'ab'.repeat(32);

test('the secret is read from the launcher line and removed from anything logged', () => {
  const line = `  http://127.0.0.1:4317/unlock?token=${SECRET}`;
  assert.equal(tokenFrom(line), SECRET);
  assert.equal(tokenFrom('Build is up to date.'), null);
  const logged = redact(`${line} and again ${SECRET} and /w/${'x'.repeat(32)}`);
  assert.ok(!logged.includes(SECRET), 'the secret never reaches the log');
  assert.match(logged, /token=\[removed\]/);
  assert.match(logged, /\/w\/\[removed\]/);
});

test("Axio's refusal is recognised in its current and earlier words", () => {
  assert.match('This link is not valid for the running Axio. Use the link printed when it started.', AXIO_REFUSAL);
  assert.match('This link is not valid for the running workbench.', AXIO_REFUSAL);
  assert.doesNotMatch('Forbidden', AXIO_REFUSAL);
});

test('PATH is rebuilt from the registry values, expanded and without repeats', () => {
  const env = { SystemRoot: 'C:\\Windows', USERPROFILE: 'C:\\Users\\demo' };
  assert.equal(expandEnv('%SystemRoot%\\system32;%USERPROFILE%\\bin;%NOPE%', env), 'C:\\Windows\\system32;C:\\Users\\demo\\bin;%NOPE%');
  assert.equal(expandEnv('%systemroot%', env), 'C:\\Windows', 'names are case-insensitive on Windows');
  assert.equal(mergePath('C:\\A;C:\\B\\', 'c:\\b;C:\\C', 'C:\\A;D:\\D'), 'C:\\A;C:\\B\\;C:\\C;D:\\D');
  const output = '\r\nHKEY_CURRENT_USER\\Environment\r\n    Path    REG_EXPAND_SZ    %USERPROFILE%\\bin;C:\\Tools\r\n';
  assert.equal(regValue(output, 'Path'), '%USERPROFILE%\\bin;C:\\Tools');
  assert.equal(regValue(output, 'Other'), null);
});

test('only listeners on the loopback port count, and ownership follows the process tree', () => {
  const netstat = [
    '  TCP    127.0.0.1:4317         0.0.0.0:0              LISTENING       300',
    '  TCP    127.0.0.1:43170        0.0.0.0:0              LISTENING       999',
    '  TCP    127.0.0.1:4317         127.0.0.1:5000         ESTABLISHED     300',
    '  TCP    192.168.0.5:4317       0.0.0.0:0              LISTENING       777',
  ].join('\r\n');
  assert.deepEqual(listenersFrom(netstat, 4317), [300]);
  const rows = [{ pid: 100, parent: 1 }, { pid: 200, parent: 100 }, { pid: 300, parent: 200 }, { pid: 400, parent: 1 }];
  assert.equal(allDescendants([300], 100, rows), true, 'a grandchild of our launcher is ours');
  assert.equal(allDescendants([400], 100, rows), false, 'an unrelated process is not');
  assert.equal(allDescendants([], 100, rows), false, 'nobody listening is not ready');
  assert.equal(allDescendants([300], 100, [...rows, { pid: 200, parent: 300 }].slice(1)), false, 'a parent loop ends the walk');
});

async function get(port, path, host = `127.0.0.1:${port}`) {
  const { request } = await import('node:http');
  return new Promise((resolve, reject) => {
    request({ host: '127.0.0.1', port, path, headers: { host } }, response => {
      let body = '';
      response.on('data', chunk => { body += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body }));
    }).on('error', reject).end();
  });
}

test('a handoff code shows the loading page, then sets the cookie once, and only when ready', async () => {
  const status = { state: 'starting', message: 'Starting' };
  const handoff = createHandoff({ status: () => status, secret: () => SECRET, target: 'http://127.0.0.1:4317' });
  const port = await handoff.listen();
  try {
    const address = handoff.issue();
    const code = address.split('/').pop();
    assert.ok(!address.includes(SECRET), 'the address Edge is started with has no secret');

    const page = await get(port, `/w/${code}`);
    assert.equal(page.status, 200);
    assert.match(page.headers['content-security-policy'], /default-src 'none'/);
    assert.ok(!page.body.includes(SECRET));
    assert.equal((await get(port, `/s/${code}`)).body, JSON.stringify({ state: 'starting', message: 'Starting', detail: '' }));
    assert.equal((await get(port, `/h/${code}`)).status, 409, 'no cookie before Axio is ready');

    status.state = 'ready';
    const handed = await get(port, `/h/${code}`);
    assert.equal(handed.status, 303);
    assert.equal(handed.headers.location, 'http://127.0.0.1:4317/');
    assert.deepEqual(handed.headers['set-cookie'], [`ax_workbench=${SECRET}; Path=/; HttpOnly; SameSite=Strict`]);
    assert.equal((await get(port, `/h/${code}`)).status, 404, 'a code works once');
    assert.equal((await get(port, `/w/${code}`)).status, 404);
  } finally {
    await handoff.close();
  }
});

test('the handoff refuses other host names, unknown and expired codes', async () => {
  let time = 1_000;
  const handoff = createHandoff({ status: () => ({ state: 'ready' }), secret: () => SECRET, target: 'http://127.0.0.1:4317', ttlMs: 50, now: () => time });
  const port = await handoff.listen();
  try {
    const code = handoff.issue().split('/').pop();
    assert.equal((await get(port, `/h/${code}`, `localhost:${port}`)).status, 403, 'a rebinding name is refused');
    assert.equal((await get(port, `/h/${'a'.repeat(32)}`)).status, 404);
    assert.equal((await get(port, '/h/short')).status, 404);
    time += 100;
    assert.equal((await get(port, `/h/${code}`)).status, 404, 'an expired code is refused');
    assert.equal(handoff.pending, 0);
  } finally {
    await handoff.close();
  }
});
