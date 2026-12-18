import AxeBuilder from '@axe-core/playwright';
import { copyFile, mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { ORIGIN, REPOS, seed, unlock } from './support';

/*
 * A Personal group's services together, with real processes: a synthetic API whose
 * /health answers only after a moment, and a synthetic web app that starts after it.
 * Start all waits for readiness in order; the preview frames the web app on the other
 * loopback name; Stop all ends both, dependents first.
 */

const SERVER = fileURLToPath(new URL('../tests/fixtures/service-server.mjs', import.meta.url));

async function nodeRepo(label: string, mode: string): Promise<string> {
  await mkdir(REPOS, { recursive: true });
  const root = await realpath(await mkdtemp(join(REPOS, `${label}-`)));
  await copyFile(SERVER, join(root, 'server.mjs'));
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: label, private: true, scripts: { dev: `node server.mjs ${mode}` } }, null, 2));
  await writeFile(join(root, 'package-lock.json'), '{}\n');
  return root;
}

async function approveDev(page: Page, projectId: string) {
  const { actions } = await (await page.request.get(`/api/projects/${projectId}/actions`)).json() as { actions: { id: string; digest: string; kind: string }[] };
  const dev = actions.find(action => action.kind === 'run')!;
  expect((await page.request.post(`/api/projects/${projectId}/actions`, { headers: { origin: ORIGIN }, data: { actionId: dev.id, digest: dev.digest } })).status()).toBe(200);
  return dev.id;
}

test.afterEach(async ({ page }) => {
  const { services } = await (await page.request.get('/api/services')).json() as { services: { id: string; state: string }[] };
  for (const service of services) if (['starting', 'running', 'unhealthy'].includes(service.state)) {
    await page.request.post(`/api/services/${service.id}`, { headers: { origin: ORIGIN }, data: { op: 'stop' } });
  }
});

test('start a group in dependency order, wait for readiness, preview it safely and stop it all', async ({ page }, info) => {
  await unlock(page);
  const api = (await seed(page, 'Group API', { root: await nodeRepo('group-api', 'health') })).project;
  const web = (await seed(page, 'Group web', { root: await nodeRepo('group-web', 'serve') })).project;
  await approveDev(page, api.id);
  await approveDev(page, web.id);
  const created = await page.request.post('/api/groups', { headers: { origin: ORIGIN }, data: { name: 'Group run', members: [{ projectId: web.id, role: 'frontend' }, { projectId: api.id, role: 'backend' }] } });
  expect(created.status()).toBe(201);
  const { group } = await created.json() as { group: { id: string } };

  await page.goto(`/groups/${group.id}`);
  const rows = page.getByRole('list', { name: 'Group services' });
  const apiRow = rows.locator(`[data-service-member="${api.id}"]`);
  const webRow = rows.locator(`[data-service-member="${web.id}"]`);
  await expect(apiRow).toContainText('No command set');

  // Configure through the settings dialog: the API is ready when /health answers.
  await page.getByRole('button', { name: 'Service settings of Group API' }).click();
  let dialog = page.getByRole('dialog', { name: 'Service settings: Group API' });
  await dialog.getByLabel('Ready when').selectOption('http');
  await dialog.getByLabel('Path').fill('/health');
  await expect((await new AxeBuilder({ page }).include('dialog[open]').analyze()).violations).toEqual([]);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(apiRow).toContainText('ready when /health answers');

  // The web app starts after the API is ready.
  await page.getByRole('button', { name: 'Service settings of Group web' }).click();
  dialog = page.getByRole('dialog', { name: 'Service settings: Group web' });
  await dialog.getByLabel('Group API is ready').check();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(webRow).toContainText('after Group API');

  // A cycle is refused by the server.
  const cycle = await page.request.patch(`/api/groups/${group.id}`, { headers: { origin: ORIGIN }, data: { op: 'service', projectId: api.id, dependsOn: [web.id] } });
  expect(cycle.status()).toBe(400);

  await page.getByRole('toolbar', { name: 'Group services' }).getByRole('button', { name: 'Start all' }).click();
  await expect(apiRow).toContainText('Ready', { timeout: 30_000 });
  await expect(webRow).toContainText('Running', { timeout: 30_000 });
  const { run } = await (await page.request.get(`/api/groups/${group.id}/services`)).json() as { run: { steps: { projectId: string; state: string }[] } };
  expect(run.steps.map(step => step.projectId)).toEqual([api.id, web.id]);
  await page.screenshot({ path: info.outputPath('01-ready.png'), fullPage: true });

  // The preview: only loopback, on the name Axio is not using, sandboxed without top navigation.
  const response = await page.request.get(`/groups/${group.id}`);
  expect(response.headers()['content-security-policy']).toContain('frame-src http://localhost:* http://127.0.0.1:*');
  await page.getByRole('toolbar', { name: 'Group services' }).getByRole('button', { name: 'Preview' }).click();
  const frame = page.locator('iframe');
  await expect(frame).toHaveAttribute('src', /^http:\/\/localhost:\d+\/$/);
  expect(await frame.getAttribute('sandbox')).not.toContain('allow-top-navigation');
  await expect(page.frameLocator('iframe').locator('body')).toHaveText('ok');
  await page.getByLabel('Viewport').selectOption('phone');
  await expect(page.getByTestId('live-preview')).toContainText('430 × 932');
  await page.getByLabel('Preview path').fill('//evil.example/');
  await page.getByLabel('Preview path').press('Enter');
  await expect(page.getByTestId('live-preview').getByRole('alert')).toContainText('starting with /');
  await expect(frame).toHaveAttribute('src', /^http:\/\/localhost:\d+\/$/);
  await page.screenshot({ path: info.outputPath('02-preview.png'), fullPage: true });

  await page.getByRole('toolbar', { name: 'Group services' }).getByRole('button', { name: 'Stop all' }).click();
  await expect(apiRow).toContainText('Stopped', { timeout: 20_000 });
  await expect(webRow).toContainText('Stopped', { timeout: 20_000 });
  const stopped = await (await page.request.get(`/api/groups/${group.id}/services`)).json() as { run: { steps: { projectId: string }[] } };
  expect(stopped.run.steps.map(step => step.projectId)).toEqual([web.id, api.id]);
});
