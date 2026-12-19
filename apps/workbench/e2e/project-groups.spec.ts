import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ORIGIN, freshRepo, seed, unlock } from './support';

/*
 * Personal project groups: one logical project made of registered repositories.
 * Synthetic repositories only; nothing in them is run or changed.
 */

const headers = { origin: ORIGIN };

async function fullStack(page: Page, suffix: string) {
  const webRoot = await freshRepo(`group-web-${suffix}`);
  // freshRepo writes a pom.xml; a frontend fixture has none.
  await rm(join(webRoot, 'pom.xml'));
  await rm(join(webRoot, 'src'), { recursive: true });
  await writeFile(join(webRoot, 'package.json'), JSON.stringify({ name: 'web', dependencies: { next: '16.0.0', react: '19.0.0' }, scripts: { dev: 'next dev' } }));
  const apiRoot = await freshRepo(`group-api-${suffix}`);
  await mkdir(join(apiRoot, 'api'), { recursive: true });
  await writeFile(join(apiRoot, 'settings.gradle'), "include 'api'\n");
  await writeFile(join(apiRoot, 'build.gradle'), "plugins { id 'java' }\n");
  await writeFile(join(apiRoot, 'api', 'build.gradle'), "plugins { id 'org.springframework.boot' version '3.5.0' }\n");
  const web = await seed(page, `Group web ${suffix}`, { root: webRoot });
  const api = await seed(page, `Group API ${suffix}`, { root: apiRoot });
  return { web: web.project, api: api.project };
}

async function setMode(page: Page, mode: 'work' | 'personal') {
  await page.context().addCookies([{ name: 'axio_mode', value: mode, url: ORIGIN }]);
}

test('create a group from Projects, see it on Home as one project, and change it without touching any folder', async ({ page }) => {
  await unlock(page);
  const { web, api } = await fullStack(page, 'ui');
  await page.goto('/');
  const projects = page.getByRole('list', { name: 'My projects' });
  await expect(projects.locator(`[data-project-row="${web.id}"]`)).toBeVisible();

  // Groups are made in project management (Projects), not on Home.
  await expect(page.getByRole('button', { name: 'New group' })).toHaveCount(0);
  await page.goto('/projects');
  await page.getByRole('button', { name: 'New group' }).click();
  const dialog = page.getByRole('dialog', { name: 'New project group' });
  await dialog.getByLabel('Name', { exact: true }).fill('Full stack demo');
  await dialog.getByLabel(web.name, { exact: true }).check();
  await dialog.getByLabel(api.name, { exact: true }).check();
  // Roles are suggested from each repository's own metadata; the person can change them.
  await expect(dialog.getByLabel(`Role of ${web.name}`)).toHaveValue('frontend');
  await expect(dialog.getByLabel(`Role of ${api.name}`)).toHaveValue('backend');
  await expect(dialog.getByText(/Spring Boot, Gradle/)).toBeVisible();
  expect((await new AxeBuilder({ page }).include('dialog[open]').analyze()).violations).toEqual([]);
  await dialog.getByRole('button', { name: 'Create group' }).click();

  await expect(page).toHaveURL(/\/groups\/group-[0-9a-f]{12}$/);
  const groupId = page.url().split('/').pop()!;
  const members = page.getByRole('list', { name: 'Repositories in this group' });
  await expect(members.getByRole('listitem')).toHaveCount(2);
  await expect(members.locator(`[data-member="${web.id}"]`)).toContainText('Primary');
  await expect(members.locator(`[data-member="${api.id}"]`)).toContainText('Gradle multi-module (1 module)');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  // Reorder, re-role and rename.
  await page.getByRole('button', { name: `Move ${api.name} up` }).click();
  await expect(members.getByRole('listitem').first()).toHaveAttribute('data-member', api.id);
  await page.getByLabel(`Role of ${api.name}`).selectOption('service');
  await expect(page.getByLabel(`Role of ${api.name}`)).toHaveValue('service');
  await page.getByRole('button', { name: 'More for this group' }).click();
  await page.getByRole('menuitem', { name: 'Rename…' }).click();
  await page.getByRole('dialog', { name: 'Rename group' }).getByLabel('Name').fill('Full stack renamed');
  await page.getByRole('dialog', { name: 'Rename group' }).getByRole('button', { name: 'Rename' }).click();
  await expect(page.getByRole('heading', { name: 'Full stack renamed', level: 1 })).toBeVisible();

  // Home lists the group as one row; its repositories are no longer rows of their own.
  await page.goto('/');
  await expect(projects.locator(`[data-project-row="${groupId}"]`)).toContainText('Full stack renamed');
  await expect(projects.locator(`[data-project-row="${web.id}"]`)).toHaveCount(0);

  // Removing a repository from the group only edits Axio's record; the folder stays.
  await page.goto(`/groups/${groupId}`);
  await page.getByRole('button', { name: `More for ${api.name}` }).click();
  await page.getByRole('menuitem', { name: 'Remove from group' }).click();
  await expect(members.getByRole('listitem')).toHaveCount(1);
  expect(existsSync(join(api.root, 'settings.gradle'))).toBe(true);
  await page.getByLabel('Registered Personal repository').selectOption(api.id);
  await page.getByRole('button', { name: 'Add to group' }).click();
  await expect(members.getByRole('listitem')).toHaveCount(2);

  // Archive hides it from Home; restore brings it back.
  await page.getByRole('button', { name: 'More for this group' }).click();
  await page.getByRole('menuitem', { name: 'Archive group' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Archived' })).toBeVisible();
  await page.goto('/');
  await expect(projects.locator(`[data-project-row="${groupId}"]`)).toHaveCount(0);
  await expect(projects.locator(`[data-project-row="${web.id}"]`)).toHaveCount(0);
  const restored = await page.request.patch(`/api/groups/${groupId}`, { headers, data: { op: 'restore' } });
  expect(restored.status()).toBe(200);

  // Pinning keeps a row first.
  await page.goto('/');
  await page.getByRole('button', { name: 'More for Full stack renamed' }).click();
  await page.getByRole('menuitem', { name: 'Add to favorites' }).click();
  await expect(projects.getByRole('listitem').first()).toHaveAttribute('data-project-row', groupId);
});

test('groups are Personal only: Work mode and Work repositories are refused on the server', async ({ page }) => {
  await unlock(page);
  const { web, api } = await fullStack(page, 'boundary');
  const created = await page.request.post('/api/groups', { headers, data: { name: 'Boundary', members: [{ projectId: web.id, role: 'frontend' }] } });
  expect(created.status(), await created.text()).toBe(201);
  const { group } = (await created.json()) as { group: { id: string } };

  // A Work repository cannot join.
  expect((await page.request.put('/api/work/scope', { headers, data: { projectId: api.id, work: true } })).status()).toBe(200);
  const join = await page.request.patch(`/api/groups/${group.id}`, { headers, data: { op: 'add', projectId: api.id } });
  expect(join.status()).toBe(409);
  expect((await page.request.post('/api/groups', { headers, data: { name: 'Sneaky', members: [{ projectId: api.id }] } })).status()).toBe(409);
  // A member moved to Work afterwards is hidden from the group and refused by name.
  expect((await page.request.put('/api/work/scope', { headers, data: { projectId: web.id, work: true } })).status()).toBe(200);
  const view = (await (await page.request.get(`/api/groups/${group.id}`, { headers })).json()) as { group: { members: unknown[]; hidden: number } };
  expect(view.group.members).toEqual([]);
  expect(view.group.hidden).toBe(1);
  expect((await page.request.patch(`/api/groups/${group.id}`, { headers, data: { op: 'remove', projectId: web.id } })).status()).toBe(409);
  expect((await page.request.put('/api/work/scope', { headers, data: { projectId: web.id, work: false } })).status()).toBe(200);
  expect((await page.request.put('/api/work/scope', { headers, data: { projectId: api.id, work: false } })).status()).toBe(200);

  // In Work mode every group route and the page refuse.
  await setMode(page, 'work');
  for (const response of [
    await page.request.get('/api/groups', { headers }),
    await page.request.get(`/api/groups/${group.id}`, { headers }),
    await page.request.post('/api/groups', { headers, data: { name: 'From Work' } }),
    await page.request.patch(`/api/groups/${group.id}`, { headers, data: { op: 'archive' } }),
  ]) {
    expect(response.status()).toBe(409);
    expect(((await response.json()) as { code: string }).code).toBe('other-mode');
  }
  await page.goto(`/groups/${group.id}`);
  await expect(page.getByText(/belongs to Personal/)).toBeVisible();
  await expect(page.getByRole('list', { name: 'Repositories in this group' })).toHaveCount(0);
  await setMode(page, 'personal');

  // Without the token, nothing.
  const anonymous = await page.request.fetch(`${ORIGIN}/api/groups`, { headers: { origin: ORIGIN, cookie: '' } });
  expect([401, 403]).toContain(anonymous.status());
});
