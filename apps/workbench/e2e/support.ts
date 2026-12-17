import { mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page } from '@playwright/test';

/*
 * Shared between the Playwright configuration, its global setup and the specs.
 * Everything lives under one throwaway directory, so a browser run never touches the
 * person's real workbench records, and it uses its own port so it never talks to a
 * workbench they have open.
 *
 * AX_WORKBENCH_E2E_PORT shifts both the port and the scratch directory, so two
 * checkouts (for example two git worktrees) can run their browser tests at the same
 * time without one emptying the other's records.
 */
const portOverride = Number(process.env['AX_WORKBENCH_E2E_PORT']);
export const PORT = Number.isInteger(portOverride) && portOverride >= 1024 && portOverride <= 65535 ? portOverride : 4318;
export const ORIGIN = `http://127.0.0.1:${PORT}`;
export const TOKEN = `e2e-${'0123456789abcdef'.repeat(4)}`;
export const SCRATCH = join(tmpdir(), PORT === 4318 ? 'ax-workbench-e2e' : `ax-workbench-e2e-${PORT}`);
export const HOME = join(SCRATCH, 'home');
export const REPOS = join(SCRATCH, 'repos');
/** The stand-in for `claude` that replays documented stream-json; see tests/fixtures. */
export const FAKE_CLAUDE = fileURLToPath(new URL('../tests/fixtures/fake-claude.mjs', import.meta.url));
/** The stand-in for the person's shell in task terminals: it echoes lines; see tests/fixtures. */
export const FAKE_SHELL = fileURLToPath(new URL('../tests/fixtures/fake-shell.mjs', import.meta.url));

/** Switches Claude Code on or off through the workbench's own API. */
export async function setClaude(page: Page, enabled: boolean): Promise<void> {
  const response = await page.request.put('/api/settings', { headers: { origin: ORIGIN }, data: { claudeCodeEnabled: enabled } });
  expect(response.status(), await response.text()).toBe(200);
}

export async function unlock(page: Page): Promise<void> {
  await page.goto(`/unlock?token=${TOKEN}`);
  await expect(page).toHaveURL(`${ORIGIN}/`);
}

/** A fresh synthetic Spring Boot repository, so every test registers its own root. */
export async function freshRepo(label: string): Promise<string> {
  await mkdir(REPOS, { recursive: true });
  const root = await mkdtemp(join(REPOS, `${label}-`));
  await mkdir(join(root, 'src', 'main', 'java'), { recursive: true });
  await writeFile(join(root, 'pom.xml'), '<project><modelVersion>4.0.0</modelVersion><artifactId>demo</artifactId></project>\n');
  return realpath(root);
}

export interface Seeded {
  project: { id: string; name: string; root: string };
  task?: { id: string };
}

/** Creates records through the workbench's own API, with the page's cookie. */
export async function seed(page: Page, name: string, options: { root?: string; task?: { title: string; checks?: string[] } } = {}): Promise<Seeded> {
  const root = options.root ?? (await freshRepo(name.toLowerCase().replace(/[^a-z0-9]+/g, '-')));
  const headers = { origin: ORIGIN };
  const added = await page.request.post('/api/projects', { headers, data: { root, name } });
  expect(added.status(), await added.text()).toBe(201);
  const { project } = (await added.json()) as { project: Seeded['project'] };
  if (!options.task) return { project };
  const created = await page.request.post('/api/tasks', {
    headers,
    data: { projectId: project.id, title: options.task.title, acceptanceChecks: options.task.checks ?? [] },
  });
  expect(created.status(), await created.text()).toBe(201);
  const { task } = (await created.json()) as { task: { id: string } };
  return { project, task };
}

/** Moves a task through lifecycle states with the API, one permitted step at a time. */
export async function advance(page: Page, taskId: string, phases: string[]): Promise<void> {
  for (const phase of phases) {
    const moved = await page.request.patch(`/api/tasks/${taskId}`, { headers: { origin: ORIGIN }, data: { phase } });
    expect(moved.status(), await moved.text()).toBe(200);
  }
}

/** The register form sits behind a disclosure that is open only while there are no projects. */
export async function openRegisterForm(page: Page): Promise<void> {
  const toggle = page.getByRole('button', { name: 'Register project' });
  if (await toggle.isVisible()) await toggle.click();
  await expect(page.getByLabel('Repository path')).toBeVisible();
}

export function breadcrumb(page: Page) {
  return page.getByRole('navigation', { name: 'Breadcrumb' });
}

/** The exact lifecycle state the task page reports. */
export function lifecycleState(page: Page) {
  return page.getByTestId('lifecycle-state');
}

/** Opens the header's lifecycle menu: the stages, every state, and the permitted moves. */
export async function openLifecycle(page: Page) {
  const menu = page.getByRole('region', { name: 'Task lifecycle' });
  if (!(await menu.isVisible())) await page.getByRole('button', { name: /^Lifecycle/ }).click();
  await expect(menu).toBeVisible();
  return menu;
}

/** Opens the task details drawer if it is closed (it is an overlay below 1280 px). */
export async function openTaskDetails(page: Page): Promise<void> {
  const show = page.getByRole('button', { name: 'Show task details' });
  // Retried, because a refresh after an action can re-render the header mid-check.
  await expect(async () => {
    if (await show.isVisible()) await show.click();
    await expect(page.locator('#task-panel')).toBeVisible({ timeout: 1000 });
  }).toPass();
}

/** Opens the task editor, which lives in the Details tab of the task details drawer. */
export async function editTask(page: Page): Promise<void> {
  await taskTab(page, 'Details');
  await page.locator('#task-panel').getByRole('button', { name: 'Edit task', exact: true }).click();
  await expect(page.getByLabel('Title')).toBeVisible();
}

/** Opens a tab of the task details drawer: Details, Context, Changes, Evidence or Handoff. */
export async function taskTab(page: Page, name: 'Details' | 'Context' | 'Changes' | 'Evidence' | 'Handoff'): Promise<void> {
  await openTaskDetails(page);
  const tab = page.getByRole('tablist', { name: 'Task details' }).getByRole('tab', { name, exact: true });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

/** Opens Settings over the current screen with Ctrl+, and shows one section. */
export async function openSettingsDialog(page: Page, section?: 'General' | 'Appearance' | 'Terminal' | 'AI Providers' | 'Shortcuts' | 'About') {
  await page.locator('body').press('Control+,');
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(dialog).toBeVisible();
  if (section) await dialog.getByRole('tab', { name: section }).click();
  return dialog;
}

/** Chooses the theme in Settings → Appearance (the sidebar no longer carries it), then closes Settings. */
export async function chooseTheme(page: Page, theme: 'System' | 'Light' | 'Dark') {
  const dialog = await openSettingsDialog(page, 'Appearance');
  await dialog.getByRole('group', { name: 'Theme' }).getByRole('button', { name: theme }).click();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
}
