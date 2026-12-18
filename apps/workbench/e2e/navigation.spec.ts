import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { ORIGIN, TOKEN, seed, taskDetails, taskView, unlock } from './support';

/*
 * Navigation reliability, workflow completion and checks in Verify. Every flow here stays
 * on its own page: nothing in the background (a TRD refresh, the sidebar's polling, a mode
 * switch in another tab, a dialog closing) may move the person elsewhere.
 *
 * Synthetic data only: the Demo source (no WE-ADP server is contacted) and fresh
 * repositories whose "Gradle wrapper" is a few lines of script that print and exit. No
 * real build tool or company project is run.
 */

const headers = { origin: ORIGIN };
/** Projects these tests made: removed afterwards, so the shared store looks as other specs expect. */
const made: string[] = [];
const windows = process.platform === 'win32';

/** A fake Gradle wrapper: `:failing:test` fails, `:slow:test` waits, anything else succeeds. */
async function fakeGradle(root: string): Promise<void> {
  await writeFile(join(root, 'settings.gradle'), "rootProject.name = 'demo-shop'\ninclude ':orders', ':failing', ':slow'\n");
  await writeFile(join(root, 'build.gradle'), "plugins { id 'java' }\n");
  await writeFile(join(root, 'gradlew.bat'), [
    '@echo off',
    'echo Task %1',
    'if "%1"==":failing:test" (',
    '  echo OrderTest ^> rounds^(^) FAILED',
    '  echo     java.lang.AssertionError: expected 10 but was 9',
    '  echo BUILD FAILED in 1s',
    '  exit /b 1',
    ')',
    'if "%1"==":slow:test" ping -n 30 127.0.0.1 >nul',
    'echo BUILD SUCCESSFUL in 1s',
    'exit /b 0',
    '',
  ].join('\r\n'));
  await writeFile(join(root, 'gradlew'), [
    '#!/bin/sh',
    'echo "Task $1"',
    'if [ "$1" = ":failing:test" ]; then echo "OrderTest > rounds() FAILED"; echo "    java.lang.AssertionError: expected 10 but was 9"; echo "BUILD FAILED in 1s"; exit 1; fi',
    'if [ "$1" = ":slow:test" ]; then sleep 30; fi',
    'echo "BUILD SUCCESSFUL in 1s"',
    '',
  ].join('\n'));
}

/** A Work TRD (Demo source) mapped to a Work repository, with its workspace task opened. */
async function workTrd(page: Page, name: string, externalId = 'DEMO-000000-001', projectId?: string): Promise<{ taskId: string; key: string; projectId: string; root: string }> {
  let id = projectId;
  let root = '';
  if (!id) {
    const { project } = await seed(page, name);
    root = project.root;
    await mkdir(join(project.root, 'src'), { recursive: true });
    await fakeGradle(project.root);
    id = project.id;
    made.push(id);
    expect((await page.request.put('/api/work/scope', { headers, data: { projectId: id, work: true } })).status()).toBe(200);
  }
  expect((await page.request.put('/api/work/connection', { headers, data: { source: 'demo' } })).status()).toBe(200);
  expect((await page.request.post('/api/work/trds', { headers, data: {} })).status()).toBe(200);
  const key = `demo--${externalId.toLowerCase()}`;
  expect((await page.request.post(`/api/work/trds/${key}`, { headers, data: {} })).status()).toBe(200);
  const mapped = await page.request.post(`/api/work/trds/${key}/map`, { headers, data: { projectId: id } });
  expect(mapped.status(), await mapped.text()).toBe(200);
  const opened = await page.request.post(`/api/work/trds/${key}/open`, { headers, data: {} });
  expect(opened.status(), await opened.text()).toBe(200);
  const taskId = ((await opened.json()) as { taskId: string }).taskId;
  await page.context().addCookies([{ name: 'axio_mode', value: 'work', url: ORIGIN }]);
  return { taskId, key, projectId: id, root };
}

/** Server renders of the page itself (RSC requests), not link prefetches. */
function renders(page: Page): { list: () => string[] } {
  const seen: string[] = [];
  page.on('request', request => {
    const url = new URL(request.url());
    const head = request.headers();
    if (url.origin !== ORIGIN || !(head['rsc'] === '1' || url.searchParams.has('_rsc'))) return;
    if (head['next-router-prefetch'] || head['next-router-segment-prefetch']) return;
    seen.push(url.pathname);
  });
  return { list: () => seen };
}

const views = (page: Page) => page.getByRole('tablist', { name: 'Workspace view' });

test.beforeEach(async ({ page }) => {
  await unlock(page);
});

// Remove from Axio: only Axio's records change, and their TRDs go back to "Needs repository".
test.afterEach(async ({ page }) => {
  await page.context().addCookies([{ name: 'axio_mode', value: 'work', url: ORIGIN }]);
  // Stop what these tests started (only Axio's own runs), then remove their projects.
  const { services } = await (await page.request.get('/api/services')).json() as { services: { id: string; projectId: string; state: string }[] };
  for (const service of services.filter(entry => made.includes(entry.projectId) && /starting|running|unhealthy/.test(entry.state))) {
    await page.request.post(`/api/services/${service.id}`, { headers, data: { op: 'stop' } });
  }
  await expect.poll(async () => {
    const reply = await (await page.request.get('/api/services')).json() as { services: { projectId: string; state: string }[] };
    return reply.services.filter(entry => made.includes(entry.projectId) && /starting|running|unhealthy|stopping/.test(entry.state)).length;
  }, { timeout: 20_000 }).toBe(0);
  for (const id of made.splice(0)) {
    const removed = await page.request.delete(`/api/projects/${id}`, { headers });
    expect([200, 204, 404], await removed.text()).toContain(removed.status());
  }
  await page.context().addCookies([{ name: 'axio_mode', value: 'personal', url: ORIGIN }]);
});

test('a full load in Work mode renders the page once, not a second time for the mode', async ({ page }) => {
  const { taskId } = await workTrd(page, 'nav-render-once');
  const rsc = renders(page);
  await page.goto(`/tasks/${taskId}`);
  await expect(views(page)).toBeVisible();
  await page.waitForLoadState('networkidle');
  // Before the fix, hydration read the mode as Personal and asked for the page again.
  expect(rsc.list()).toEqual([]);
});

test('Home → Review → Completed → Active stays on Home, with the overlap explained', async ({ page }) => {
  await workTrd(page, 'nav-filters');
  // Its review is read with its details: pending, while WE-ADP already says DONE.
  expect((await page.request.post('/api/work/trds/demo--demo-000000-004', { headers, data: {} })).status()).toBe(200);
  await page.goto('/');
  const filters = page.getByRole('group', { name: 'Filter by status' });
  const table = page.getByRole('table', { name: 'Assigned TRDs' });
  await filters.getByRole('button', { name: /^Review/ }).click();
  await expect(table).toContainText('DEMO-000000-003');
  await expect(table).toContainText('DEMO-000000-004');
  await expect(page.getByTestId('filter-overlap')).toContainText(/Review overlaps Active and Completed: \d+ active, \d+ completed in WE-ADP/);
  await filters.getByRole('button', { name: /^Completed/ }).click();
  await expect(table).toContainText('DEMO-000000-004');
  await filters.getByRole('button', { name: /^Active/ }).click();
  await expect(table).toContainText('DEMO-000000-001');
  await expect(table).not.toContainText('DEMO-000000-004');
  expect(new URL(page.url()).pathname).toBe('/');
  // A search with no result says so and offers a way out.
  await page.getByRole('searchbox', { name: 'Search TRDs' }).fill('no-such-trd');
  await expect(page.getByTestId('no-match')).toContainText('No TRD matches “no-such-trd” in Active.');
  await page.getByTestId('no-match').getByRole('button', { name: 'Clear search' }).click();
  await expect(table).toContainText('DEMO-000000-001');
});

test('Home → existing TRD → Agent → Verify, then Verify → Changes → Agent → Terminal, with Back', async ({ page }) => {
  const { taskId } = await workTrd(page, 'nav-views');
  await page.goto('/');
  await page.getByTestId('continue-working').getByRole('link', { name: 'Continue DEMO-000000-001' }).click();
  await expect(page).toHaveURL(new RegExp(`/tasks/${taskId}`));
  for (const name of ['Agent', 'Verify', 'Changes', 'Agent', 'Terminal'] as const) {
    await taskView(page, name);
    expect(new URL(page.url()).pathname).toBe(`/tasks/${taskId}`);
    await expect(page.getByTestId('trd-bar')).toBeVisible();
  }
  // Back walks the views this tab chose, and stays on the task.
  await page.goBack();
  await expect(views(page).getByRole('tab', { name: 'Agent', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.goBack();
  await expect(views(page).getByRole('tab', { name: 'Changes', exact: true })).toHaveAttribute('aria-selected', 'true');
  expect(new URL(page.url()).pathname).toBe(`/tasks/${taskId}`);
  await page.goForward();
  await expect(views(page).getByRole('tab', { name: 'Agent', exact: true })).toHaveAttribute('aria-selected', 'true');
});

test('Workspace → Settings → Close keeps the view; Refresh restores the view, drawer section and draft', async ({ page }) => {
  const { taskId } = await workTrd(page, 'nav-restore');
  await page.goto(`/tasks/${taskId}`);
  await taskView(page, 'Verify');
  await page.keyboard.press('Control+,');
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await expect(settings).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();
  await expect(views(page).getByRole('tab', { name: 'Verify', exact: true })).toHaveAttribute('aria-selected', 'true');
  expect(new URL(page.url()).pathname).toBe(`/tasks/${taskId}`);

  await taskView(page, 'Agent');
  await taskDetails(page, 'Checks');
  const composer = page.locator('[data-composer="main"] textarea');
  await composer.fill('Unsent question about the rounding rule');
  await page.reload();
  await expect(views(page).getByRole('tab', { name: 'Agent', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('[data-composer="main"] textarea')).toHaveValue('Unsent question about the rounding rule');
  await expect(page.getByRole('complementary', { name: 'Task details' }).getByRole('tab', { name: 'Checks', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.locator('[data-composer="main"] textarea').fill('');
});

test('two tabs keep their own tasks; a mode switch in one is explained in the other, with one click back', async ({ page, context }) => {
  const first = await workTrd(page, 'nav-two-tabs');
  const second = await workTrd(page, 'nav-two-tabs', 'DEMO-000000-002', first.projectId);
  await page.goto(`/tasks/${first.taskId}?view=verify`);
  const other = await context.newPage();
  await other.goto(`/tasks/${second.taskId}?view=changes`);
  await expect(views(other).getByRole('tab', { name: 'Changes', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.bringToFront();
  await page.reload();
  await expect(views(page).getByRole('tab', { name: 'Verify', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('trd-bar')).toContainText('DEMO-000000-001');
  await expect(other.getByTestId('trd-bar')).toContainText('DEMO-000000-002');

  // The mode is one per browser: the other tab switches to Personal, and this one follows
  // when used again. It says why, and Switch back returns to the same task and view.
  await other.getByRole('group', { name: 'Context' }).getByRole('button', { name: 'Personal' }).click();
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByTestId('followed-other-tab')).toContainText('Another Axio tab switched to Personal');
  expect(new URL(page.url()).pathname).toBe(`/tasks/${first.taskId}`);
  await page.getByRole('button', { name: 'Switch back to Work' }).click();
  await expect(views(page).getByRole('tab', { name: 'Verify', exact: true })).toHaveAttribute('aria-selected', 'true');
  await other.close();
});

test('background TRD loading never moves the person: opening a workspace while the TRD page refreshes', async ({ page }) => {
  const { taskId } = await workTrd(page, 'nav-background');
  await page.goto('/work/demo--demo-000000-001');
  await page.getByRole('button', { name: 'Resume workspace' }).first().click();
  await expect(page).toHaveURL(new RegExp(`/tasks/${taskId}`));
  // Wait past the background refresh and the sidebar's polling: still here.
  await page.waitForTimeout(4000);
  expect(new URL(page.url()).pathname).toBe(`/tasks/${taskId}`);
  await expect(views(page)).toBeVisible();
});

test('a sign-in that ended explains itself, and the launcher link returns to the same page', async ({ page, context }) => {
  const { taskId } = await workTrd(page, 'nav-signed-out');
  await page.goto(`/tasks/${taskId}?view=verify`);
  await expect(views(page)).toBeVisible();
  await context.clearCookies({ name: 'ax_workbench' });
  await page.reload();
  await expect(page.getByTestId('signed-out')).toContainText('Open Axio with the link its launcher printed.');
  await page.goto(`/unlock?token=${TOKEN}`);
  await expect(page).toHaveURL(`${ORIGIN}/tasks/${taskId}?view=verify`);
  await expect(views(page).getByRole('tab', { name: 'Verify', exact: true })).toHaveAttribute('aria-selected', 'true');
  // Only once: the next unlock goes Home as before.
  await page.goto(`/unlock?token=${TOKEN}`);
  await expect(page).toHaveURL(`${ORIGIN}/`);
});

test('completed in WE-ADP with incomplete local evidence: both shown, no implement step, archive is local', async ({ page }) => {
  const { taskId, key } = await workTrd(page, 'nav-reconcile', 'DEMO-000000-004');
  await page.goto(`/tasks/${taskId}`);
  await taskDetails(page, 'Task');
  const notice = page.getByRole('complementary', { name: 'Task details' }).getByTestId('reconcile');
  await expect(notice).toContainText('Completed in WE-ADP');
  await expect(notice).toContainText('Local verification evidence incomplete: 0 of 3 criteria verified locally.');
  await expect(notice).toContainText('review is still pending');
  await expect(page.getByTestId('drawer-next')).toHaveCount(0);
  await expect(notice.getByRole('link', { name: 'Review evidence' })).toHaveAttribute('href', `/work/${key}?view=verify`);
  await expect(notice.getByRole('link', { name: 'Continue local verification' })).toHaveAttribute('href', `/tasks/${taskId}?view=verify`);

  // The TRD page offers evidence, never "Resume workspace" as the next thing to build.
  await page.goto(`/work/${key}`);
  await expect(page.getByTestId('next-action')).toHaveText('Review evidence');
  const main = page.getByRole('main').getByTestId('reconcile');
  await expect(main).toContainText('Completed in WE-ADP');

  // Archive locally: WE-ADP's status is unchanged; it leaves Review; Restore brings it back.
  await main.getByRole('button', { name: 'Archive locally' }).click();
  await expect(main).toHaveAttribute('data-state', 'archived');
  const record = await (await page.request.get(`/api/work/trds/${key}`)).json() as { record: { remote: { status: string } } };
  expect(record.record.remote.status).toBe('DONE');
  await page.goto('/');
  await page.getByRole('group', { name: 'Filter by status' }).getByRole('button', { name: /^Review/ }).click();
  await expect(page.getByRole('table', { name: 'Assigned TRDs' })).not.toContainText('DEMO-000000-004');
  await page.goto(`/work/${key}`);
  await page.getByRole('main').getByTestId('reconcile').getByRole('button', { name: 'Restore from archive' }).click();
  await expect(page.getByRole('main').getByTestId('reconcile')).toHaveAttribute('data-state', 'done-incomplete');
});

test('Verify runs detected checks by module, stops, retries, explains a failure and attaches evidence', async ({ page }) => {
  test.setTimeout(150_000);
  // DEMO-000000-002: its one criterion takes the evidence; work.spec uses -001 on its own.
  const { taskId } = await workTrd(page, 'nav-checks', 'DEMO-000000-002');
  await page.goto(`/tasks/${taskId}?view=verify`);
  const checks = page.getByTestId('verify-checks');
  await expect(checks).toContainText('Project checks detected');
  await expect(checks).toContainText('Choose which checks to enable.');
  // The missing declaration is a diagnostic, not the headline.
  await expect(page.getByTestId('checks-diagnostics')).not.toHaveAttribute('open', '');
  const wrapper = windows ? 'gradlew.bat' : './gradlew';

  // Module selection, then enable one module's test: the dialog shows the exact command and folder.
  await checks.getByLabel('Module').selectOption(':orders');
  await expect(checks.locator('[data-check]')).toHaveCount(2);
  const orders = checks.locator('[data-check="gradle:orders:test"]');
  await expect(orders).toContainText(`${wrapper} :orders:test`);
  await orders.getByRole('button', { name: 'Enable…' }).click();
  const approve = page.getByTestId('approve-action');
  await expect(approve).toContainText(`${wrapper} :orders:test`);
  await expect(approve).toContainText('nav-checks');
  await approve.getByRole('button', { name: /Approve and start/ }).click();
  await expect(orders.getByTestId('check-outcome')).toHaveText('Passed · exit 0', { timeout: 30_000 });
  await expect(orders.getByLabel('Output of Test orders', { exact: true })).toContainText('BUILD SUCCESSFUL in 1s');

  // Attach the passing run to a criterion: recorded by the server, stamped with the tree.
  await orders.getByRole('button', { name: 'Attach evidence' }).click();
  await orders.getByTestId('attach-evidence').getByRole('button', { name: 'Record evidence' }).click();
  await expect(orders.getByTestId('attach-evidence')).toContainText('Recorded for AC-01.');
  await expect(page.getByText(/1 of 1 verified|1\/1/).first()).toBeVisible();

  // A failing module: View failure and Ask AI to investigate (a draft, never sent).
  await checks.getByLabel('Module').selectOption(':failing');
  const failing = checks.locator('[data-check="gradle:failing:test"]');
  await failing.getByRole('button', { name: 'Enable…' }).click();
  await page.getByTestId('approve-action').getByRole('button', { name: /Approve and start/ }).click();
  await expect(failing.getByTestId('check-outcome')).toHaveText('Failed · exit 1', { timeout: 30_000 });
  await failing.getByRole('button', { name: 'View failure' }).click();
  await expect(failing.locator('[data-failure]').first()).toContainText('FAILED');
  await failing.getByRole('button', { name: 'Ask AI to investigate' }).click();
  await expect(views(page).getByRole('tab', { name: 'Agent', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('[data-composer="main"] textarea')).toHaveValue(/The check `.*:failing:test` failed \(exit code 1\)/);
  await page.locator('[data-composer="main"] textarea').fill('');
  // Nothing was sent: asking created no session.
  const sessions = await (await page.request.get(`/api/sessions?task=${taskId}`)).json() as { sessions?: unknown[] };
  expect(sessions.sessions ?? []).toEqual([]);

  // Stop a running check, then it can be run again.
  await taskView(page, 'Verify');
  await checks.getByLabel('Module').selectOption(':slow');
  const slow = checks.locator('[data-check="gradle:slow:test"]');
  await slow.getByRole('button', { name: 'Enable…' }).click();
  await page.getByTestId('approve-action').getByRole('button', { name: /Approve and start/ }).click();
  await expect(slow.getByTestId('check-outcome')).toHaveText('Running', { timeout: 15_000 });
  await slow.getByRole('button', { name: 'Stop' }).click();
  await expect(slow.getByTestId('check-outcome')).toHaveText(/^(Stopped|Failed)/, { timeout: 20_000 });
  await expect(slow.getByRole('button', { name: /Retry|Run again/ })).toBeEnabled();

  // Run selected: two enabled checks, one after the other.
  await checks.getByLabel('Module').selectOption('all');
  await checks.getByRole('checkbox', { name: 'Select Test orders' }).check();
  await checks.getByRole('checkbox', { name: 'Select Test failing' }).check();
  await checks.getByRole('button', { name: /Run selected \(2\)/ }).click();
  await expect(checks.getByRole('status').filter({ hasText: '1 waiting' })).toBeVisible();
  await expect(checks.getByRole('status').filter({ hasText: 'waiting' })).toHaveCount(0, { timeout: 30_000 });
  await expect(checks.locator('[data-outcome="running"]')).toHaveCount(0, { timeout: 30_000 });
  await expect(failing.getByTestId('check-outcome')).toHaveText('Failed · exit 1');
  await expect(orders.getByTestId('check-outcome')).toHaveText('Passed · exit 0');
});

test('a unit test run never satisfies a criterion that asks for the browser', async ({ page }) => {
  test.setTimeout(90_000);
  const { taskId } = await workTrd(page, 'nav-browser-rule', 'DEMO-000000-004');
  await page.goto(`/tasks/${taskId}?view=verify`);
  const orders = page.getByTestId('verify-checks').locator('[data-check="gradle:orders:test"]');
  await orders.getByRole('button', { name: 'Enable…' }).click();
  await page.getByTestId('approve-action').getByRole('button', { name: /Approve and start/ }).click();
  await expect(orders.getByTestId('check-outcome')).toHaveText('Passed · exit 0', { timeout: 30_000 });
  await orders.getByRole('button', { name: 'Attach evidence' }).click();
  const attach = orders.getByTestId('attach-evidence');
  await attach.getByLabel('Criterion').selectOption('AC-02');
  await attach.getByRole('button', { name: 'Record evidence' }).click();
  await expect(attach.getByRole('alert')).toContainText('This criterion asks for a browser check.');
});

test('Verify finds JUnit reports a build already wrote, shows their age, and maps one to a criterion', async ({ page }) => {
  const { taskId, root } = await workTrd(page, 'nav-reports', 'DEMO-000000-002');
  const folder = join(root, 'orders', 'build', 'test-results', 'test');
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, 'TEST-com.example.OrderTest.xml'), [
    '<?xml version="1.0"?>',
    '<testsuite name="com.example.OrderTest" tests="2" timestamp="2026-12-18T01:02:03" time="1.25">',
    '  <testcase classname="com.example.OrderTest" name="savesOrder" time="0.5"/>',
    '  <testcase classname="com.example.OrderTest" name="roundsTotal" time="0.7"><failure message="expected 10 but was 9">trace</failure></testcase>',
    '</testsuite>',
  ].join('\n'));
  await page.goto(`/tasks/${taskId}?view=verify`);
  await page.getByRole('button', { name: 'Find test reports' }).click();
  const found = page.getByTestId('found-reports');
  const row = found.getByRole('row').filter({ hasText: 'com.example.OrderTest' });
  await expect(row).toContainText(':orders');
  await expect(row).toContainText('1.3 s');
  // A report never counts as current: its revision is not recorded.
  await expect(row).toContainText('Revision unknown');
  await found.getByRole('button', { name: 'Map 1 report to criteria' }).click();
  await page.getByLabel('Test for AC-01').selectOption({ label: '✓ OrderTest.savesOrder' });
  await page.getByRole('button', { name: 'Record 1 result' }).click();
  await expect(page.getByRole('button', { name: /^AC-01 .* Passed$/ })).toBeVisible();
  const stored = await (await page.request.get('/api/work/trds/demo--demo-000000-002')).json() as { record: { local: { results: Record<string, { state: string; evidence: { text: string; category?: string }[] }> } } };
  const result = stored.record.local.results['AC-01']!;
  expect(result.state).toBe('passed');
  expect(result.evidence.at(-1)!.category).toBe('junit');
  expect(result.evidence.at(-1)!.text).toMatch(/found in the project, module :orders; report written .*; revision not recorded in the report/);
});
