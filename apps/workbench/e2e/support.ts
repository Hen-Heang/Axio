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
  // Most specs were written with the task details open. Personal now starts with them put
  // away (personal-conversation.spec covers that default), so open them here the way a
  // person would, by saving the choice, unless a spec chose otherwise.
  await page.evaluate(key => { if (localStorage.getItem(key) === null) localStorage.setItem(key, 'open'); }, DETAILS_KEY);
}

/** The saved choice for the task details drawer; see components/shell/pre-paint.ts. */
export const DETAILS_KEY = 'ax-workbench-context-panel';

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

/** Opens the Add project dialog from the Projects page's own button, and returns the dialog. */
export async function openAddProject(page: Page) {
  await page.getByRole('main').getByRole('button', { name: 'Add project' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add project' });
  await expect(dialog.getByLabel('Project folder')).toBeFocused();
  return dialog;
}

export function breadcrumb(page: Page) {
  return page.getByRole('navigation', { name: 'Breadcrumb' });
}

/** The exact lifecycle state the task page reports (in Details → Context). */
export function lifecycleState(page: Page) {
  return page.getByTestId('lifecycle-state');
}

/**
 * Opens the task details drawer on a tab: Overview, Review or Context. From 1280 px the
 * drawer is a column that is open unless put away; below, an overlay opened on request.
 */
/** A tab of the task details; a TRD (Work) task names them Task, Checks and Details. */
export async function taskDetails(page: Page, name: 'Overview' | 'Review' | 'Context' | 'Task' | 'Checks' | 'Details'): Promise<void> {
  const drawer = page.getByRole('complementary', { name: 'Task details' });
  if (!(await drawer.isVisible())) await page.getByRole('button', { name: 'Show task details' }).click();
  const tab = drawer.getByRole('tab', { name, exact: true });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

/** The task's lifecycle state, read from Details → Context (opening it if needed). */
export async function expectLifecycle(page: Page, title: string, step?: number): Promise<void> {
  await taskDetails(page, 'Context');
  await expect(lifecycleState(page)).toHaveText(title);
  if (step !== undefined) await expect(page.getByTestId('lifecycle')).toContainText(`step ${step} of 12`);
}

/** Chooses a workspace view: Agent, Terminal, Changes or Verify. */
export async function taskView(page: Page, name: 'Agent' | 'Terminal' | 'Changes' | 'Verify' | 'Tests'): Promise<void> {
  // One view: a Personal task names it Tests, a Work task Verify. Its id is `verify` either way.
  const label = name === 'Verify' || name === 'Tests' ? /^(Verify|Tests)$/ : name;
  const tab = page.getByRole('tablist', { name: 'Workspace view' }).getByRole('tab', typeof label === 'string' ? { name: label, exact: true } : { name: label });
  // The unified Personal workspace (from 1024 px) has no switcher: Changes is the right
  // panel's tab, Terminal and Tests the bottom panel's. Each still has one place.
  await expect(page.getByRole('tablist', { name: 'Workspace view' }).or(page.getByRole('button', { name: /Preview, Code and Changes/ })).first()).toBeVisible();
  if (await tab.isVisible()) {
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    return;
  }
  await unifiedPanel(page, name === 'Verify' ? 'Tests' : name);
}

/** Opens one place of the unified Personal workspace: the conversation, a right-panel tab or a bottom-panel tab. */
export async function unifiedPanel(page: Page, name: 'Agent' | 'Terminal' | 'Changes' | 'Tests' | 'Preview' | 'Code'): Promise<void> {
  if (name === 'Agent') return;
  if (name === 'Changes' || name === 'Preview' || name === 'Code') {
    const show = page.getByRole('button', { name: 'Show Preview, Code and Changes' });
    if (await show.isVisible()) await show.click();
    const tab = page.getByRole('region', { name: 'Preview, Code and Changes' }).getByRole('tab', { name, exact: true });
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    return;
  }
  const dock = page.getByRole('tablist', { name: 'Bottom panel' });
  if (!(await dock.isVisible())) await page.getByRole('button', { name: 'Show terminal' }).click();
  const tab = dock.getByRole('tab', { name, exact: true });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

/** Opens Settings over the current screen with Ctrl+, and shows one section. */
export async function openSettingsDialog(page: Page, section?: 'General' | 'Appearance' | 'Connections' | 'Terminal' | 'AI Providers' | 'Shortcuts' | 'About') {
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

/** Opens a Personal task's Advanced section on Verify (review, acceptance, CLI runs, handoff). */
export async function openAdvanced(page: Page): Promise<void> {
  const advanced = page.getByTestId('verify-advanced');
  if ((await advanced.getAttribute('open')) === null) await advanced.locator('summary').click();
  await expect(advanced).toHaveAttribute('open', '');
}

/** The page never scrolls sideways, and nothing pokes out unless it sits in its own scroll container. */
export async function noSidewaysScroll(page: Page, label: string) {
  const result = await page.evaluate(() => {
    const root = document.documentElement;
    const contained = (element: Element) => {
      for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        const overflowX = getComputedStyle(parent).overflowX;
        if (overflowX === 'auto' || overflowX === 'scroll' || overflowX === 'hidden') return true;
      }
      return false;
    };
    const escapees = [...document.querySelectorAll('body *')]
      .filter(element => element.getBoundingClientRect().right > root.clientWidth + 1 && !contained(element))
      .map(element => `${element.tagName.toLowerCase()}.${String(element.className).slice(0, 40)}`)
      .slice(0, 5);
    return { scrollWidth: root.scrollWidth, clientWidth: root.clientWidth, escapees };
  });
  expect(result.scrollWidth, `${label} scrolls sideways`).toBeLessThanOrEqual(result.clientWidth + 1);
  expect(result.escapees, `${label} has content outside the viewport`).toEqual([]);
}

/**
 * The Tests place that is shown: the bottom panel's Tests tab in the unified Personal
 * workspace (from 1024 px), the Tests view's tab below that.
 */
export function shownTestsTab(page: Page) {
  return page.getByRole('tablist', { name: 'Bottom panel' }).getByRole('tab', { name: 'Tests', exact: true })
    .or(page.getByRole('tablist', { name: 'Workspace view' }).getByRole('tab', { name: 'Tests', exact: true }))
    .filter({ visible: true });
}
