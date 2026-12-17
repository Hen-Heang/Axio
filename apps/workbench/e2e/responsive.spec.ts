import { expect, test, type Page } from '@playwright/test';
import { ENGINEERING_ROUTES } from './engineering-routes';
import { ORIGIN, seed, taskDetails, unlock } from './support';

/**
 * Every screen at every width: the page never scrolls sideways, and nothing pokes out
 * of the viewport unless it sits inside its own scroll container. A long repository
 * path, a long title and Korean text are used on purpose, because those are what break
 * layouts.
 */
async function noSidewaysScroll(page: Page, label: string) {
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

test('every screen fits the viewport', async ({ page }, info) => {
  await unlock(page);
  const name = `Responsive ${info.project.name} service with a deliberately long display name`;
  const { project, task } = await seed(page, name, {
    task: { title: '주문 취소 기능 추가: a task title long enough to wrap on a narrow phone screen', checks: ['배송된 주문은 취소할 수 없습니다 — a check long enough to need wrapping'] },
  });

  // The task screen comes last: the editor check below continues on it.
  const screens = [['home', '/'], ['tasks', '/tasks'], ['projects', '/projects'], ['sessions', '/sessions'], ['prompts', '/prompts'], ['settings', '/settings'], ['project', `/projects/${project.id}`], ['task', `/tasks/${task!.id}`]] as const;
  for (const [label, path] of screens) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    await noSidewaysScroll(page, label);
  }
  await taskDetails(page, 'Overview');
  await noSidewaysScroll(page, 'task details');
  await page.getByRole('button', { name: 'Edit task' }).click();
  await noSidewaysScroll(page, 'task editor');

  // The primary action on each screen is reachable without horizontal scrolling and is a usable target.
  const viewport = page.viewportSize()!;
  // On the task page the next step and Edit task live in the details (a drawer below 1280 px).
  for (const [path, role, label, details] of [
    ['/', 'button', 'Advanced options', null],
    ['/projects', 'button', 'Add project', null],
    [`/projects/${project.id}`, 'button', 'New task', null],
    [`/tasks/${task!.id}`, 'textbox', /^Ask anything about this project$/, null],
    [`/tasks/${task!.id}`, 'button', 'Load task context', 'Context'],
    [`/tasks/${task!.id}`, 'button', 'Edit task', 'Overview'],
  ] as const) {
    await page.goto(path);
    if (details) await taskDetails(page, details);
    // Exact names, inside the page: the sidebar has its own Add project button.
    const box = (await page.getByRole('main').getByRole(role, { name: label, exact: true }).first().boundingBox())!;
    expect(box.x + box.width, `${label} fits`).toBeLessThanOrEqual(viewport.width);
    expect(box.height, `${label} is at least 24 px tall`).toBeGreaterThanOrEqual(24);
  }
});

test('the navigation is a persistent sidebar on desktop and a sheet below 1024 px', async ({ page }) => {
  await unlock(page);
  const width = page.viewportSize()!.width;
  const sidebar = page.getByRole('complementary', { name: 'Axio' });
  const open = page.getByRole('button', { name: 'Open navigation' });
  if (width >= 1024) {
    await expect(sidebar).toBeVisible();
    await expect(open).toBeHidden();
    return;
  }
  await expect(sidebar).toBeHidden();
  await open.click();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toBeVisible();
  await sheet.getByRole('link', { name: 'History' }).click();
  await expect(page).toHaveURL(/\/sessions$/);
  await expect(sheet).toBeHidden();
  await expect(open).toBeFocused();
});

test('a task with a conversation and a result fits the viewport', async ({ page }, info) => {
  await unlock(page);
  const { task } = await seed(page, `Conversation ${info.project.name}`, { task: { title: 'Conversation task' } });
  const headers = { origin: ORIGIN };
  const long = `${'a-very-long-unbroken-identifier-'.repeat(6)}end`;
  const started = await page.request.post('/api/sessions', { headers, data: { taskId: task!.id, provider: 'manual', prompt: `Investigate ${long}\n${'line\n'.repeat(10)}` } });
  expect(started.status(), await started.text()).toBe(201);
  const { session } = (await started.json()) as { session: { id: string } };
  expect((await page.request.post(`/api/sessions/${session.id}/reply`, { headers, data: { reply: `Found ${long} in src/orders/OrderService.java` } })).status()).toBe(202);
  const result = {
    goal: `Cancel orders ${long}`, status: 'partial', completed: [], changedFiles: [`src/${long}.ts`], decisions: [], blockers: [], failedAttempts: [],
    nextSteps: ['Plan it'], validation: ['Nothing run'], proposedChecks: [`Check ${long}`],
  };
  expect((await page.request.post(`/api/sessions/${session.id}/manual-result`, { headers, data: { result } })).status()).toBe(202);

  await page.goto(`/tasks/${task!.id}`);
  await expect(page.getByRole('list', { name: 'Conversation', exact: true })).toContainText('Found');
  await noSidewaysScroll(page, 'task with a session');
});

test('every engineering page fits the viewport, with one main landmark and one heading', async ({ page }) => {
  await unlock(page);
  for (const path of ENGINEERING_ROUTES) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    await noSidewaysScroll(page, path);
    await expect(page.locator('main'), path).toHaveCount(1);
    await expect(page.locator('h1'), path).toHaveCount(1);
    await expect(page.locator('h1'), path).not.toBeEmpty();
  }
});

test('the engineering reference moves between sections at every width, and the sheet still works', async ({ page }) => {
  await unlock(page);
  await page.goto('/engineering/policies');
  // The section row scrolls on its own when it is wider than the screen; the page never does.
  const sections = page.getByRole('navigation', { name: 'Engineering' });
  await expect(sections.getByRole('link', { name: 'Policies & Tools' })).toHaveAttribute('aria-current', 'page');
  await sections.getByRole('link', { name: 'Quality', exact: true }).click();
  await expect(page).toHaveURL(/\/engineering\/quality$/);
  await noSidewaysScroll(page, 'quality from the section row');

  const open = page.getByRole('button', { name: 'Open navigation' });
  if (page.viewportSize()!.width >= 1024) {
    await expect(open).toBeHidden();
    return;
  }

  // Escape closes the sheet and hands focus back to its trigger.
  await open.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(open).toBeFocused();
});

test('the command palette opens from the Search button and fits the screen', async ({ page }) => {
  await unlock(page);
  // The sidebar's Search from 1024 px, the top bar's below; one of them is shown at each width.
  await page.getByRole('button', { name: 'Search', exact: true }).filter({ visible: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Command palette' });
  await expect(dialog).toBeVisible();
  const box = (await dialog.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await noSidewaysScroll(page, 'command palette');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});
