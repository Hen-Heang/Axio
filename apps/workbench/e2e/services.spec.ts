import { copyFile, mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { ORIGIN, REPOS, seed, unlock } from './support';

/*
 * A Personal project's everyday loop, end to end, with a real `npm run dev`: a synthetic
 * Node service (tests/fixtures/service-server.mjs) in a synthetic project. The person
 * sees the exact command and approves it once; Axio confirms the port before calling
 * it running; Preview opens it; Running and Home list it; Stop ends it; and a changed
 * script asks again before it runs.
 */

const SERVER = fileURLToPath(new URL('../tests/fixtures/service-server.mjs', import.meta.url));

async function nodeProject(label: string, script = 'node server.mjs serve'): Promise<string> {
  await mkdir(REPOS, { recursive: true });
  const root = await realpath(await mkdtemp(join(REPOS, `${label}-`)));
  await copyFile(SERVER, join(root, 'server.mjs'));
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'synthetic-shop', private: true, scripts: { dev: script, test: 'node server.mjs job' } }, null, 2));
  await writeFile(join(root, 'package-lock.json'), '{}\n');
  return root;
}

async function stopEverything(page: Page) {
  const response = await page.request.get('/api/services');
  const { services } = (await response.json()) as { services: { id: string; state: string }[] };
  for (const service of services) {
    if (['starting', 'running', 'unhealthy'].includes(service.state)) {
      await page.request.post(`/api/services/${service.id}`, { headers: { origin: ORIGIN }, data: { op: 'stop' } });
    }
  }
}

test.afterEach(async ({ page }) => stopEverything(page));

/** This project's services only: the list is shared by every test in the run. */
async function servicesOf(page: Page, projectId: string) {
  const { services } = (await (await page.request.get('/api/services')).json()) as { services: { projectId: string }[] };
  return services.filter(service => service.projectId === projectId);
}

test('run a project after approving the exact command, preview it, see it in Running and on Home, then stop it', async ({ page }, info) => {
  await unlock(page);
  const root = await nodeProject('shop');
  const { project } = await seed(page, 'Synthetic Shop', { root });
  await page.goto(`/projects/${project.id}`);

  const actions = page.getByRole('toolbar', { name: 'Project actions' });
  await actions.getByRole('button', { name: 'Run', exact: true }).click();

  // The command, the folder and its source are shown before anything runs.
  const dialog = page.getByRole('dialog', { name: 'Run npm run dev?' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(root);
  await expect(dialog).toContainText('package.json script "dev": node server.mjs serve');
  await expect(dialog).toContainText('asks again if it changes');
  expect(await servicesOf(page, project.id)).toEqual([]);
  await page.screenshot({ path: info.outputPath('01-approve.png') });
  await dialog.getByRole('button', { name: 'Approve and run' }).click();
  await expect(dialog).toBeHidden();

  // Running only once the announced port answers; then Preview opens it.
  const preview = actions.getByRole('link', { name: /Preview/ });
  await expect(preview).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('project-actions').getByRole('list', { name: 'Running services' })).toContainText('Running');
  await expect(preview).toHaveAttribute('href', /^http:\/\/localhost:\d+$/);
  const url = (await preview.getAttribute('href'))!;
  expect(await (await page.request.get(url)).text()).toBe('ok');
  await page.screenshot({ path: info.outputPath('02-running.png') });

  // A second start is refused by the server, not just hidden.
  const again = await page.request.post('/api/services', { headers: { origin: ORIGIN }, data: { projectId: project.id, actionId: 'node:dev' } });
  expect(again.status()).toBe(409);

  // The sidebar counts it, the Running page and Home list it.
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /Running/ })).toContainText('1');
  await page.goto('/running');
  const row = page.getByRole('list', { name: 'Running services' }).getByRole('listitem').filter({ hasText: 'Synthetic Shop' });
  await expect(row).toContainText('npm run dev');
  await expect(row.getByRole('link', { name: /localhost:\d+/ })).toBeVisible();
  await row.getByRole('button', { name: 'Show logs' }).click();
  await expect(row.getByLabel('Log output')).toContainText('$ npm run dev');
  await page.screenshot({ path: info.outputPath('03-running-page.png') });
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Running' })).toContainText('Synthetic Shop');
  await page.screenshot({ path: info.outputPath('04-home.png') });

  // Stop ends it; the port no longer answers.
  await page.goto(`/projects/${project.id}`);
  await actions.getByRole('button', { name: 'Stop' }).click();
  await expect(actions.getByRole('button', { name: 'Run', exact: true })).toBeVisible({ timeout: 15_000 });
  await expect.poll(async () => page.request.get(url).then(() => 'answers', () => 'closed'), { timeout: 10_000 }).toBe('closed');
});

test('a script that changed after approval asks again before it runs', async ({ page }) => {
  await unlock(page);
  const root = await nodeProject('changed');
  const { project } = await seed(page, 'Changing Shop', { root });
  const listed = await page.request.get(`/api/projects/${project.id}/actions`);
  const { actions } = (await listed.json()) as { actions: { id: string; digest: string }[] };
  const dev = actions.find(action => action.id === 'node:dev')!;
  const approved = await page.request.post(`/api/projects/${project.id}/actions`, { headers: { origin: ORIGIN }, data: { actionId: 'node:dev', digest: dev.digest } });
  expect(approved.status()).toBe(200);

  await writeFile(join(root, 'package.json'), JSON.stringify({ scripts: { dev: 'node server.mjs serve --changed' } }));
  const refused = await page.request.post('/api/services', { headers: { origin: ORIGIN }, data: { projectId: project.id, actionId: 'node:dev' } });
  expect(refused.status()).toBe(409);
  expect((await refused.json()).error).toMatch(/changed since you approved it/);

  await page.goto(`/projects/${project.id}`);
  await page.getByRole('toolbar', { name: 'Project actions' }).getByRole('button', { name: 'Run', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Run npm run dev?' });
  await expect(dialog).toContainText('changed since you approved it');
  await expect(dialog).toContainText('--changed');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect(await servicesOf(page, project.id)).toEqual([]);
});

test('a test command runs to its exit code and says it is not verification evidence', async ({ page }) => {
  await unlock(page);
  const { project } = await seed(page, 'Tested Shop', { root: await nodeProject('tested') });
  await page.goto(`/projects/${project.id}`);
  await page.getByRole('toolbar', { name: 'Project actions' }).getByRole('button', { name: 'Test' }).click();
  const dialog = page.getByRole('dialog', { name: 'Test: npm run test?' });
  await expect(dialog).toContainText('not verification evidence');
  await dialog.getByRole('button', { name: 'Approve and start' }).click();
  const row = page.getByRole('list', { name: 'Running services' }).getByRole('listitem').filter({ hasText: 'npm run test' });
  await expect(row).toContainText('Passed', { timeout: 30_000 });
});

test('the services API checks access and never takes a program, arguments or folder from the request', async ({ page }) => {
  await unlock(page);
  const { project } = await seed(page, 'Guarded Shop', { root: await nodeProject('guarded') });
  const noOrigin = await page.request.post('/api/services', { data: { projectId: project.id, actionId: 'node:dev' } });
  expect(noOrigin.status()).toBe(403);
  const injected = await page.request.post('/api/services', { headers: { origin: ORIGIN }, data: { projectId: project.id, actionId: 'node:dev', program: '/bin/sh', args: ['-c', 'touch /tmp/x'], cwd: '/' } });
  expect(injected.status()).toBe(409);
  expect((await injected.json()).error).toMatch(/Approve this command/);
  const unknown = await page.request.post('/api/services', { headers: { origin: ORIGIN }, data: { projectId: project.id, actionId: 'shell:anything' } });
  expect(unknown.status()).toBe(404);
});
