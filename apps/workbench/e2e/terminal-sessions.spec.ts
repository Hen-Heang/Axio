import { expect, test, type Page } from '@playwright/test';
import { ORIGIN, seed, unlock } from './support';

/*
 * Phase 4: session management around the Terminal workspace. Which task the sidebar's
 * Terminal link opens, running and stopped sessions kept apart and counted, what the
 * workspace remembers per task, and the actions offered when no task is chosen. The shell
 * is the fake in tests/fixtures: it prints FAKE-SHELL, then echoes each line.
 */

test.beforeEach(async ({ page }) => {
  await unlock(page);
});

async function terminalsOf(page: Page, taskId: string): Promise<{ id: string; status: string }[]> {
  const reply = await page.request.get(`/api/terminals?taskId=${taskId}`);
  return ((await reply.json()) as { terminals: { id: string; status: string }[] }).terminals;
}

async function closeAll(page: Page, taskId: string) {
  for (const terminal of await terminalsOf(page, taskId)) {
    await page.request.post(`/api/terminals/${terminal.id}/close`, { headers: { origin: ORIGIN }, data: {} });
  }
}

async function addTask(page: Page, projectId: string, title: string): Promise<string> {
  const created = await page.request.post('/api/tasks', { headers: { origin: ORIGIN }, data: { projectId, title, acceptanceChecks: [] } });
  expect(created.status()).toBe(201);
  return ((await created.json()) as { task: { id: string } }).task.id;
}

/** The whole sidebar: the tree is in Main, the Terminal link at the bottom. */
function sidebar(page: Page) {
  return page.getByRole('complementary', { name: 'Axio' });
}

function tabs(page: Page) {
  return page.getByRole('list', { name: 'Sessions', exact: true });
}

async function newTerminal(page: Page) {
  const before = await tabs(page).getByRole('listitem').count();
  await page.getByRole('button', { name: 'New terminal', exact: true }).first().click();
  await expect(tabs(page).getByRole('listitem')).toHaveCount(before + 1);
  await expect(page.locator('[data-session]:not([hidden]) [data-terminal]').first()).toContainText('FAKE-SHELL');
}

test('the sidebar Workspace link keeps the task you are on, and starts nothing', async ({ page }) => {
  const { task, project } = await seed(page, 'Sessions Elm', { task: { title: 'Elm task' } });
  await page.goto(`/tasks/${task!.id}`);
  await sidebar(page).getByRole('link', { name: 'Terminal', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/terminals\\?task=${task!.id}`));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Terminal: Elm task');
  await expect(page.getByRole('button', { name: /^Choose project and task: Sessions Elm \/ Elm task/ })).toBeVisible();
  expect(await terminalsOf(page, task!.id)).toHaveLength(0);

  // From the project page, the project's most recently used task opens.
  await page.goto(`/projects/${project.id}`);
  await sidebar(page).getByRole('link', { name: 'Terminal', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/terminals\\?task=${task!.id}`));
  expect(await terminalsOf(page, task!.id)).toHaveLength(0);
});

test('across projects: the address wins, a project opens its own task, a missing task says so', async ({ page }) => {
  const first = await seed(page, 'Sessions Fir', { task: { title: 'Fir task' } });
  const second = await seed(page, 'Sessions Gum', { task: { title: 'Gum task' } });

  await page.goto(`/terminals?task=${first.task!.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Terminal: Fir task');
  // Another project's task through the picker, which adds a history entry.
  await page.getByRole('button', { name: /^Choose project and task/ }).click();
  await page.getByRole('region', { name: 'Choose project and task' }).getByRole('button', { name: 'Gum task' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Terminal: Gum task');
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Terminal: Fir task');

  // The picker lists recent tasks first.
  await page.getByRole('button', { name: /^Choose project and task/ }).click();
  const picker = page.getByRole('region', { name: 'Choose project and task' });
  await expect(picker.getByText('Recent', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');

  // A project in the address opens that project's last task, not the other project's.
  await page.goto(`/terminals?project=${second.project.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Terminal: Gum task');

  // An explicit task beats the remembered one; a task that does not exist falls back and says so.
  await page.goto(`/terminals?task=${first.task!.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Terminal: Fir task');
  await page.goto('/terminals?task=task-0000000000');
  await expect(page.getByRole('status').filter({ hasText: 'The task in this link no longer exists.' })).toContainText('Showing your last task, Fir task.');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Terminal: Fir task');
  await expect(page).toHaveURL(new RegExp(`task=${first.task!.id}`));
  expect(await terminalsOf(page, first.task!.id)).toHaveLength(0);
  expect(await terminalsOf(page, second.task!.id)).toHaveLength(0);
});

test('running and stopped sessions are counted apart, and stopped ones keep output and a slot', async ({ page }) => {
  const { task } = await seed(page, 'Sessions Hazel', { task: { title: 'Hazel task' } });
  await page.goto(`/terminals?task=${task!.id}`);
  await page.getByRole('group', { name: 'Layout' }).getByRole('button', { name: 'Single' }).click();
  await newTerminal(page);
  await page.keyboard.type('before the stop');
  await page.keyboard.press('Enter');
  await newTerminal(page);
  const status = page.getByText(/running · \d+ stopped · \d\/4 slots/);
  await expect(status).toHaveText('2 running · 0 stopped · 2/4 slots');

  // Stop the first: it leaves its task in the project tree for Recently stopped, and keeps its slot.
  await tabs(page).getByRole('button', { name: 'Actions for Test shell 1' }).click();
  await page.getByRole('button', { name: /^Stop/ }).click();
  await expect(status).toHaveText('1 running · 1 stopped · 2/4 slots');
  // A running terminal is listed once, under its task, as a live shell (not as an agent at work).
  const running = sidebar(page).getByRole('list', { name: 'Sessions for Hazel task' });
  await expect(running.getByRole('link', { name: /Test shell 2, Shell running/ })).toBeVisible();
  await expect(running.getByRole('link', { name: /Test shell 1/ })).toHaveCount(0);
  await expect(sidebar(page).getByRole('link', { name: /Test shell 2/ })).toHaveCount(1);
  const sessions = sidebar(page).getByRole('region', { name: 'Recently stopped' });
  const stoppedToggle = sessions.getByRole('button', { name: /Recently stopped/ });
  await expect(stoppedToggle).toHaveAttribute('aria-expanded', 'false');
  await stoppedToggle.click();
  await expect(sessions.getByRole('list', { name: 'Recently stopped sessions' }).getByRole('link', { name: /Test shell 1, Stopped/ })).toBeVisible();

  // After a reload: same counts, the stopped one's output still there, the section still open.
  await page.reload();
  await expect(status).toHaveText('1 running · 1 stopped · 2/4 slots');
  await expect(stoppedToggle).toHaveAttribute('aria-expanded', 'true');
  await sessions.getByRole('list', { name: 'Recently stopped sessions' }).getByRole('link', { name: /Test shell 1/ }).click();
  await expect(tabs(page).getByRole('button', { name: /^Test shell 1,/ })).toHaveAttribute('aria-current', 'true');
  const first = page.locator('[data-session]:not([hidden]) [data-terminal]');
  await expect(first).toContainText('fake-shell echo: before the stop');
  await expect(first).toContainText('Stopped. The output stays');
  const listed = await terminalsOf(page, task!.id);
  expect(listed.map(item => item.status).sort()).toEqual(['exited', 'running']);

  // Closing frees the slot.
  await tabs(page).getByRole('button', { name: 'Close Test shell 1' }).click();
  await expect(status).toHaveText('1 running · 0 stopped · 1/4 slots');
  await closeAll(page, task!.id);
});

test('rename, pin and each task’s layout and last session survive a reload', async ({ page }) => {
  const { task, project } = await seed(page, 'Sessions Ivy', { task: { title: 'Ivy one' } });
  const other = await addTask(page, project.id, 'Ivy two');
  await page.goto(`/terminals?task=${task!.id}`);
  // Rarer layouts live in More layouts.
  await page.getByRole('group', { name: 'Layout' }).getByRole('button', { name: 'More layouts' }).click();
  await page.getByRole('menuitem', { name: 'Grid' }).click();
  await newTerminal(page);
  await newTerminal(page);
  await tabs(page).getByRole('button', { name: /^Test shell 1,/ }).dblclick();
  await tabs(page).getByRole('textbox', { name: 'New name for Test shell 1' }).fill('Server');
  await page.keyboard.press('Enter');
  await tabs(page).getByRole('button', { name: 'Actions for Test shell 2' }).click();
  await page.getByRole('button', { name: 'Pin to the front' }).click();
  await expect(tabs(page).getByRole('listitem').first()).toContainText('Test shell 2');
  await page.keyboard.press('Alt+2');
  await expect(tabs(page).getByRole('button', { name: /^Server,/ })).toHaveAttribute('aria-current', 'true');

  // The other task gets its own layout.
  await page.goto(`/terminals?task=${other}`);
  await page.getByRole('group', { name: 'Layout' }).getByRole('button', { name: 'More layouts' }).click();
  await page.getByRole('menuitem', { name: 'Stacked' }).click();

  // Back on the first (no session in the address): grid, pin order, name and last session.
  await page.goto(`/terminals?task=${task!.id}`);
  await expect(page.getByRole('group', { name: 'Layout' }).getByRole('button', { name: 'Grid' })).toHaveAttribute('aria-pressed', 'true');
  await expect(tabs(page).getByRole('listitem').first()).toContainText('Test shell 2');
  await expect(tabs(page).getByRole('button', { name: /^Server,/ })).toHaveAttribute('aria-current', 'true');
  await expect(sidebar(page).getByRole('link', { name: /Test shell 2, Shell running, Pinned/ })).toBeVisible();
  await page.reload();
  await expect(tabs(page).getByRole('button', { name: /^Test shell 2, Running, Pinned/ })).toBeVisible();
  await page.goto(`/terminals?task=${other}`);
  await expect(page.getByRole('group', { name: 'Layout' }).getByRole('button', { name: 'Stacked' })).toHaveAttribute('aria-pressed', 'true');
  await closeAll(page, task!.id);
});

test('with no task chosen, the page offers projects, their tasks and task creation, and starts nothing', async ({ page }) => {
  const first = await seed(page, 'Sessions Juniper', { task: { title: 'Juniper task' } });
  const second = await seed(page, 'Sessions Kauri');
  await page.goto('/terminals');
  const choose = page.getByRole('region', { name: 'Choose a task to open its terminals' });
  await expect(choose).toBeVisible();
  const projectsGroup = choose.getByRole('group', { name: 'Project' });

  // A project without tasks says so and links to creating one there.
  await projectsGroup.getByRole('button', { name: 'Sessions Kauri' }).click();
  await expect(projectsGroup.getByRole('button', { name: 'Sessions Kauri' })).toHaveAttribute('aria-pressed', 'true');
  await expect(choose.getByText('No task in Sessions Kauri yet.')).toBeVisible();
  await expect(choose.getByRole('link', { name: 'New task in Sessions Kauri' })).toHaveAttribute('href', `/?project=${second.project.id}`);

  // Another project's task opens in place, with one click.
  await projectsGroup.getByRole('button', { name: 'Sessions Juniper' }).click();
  await choose.getByRole('list', { name: 'Tasks in Sessions Juniper' }).getByRole('button', { name: 'Juniper task' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Terminal: Juniper task');
  await expect(page).toHaveURL(new RegExp(`task=${first.task!.id}`));
  expect(await terminalsOf(page, first.task!.id)).toHaveLength(0);
});
