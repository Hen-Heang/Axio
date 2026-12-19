import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { ORIGIN, REPOS, seed, unlock } from './support';

/*
 * Static preview (Personal): a project with an index.html and no run command is served by
 * Axio itself — no process — and shown in the sandboxed frame. Only Git-listed web files
 * are served; Work mode is refused; a project with a run command is never started.
 */

async function gitRepo(label: string, files: Record<string, string>): Promise<string> {
  await mkdir(REPOS, { recursive: true });
  const root = await realpath(await mkdtemp(join(REPOS, `${label}-`)));
  const init = spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: root, encoding: 'utf8' });
  expect(init.status, init.stderr).toBe(0);
  for (const [path, text] of Object.entries(files)) {
    await mkdir(join(root, path, '..'), { recursive: true });
    await writeFile(join(root, path), text);
  }
  return root;
}

const COUNTER = {
  'index.html': '<!doctype html><html><head><meta name=viewport content="width=device-width"><link rel=stylesheet href=style.css></head>'
    + '<body><h1>Counter</h1><button id=inc>+1</button><output id=count>0</output><script src=app.js></script></body></html>',
  'style.css': 'body{font-family:sans-serif;margin:16px}button{padding:8px 16px}',
  'app.js': "let n=0;document.getElementById('inc').addEventListener('click',()=>{n+=1;document.getElementById('count').textContent=String(n);});",
  '.env': 'SECRET=never-served',
};

async function strategy(page: Page, projectId: string) {
  return (await page.request.get(`/api/projects/${projectId}/preview`)).json() as Promise<{ strategy: string; service?: { id: string; url: string; port: number } }>;
}

test.afterEach(async ({ page }) => {
  const { services } = await (await page.request.get('/api/services')).json() as { services: { id: string; state: string }[] };
  for (const service of services) if (['starting', 'running', 'unhealthy'].includes(service.state)) {
    await page.request.post(`/api/services/${service.id}`, { headers: { origin: ORIGIN }, data: { op: 'stop' } });
  }
});

test('a static site previews without a command: counter, reload, mobile size, safe files, stop', async ({ page }) => {
  await unlock(page);
  const { project } = await seed(page, 'Static counter', { root: await gitRepo('static-counter', COUNTER) });
  expect((await strategy(page, project.id)).strategy).toBe('static');

  await page.goto(`/projects/${project.id}`);
  const pane = page.getByTestId('project-preview');
  await expect(pane).toHaveAttribute('data-strategy', 'static');
  await pane.getByRole('button', { name: 'Start preview' }).click();

  const frame = page.frameLocator('iframe[title^="Preview of"]');
  await expect(frame.locator('#count')).toHaveText('0');
  await frame.getByRole('button', { name: '+1' }).click();
  await expect(frame.locator('#count')).toHaveText('1');
  await pane.getByRole('button', { name: 'Refresh' }).click();
  await expect(frame.locator('#count')).toHaveText('0');

  // The address is shown in full, on the other loopback name than Axio's.
  const running = await strategy(page, project.id);
  expect(running.strategy).toBe('static');
  const port = running.service!.port;
  await expect(pane.getByTestId('preview-url')).toHaveText(`http://localhost:${port}/`);

  // Mobile: the frame is 430 CSS pixels wide and its page does not overflow sideways.
  await pane.getByRole('button', { name: 'Mobile size' }).click();
  await expect(page.locator('iframe[title^="Preview of"]')).toHaveCSS('width', '430px');
  const inner = page.frames().find(item => item.url().startsWith(`http://localhost:${port}`))!;
  expect(await inner.evaluate(() => ({ width: window.innerWidth, scroll: document.documentElement.scrollWidth }))).toEqual({ width: 430, scroll: 430 });

  // Changed files reload the frame by themselves, at the same size.
  await writeFile(join(project.root, 'index.html'), COUNTER['index.html'].replace('<h1>Counter</h1>', '<h1>Counter v2</h1>'));
  await expect(frame.locator('h1')).toHaveText('Counter v2', { timeout: 15_000 });
  await expect(page.locator('iframe[title^="Preview of"]')).toHaveCSS('width', '430px');

  // At 958 px the pane and its toolbar wrap rather than overflow the page.
  await page.setViewportSize({ width: 958, height: 900 });
  await expect(pane.getByRole('button', { name: 'Stop preview' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });

  // Credentials, Git internals, unknown files and other hosts are never served.
  for (const path of ['/.env', '/.git/config', '/.git/HEAD', '/nope.html', '/../.env']) {
    expect((await page.request.get(`http://localhost:${port}${path}`)).status(), path).toBe(404);
  }
  expect((await page.request.post(`http://localhost:${port}/`)).status()).toBe(405);
  expect((await page.request.get(`http://localhost:${port}/style.css`)).headers()['x-content-type-options']).toBe('nosniff');

  // Listed with the services Axio started.
  const { services } = await (await page.request.get('/api/services')).json() as { services: { id: string; label: string }[] };
  expect(services.find(item => item.id === running.service!.id)?.label).toBe('Static preview');

  await pane.getByRole('button', { name: 'Stop preview' }).click();
  await expect(pane.getByRole('button', { name: 'Start preview' })).toBeVisible();
  expect((await strategy(page, project.id)).service).toBeUndefined();
  await expect(page.request.get(`http://localhost:${port}/`, { timeout: 3000 })).rejects.toThrow();

  // Work mode is refused on the server.
  await page.context().addCookies([{ name: 'axio_mode', value: 'work', url: ORIGIN }]);
  try {
    expect((await page.request.get(`/api/projects/${project.id}/preview`)).status()).toBe(409);
    expect((await page.request.post(`/api/projects/${project.id}/preview`, { headers: { origin: ORIGIN }, data: { op: 'start' } })).status()).toBe(409);
  } finally {
    await page.context().addCookies([{ name: 'axio_mode', value: 'personal', url: ORIGIN }]);
  }
});

test('a project with an unapproved dev script is a command, and nothing starts', async ({ page }) => {
  await unlock(page);
  const root = await gitRepo('static-node', {
    'index.html': '<p>has a dev server</p>',
    'package.json': JSON.stringify({ name: 'static-node', private: true, scripts: { dev: 'node server.mjs' } }),
    'package-lock.json': '{}\n',
  });
  const { project } = await seed(page, 'Static node', { root });
  const reply = await page.request.get(`/api/projects/${project.id}/preview`);
  const body = await reply.json() as { strategy: string; command: { approved: boolean } };
  expect(body.strategy).toBe('command');
  expect(body.command.approved).toBe(false);
  expect((await page.request.post(`/api/projects/${project.id}/preview`, { headers: { origin: ORIGIN }, data: { op: 'start' } })).status()).toBe(409);
  const { services } = await (await page.request.get('/api/services')).json() as { services: { projectId: string }[] };
  expect(services.some(item => item.projectId === project.id)).toBe(false);
});

test('marking a previewed project as Work stops its static preview at once', async ({ page }) => {
  await unlock(page);
  const { project } = await seed(page, 'Static to work', { root: await gitRepo('static-work', COUNTER) });
  const headers = { origin: ORIGIN };
  expect((await page.request.post(`/api/projects/${project.id}/preview`, { headers, data: { op: 'start' } })).status()).toBeLessThan(300);
  const port = (await strategy(page, project.id)).service!.port;
  expect((await page.request.get(`http://localhost:${port}/`)).status()).toBe(200);
  try {
    expect((await page.request.put('/api/work/scope', { headers, data: { projectId: project.id, work: true } })).status()).toBe(200);
    await expect(page.request.get(`http://localhost:${port}/`, { timeout: 3000 })).rejects.toThrow();
  } finally {
    await page.request.put('/api/work/scope', { headers, data: { projectId: project.id, work: false } });
  }
});
