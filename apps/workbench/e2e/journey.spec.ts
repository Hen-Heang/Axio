import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { HOME, ORIGIN, REPOS, advance, breadcrumb, expectLifecycle, freshRepo, openAddProject, openAdvanced, seed, taskDetails, taskView, unlock } from './support';

/** The task workspace header: project link, title and the task's status. */
function taskHeader(page: Page) {
  return page.getByRole('main').locator('header').filter({ has: page.getByRole('heading', { level: 1 }) });
}

async function axe(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  return result.violations.map(violation => `${violation.id}: ${violation.nodes.map(node => node.target.join(' ')).join(', ')}`);
}

function git(root: string, ...args: string[]) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  expect(result.status, result.stderr).toBe(0);
}

test.beforeEach(async ({ page }) => {
  await unlock(page);
});

test('adding a project explains every refusal, then lists the project', async ({ page }) => {
  const root = await freshRepo('journey');
  await page.goto('/projects');
  let dialog = await openAddProject(page);
  const path = dialog.getByLabel('Project folder');
  const name = dialog.getByLabel('Name (optional)');
  const add = dialog.getByRole('button', { name: 'Add project' });
  const error = dialog.getByRole('alert');

  // The data home exists once anything is stored; create it so this test does not depend on order.
  await mkdir(HOME, { recursive: true });
  const file = join(REPOS, 'not-a-directory.txt');
  await writeFile(file, 'x');
  const refusals: [string, RegExp][] = [
    ['orders-service', /Use an absolute path/],
    [join(REPOS, 'does-not-exist'), /No directory exists at that path/],
    [file, /That path is a file, not a directory/],
    [HOME, /belongs to Axio’s own records/],
  ];
  for (const [input, message] of refusals) {
    await path.fill(input);
    await add.click();
    await expect(error).toHaveText(message);
    await expect(path).toHaveAttribute('aria-invalid', 'true');
  }

  // The name follows the folder until it is edited.
  await path.fill(root);
  await expect(name).toHaveValue(basename(root));
  await name.fill('Journey service');
  await add.click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Added Journey service')).toBeVisible();
  const listed = page.getByRole('main').getByRole('link', { name: /Journey service/ });
  await expect(listed).toBeVisible();
  await expect(listed).toContainText('0 open');
  // The list shows a shortened path; the full one is its title, and the copy button copies it.
  await expect(listed.getByTitle(root, { exact: true })).toHaveCount(1);

  dialog = await openAddProject(page);
  await path.fill(root);
  await add.click();
  await expect(error).toHaveText(/already added as “Journey service”/);
  // Cancel leaves everything as it was, and focus goes back to the button that opened it.
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('main').getByRole('button', { name: 'Add project' })).toBeFocused();
  await expect(page.getByRole('main').getByRole('link', { name: /Journey service/ })).toHaveCount(1);
});

test('a task goes from creation through edits, and every change survives a reload', async ({ page }) => {
  const { project } = await seed(page, 'Lifecycle service');
  await page.goto(`/projects/${project.id}`);

  await expect(page.getByRole('heading', { name: 'Lifecycle service', level: 1 })).toBeVisible();
  await expect(page.getByText('No tasks for this project yet.')).toBeVisible();
  await expect(page.getByText('Java sources live in src/main/java')).toBeVisible();

  // With no tasks the form is already open. The browser refuses an empty title.
  await page.getByRole('button', { name: 'Create task' }).click();
  await expect(page).toHaveURL(new RegExp(`/projects/${project.id}$`));

  await page.getByLabel('Title').fill('Add order cancellation');
  await page.getByLabel('Description').fill('Cancel before shipping.\nService layer only.');
  await page.getByLabel('Acceptance checks').fill('Unit tests pass\n\nNo unrelated edits\n');
  await page.getByRole('button', { name: 'Create task' }).click();

  await expect(page).toHaveURL(/\/tasks\/task-[0-9a-f]{10}$/);
  const taskUrl = page.url();
  const main = page.getByRole('main');
  await expect(page.getByRole('heading', { name: 'Add order cancellation', level: 1 })).toBeVisible();
  // The task reads as text first, not as a form: Details → Overview.
  await taskDetails(page, 'Overview');
  await expect(main).toContainText('Service layer only.');
  await expect(page.getByLabel('Description')).toHaveCount(0);
  // Details → Context: the lifecycle as one line, and the one permitted next step.
  await expectLifecycle(page, 'Requirement', 1);
  await expect(page.getByRole('button', { name: 'Load task context' })).toBeVisible();

  await taskDetails(page, 'Overview');
  await page.getByRole('button', { name: 'Edit task' }).click();
  await expect(page.getByLabel('Description')).toHaveValue('Cancel before shipping.\nService layer only.');
  // Only the current phase and the lifecycle's permitted next step are offered.
  const phase = page.getByLabel('Phase');
  await expect(phase.locator('option')).toHaveText(['Requirement (current)', 'Load context']);
  await expect(page.getByLabel('Check 1 text')).toHaveValue('Unit tests pass');
  await expect(page.getByLabel('Check 2 text')).toHaveValue('No unrelated edits');
  await expect(page.getByLabel('Check 1 state')).toHaveValue('unrun');
  await expect(page.getByLabel('Check 3 text')).toHaveCount(0);
  // The next step lives in Details → Context, a different tab from this form, so it cannot race it.
  await expect(page.getByRole('button', { name: 'Load task context' })).toHaveCount(0);

  await phase.selectOption('load-context');
  await page.getByLabel('Status').selectOption('blocked');
  await page.getByLabel('Check 1 state').selectOption('passed');
  await page.getByLabel('Check 2 state').selectOption('failed');
  await page.getByLabel('New acceptance check').fill('Docs updated');
  await page.getByLabel('New acceptance check').press('Enter');
  await expect(page.getByLabel('Check 3 text')).toHaveValue('Docs updated');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Saved / })).toBeVisible();
  await expect(page.getByLabel('Title')).toHaveCount(0);

  await page.reload();
  await expectLifecycle(page, 'Load context', 2);
  await expect(taskHeader(page)).toContainText('Blocked');
  await taskDetails(page, 'Overview');
  const checks = page.getByRole('region', { name: 'Acceptance checks' }).getByRole('listitem');
  await expect(checks).toHaveText([/Unit tests pass\s*Passed/, /No unrelated edits\s*Failed/, /Docs updated\s*Unrun/]);
  await page.getByRole('button', { name: 'Edit task' }).click();
  await expect(page.getByLabel('Phase').locator('option')).toHaveText(['Load context (current)', 'Investigate']);
  await expect(page.getByLabel('Status')).toHaveValue('blocked');
  await expect(page.getByLabel('Check 1 state')).toHaveValue('passed');
  await expect(page.getByLabel('Check 2 state')).toHaveValue('failed');
  await expect(page.getByLabel('Check 3 state')).toHaveValue('unrun');

  // Removing a check and saving removes it for good.
  await page.getByRole('button', { name: 'Remove' }).nth(1).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Saved / })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Edit task' }).click();
  await expect(page.getByLabel('Check 2 text')).toHaveValue('Docs updated');
  await expect(page.getByLabel('Check 3 text')).toHaveCount(0);
  await page.getByRole('button', { name: 'Cancel' }).click();

  // The next step is one click, without the form.
  await taskDetails(page, 'Context');
  await page.getByRole('button', { name: 'Start investigating' }).click();
  await expectLifecycle(page, 'Investigate', 3);

  // The project, the project list and the task list summarise the task truthfully.
  await taskHeader(page).getByRole('link', { name: 'Lifecycle service' }).click();
  const row = page.getByRole('main').getByRole('link', { name: /Add order cancellation/ });
  await expect(row).toContainText('Blocked');
  await expect(row).toContainText('Investigate · 1/2 checks marked passed');
  await breadcrumb(page).getByRole('link', { name: 'Projects' }).click();
  await expect(page.getByRole('main').getByRole('link', { name: /Lifecycle service/ })).toContainText('1 open');
  await page.goto(`/tasks?status=blocked&project=${project.id}`);
  await expect(page.getByRole('main').getByRole('link', { name: /Add order cancellation/ })).toBeVisible();
  await page.goto(`/tasks?status=done&project=${project.id}`);
  await expect(page.getByText('No tasks match these filters')).toBeVisible();

  await page.goto(taskUrl);
  await expect(page.getByRole('heading', { name: 'Add order cancellation', level: 1 })).toBeVisible();
});

test('the task Changes panel reads selected Git diffs without changing the repository', async ({ page }) => {
  const root = await freshRepo('changes');
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.name', 'Axio E2E');
  git(root, 'config', 'user.email', 'axio@example.invalid');
  git(root, 'config', 'commit.gpgsign', 'false');
  await writeFile(join(root, 'app.ts'), 'export const value = 1;\n');
  git(root, 'add', '--', 'pom.xml', 'app.ts');
  git(root, 'commit', '-q', '-m', 'initial');
  await writeFile(join(root, 'app.ts'), 'export const value = 2;\n');
  git(root, 'add', '--', 'app.ts');
  await writeFile(join(root, 'app.ts'), 'export const value = 3;\n');
  await writeFile(join(root, 'new.ts'), 'export const created = true;\n');
  await writeFile(join(root, '.env.local'), 'synthetic-secret=never-render-this\n');

  const { task } = await seed(page, 'Changes service', { root, task: { title: 'Inspect task changes' } });
  await page.goto(`/tasks/${task!.id}`);
  await taskView(page, 'Changes');
  const panel = page.getByRole('region', { name: 'Changes' });
  await expect(panel.getByText(/Read-only Git snapshot · main/)).toBeVisible();
  await expect(panel.getByRole('button', { name: /app\.ts/ })).toBeVisible();
  await expect(panel.getByRole('button', { name: /new\.ts/ })).toBeVisible();
  await expect(panel.getByText('.env.local')).toHaveCount(0);

  const trackedFile = panel.getByRole('button', { name: /app\.ts/ });
  await trackedFile.focus();
  await page.keyboard.press('Enter');
  await expect(panel.getByRole('region', { name: 'Staged diff', exact: true })).toContainText('value = 2');
  await expect(panel.getByRole('region', { name: 'Unstaged diff', exact: true })).toContainText('value = 3');

  await panel.getByRole('button', { name: /new\.ts/ }).click();
  await expect(panel.getByRole('region', { name: 'Untracked diff', exact: true })).toContainText('+export const created = true;');
  const status = spawnSync('git', ['status', '--porcelain=v1'], { cwd: root, encoding: 'utf8' });
  expect(status.status).toBe(0);
  expect(status.stdout).toContain('MM app.ts');
  expect(status.stdout).toContain('?? new.ts');
});

test('an attached CLI result becomes stale when the checkout changes', async ({ page }) => {
  const root = await freshRepo('verification');
  const declaration = await readFile(new URL('../../../.ax/project.yaml', import.meta.url), 'utf8');
  await mkdir(join(root, '.ax'));
  await writeFile(join(root, '.ax', 'project.yaml'), declaration
    .replace('test: npm test', 'test: node check.mjs')
    .replace(/^(  (?:build|lint|typecheck|integration_tests|security):) true$/gm, '$1 false'));
  await writeFile(join(root, 'package.json'), '{"name":"verification-demo"}');
  await writeFile(join(root, 'check.mjs'), 'process.exit(0);\n');
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.name', 'Axio E2E');
  git(root, 'config', 'user.email', 'axio@example.invalid');
  git(root, 'config', 'commit.gpgsign', 'false');
  git(root, 'add', '--', '.');
  git(root, 'commit', '-q', '-m', 'initial');

  const cli = new URL('../../../packages/cli/dist/index.js', import.meta.url);
  const { fileURLToPath } = await import('node:url');
  const run = spawnSync(process.execPath, [fileURLToPath(cli), 'quality', '--execute'], { cwd: root, encoding: 'utf8' });
  expect(run.stdout, run.stderr).toContain('Status: PASSED');
  const runId = run.stdout.match(/run-[a-f0-9-]{36}/)?.[0];
  expect(runId).toBeDefined();

  const { task } = await seed(page, 'Verification demo', { root, task: { title: 'Verify the demo' } });
  await page.goto(`/tasks/${task!.id}`);
  await taskView(page, 'Verify');
  // A Personal task: attaching a CLI run is under Advanced; its result shows in each check's row.
  const panel = page.getByRole('region', { name: 'Project checks' });
  await openAdvanced(page);
  await page.getByLabel('CLI run ID').fill(runId!);
  await page.getByRole('button', { name: 'Attach CLI run' }).click();
  await expect(panel.getByText(/Matches the current clean commit/)).toBeVisible();
  await expect(page.getByTestId('check-state-unit_tests')).toHaveText('Passed');
  await expect(panel.locator('[data-check="unit_tests"]')).toContainText('exit 0');
  await expect(panel.getByText(/attached from AX CLI/)).toBeVisible();
  await writeFile(join(root, 'check.mjs'), 'process.exit(1);\n');
  await page.reload();
  await expect(panel.getByText(/Stale: the working tree has changed/)).toBeVisible();
});

test('an approved implementation is compared with its baseline, verified, accepted and handed off', async ({ page }) => {
  const root = await freshRepo('v04-flow');
  const declaration = await readFile(new URL('../../../.ax/project.yaml', import.meta.url), 'utf8');
  await mkdir(join(root, '.ax'));
  await writeFile(join(root, '.ax', 'project.yaml'), declaration
    .replace('test: npm test', 'test: node check.mjs')
    .replace(/^(  (?:build|lint|typecheck|integration_tests|security):) true$/gm, '$1 false'));
  await writeFile(join(root, '.gitignore'), '.ax/runs/\n');
  await writeFile(join(root, 'package.json'), '{"name":"v04-flow"}');
  await writeFile(join(root, 'check.mjs'), "import { existsSync } from 'node:fs';\nconsole.log('checking ok.txt');\nprocess.exit(existsSync('ok.txt') ? 0 : 1);\n");
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.name', 'Axio E2E');
  git(root, 'config', 'user.email', 'axio@example.invalid');
  git(root, 'config', 'commit.gpgsign', 'false');
  git(root, 'add', '--', '.');
  git(root, 'commit', '-q', '-m', 'initial');
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim();

  const { task } = await seed(page, 'V04 flow', { root, task: { title: 'Create ok.txt', checks: ['The check passes'] } });
  await advance(page, task!.id, ['load-context', 'investigate', 'plan', 'implement']);
  await page.goto(`/tasks/${task!.id}`);

  // An implementation session: chosen as Implement; Claude Code is not offered, approval is explicit.
  await page.getByRole('group', { name: 'Suggested starts' }).getByRole('button', { name: 'Implement' }).click();
  await expect(page.getByLabel('Assistant')).toHaveValue('manual');
  await expect(page.getByLabel('Assistant')).toBeDisabled();
  // Personal: the Claude Code Terminal is the default when Claude Code is on; Manual is chosen.
  await page.getByRole('radio', { name: /^Manual/ }).check();
  const startButton = page.getByRole('button', { name: 'Approve and start' });
  await expect(startButton).toBeDisabled();
  await page.getByRole('checkbox', { name: /I approve changes to this project/ }).check();
  await startButton.click();
  await expect(page.getByText(/^Implementation · approved/)).toBeVisible();

  // The person's own client makes the change.
  await writeFile(join(root, 'ok.txt'), 'done\n');
  await taskView(page, 'Changes');
  const changes = page.getByRole('region', { name: 'Changes' });
  await changes.getByRole('button', { name: 'Refresh' }).click();
  await expect(changes.getByText(/Compared with the baseline recorded/)).toBeVisible();
  await expect(changes.getByRole('button', { name: /ok\.txt/ })).toContainText('new since baseline');

  // Run the reviewed plan.
  await taskView(page, 'Verify');
  const verification = page.getByRole('region', { name: 'Project checks' });
  await verification.getByRole('button', { name: 'Run all project checks…' }).click();
  await verification.getByRole('button', { name: 'Run now' }).click();
  await expect(verification.getByRole('status')).toContainText(/Recorded run-[0-9a-f-]{36}/);
  await expect(verification.getByText('Matches the current working tree')).toBeVisible();

  // Link the check to the gate; it is now verified by the run and the task can be accepted.
  await openAdvanced(page);
  const reviewPanel = page.getByRole('region', { name: 'Review and acceptance' });
  await reviewPanel.getByLabel('Evidence for The check passes').selectOption({ label: 'Gate: Unit tests' });
  await expect(reviewPanel.getByRole('list', { name: 'Acceptance checks' })).toContainText('Passed · by gate Unit tests');
  await reviewPanel.getByRole('button', { name: 'Accept' }).click();
  await expect(reviewPanel.getByText(/Accepted on .* every check verified by a recorded run/)).toBeVisible();

  // The evidence cards (Details → Review): each observed, each naming its source.
  await page.reload();
  await taskDetails(page, 'Review');
  const evidence = page.getByRole('region', { name: 'Evidence', exact: true });
  const changed = evidence.getByRole('region', { name: 'Changed files' });
  await expect(changed).toContainText('Observed by Axio');
  await expect(changed.getByRole('list', { name: 'Changed files' })).toContainText('ok.txt');
  await expect(changed).toContainText('Source: Git status of V04 flow, branch main');
  await expect(changed).toContainText('compared with the baseline recorded at approval');
  // The manual gates did not run, so the run is incomplete, not a pass.
  const gates = evidence.getByRole('region', { name: 'Project checks: incomplete' });
  const gateList = gates.getByRole('list', { name: 'Gate results' });
  await expect(gateList).toContainText(/Unit tests\s*Passed/);
  await expect(gateList).toContainText(/Human approval\s*Not run/);
  await expect(gates).toContainText(/Source: Quality run run-[0-9a-f-]{36} · run from Axio/);
  await expect(evidence.getByRole('region', { name: 'Acceptance checklist' })).toContainText('Observed: gate Unit tests');
  // Open Handoff lands on the Handoff section of the Verify view, with focus there.
  await evidence.getByRole('region', { name: 'Ready to hand off' }).getByRole('button', { name: 'Open Handoff' }).click();
  await expect(page.getByRole('tablist', { name: 'Workspace view' }).getByRole('tab', { name: 'Tests' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { name: 'Handoff', exact: true })).toBeFocused();
  expect(await axe(page), 'task page with evidence cards').toEqual([]);

  await taskView(page, 'Verify');
  const handoffPanel = page.getByRole('region', { name: 'Handoff' });
  await handoffPanel.getByRole('button', { name: 'Prepare handoff' }).click();
  const markdown = handoffPanel.getByLabel('Handoff Markdown', { exact: true });
  await expect(markdown).toContainText('Status: complete');
  await expect(markdown).toContainText('- ok.txt');

  // Nothing was committed or staged.
  expect(spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim()).toBe(head);
  expect(spawnSync('git', ['diff', '--cached', '--name-only'], { cwd: root, encoding: 'utf8' }).stdout.trim()).toBe('');
});

test('home opens on the most recently changed open task', async ({ page }) => {
  const { task } = await seed(page, 'Home service', { task: { title: 'Most recent work' } });
  await page.goto('/');
  const resume = page.getByRole('list', { name: 'Continue working' });
  await expect(resume).toContainText('Most recent work');
  await expect(resume).toContainText('Home service');
  // A task without a conversation is listed as a task, and opens the task.
  await resume.getByRole('link', { name: /Task: Most recent work/ }).click();
  await expect(page).toHaveURL(new RegExp(`/tasks/${task!.id}$`));
});

test('a failure path is offered as a return, separately from the next step', async ({ page }) => {
  const { task } = await seed(page, 'Failure path service', { task: { title: 'Verify me' } });
  await advance(page, task!.id, ['load-context', 'investigate', 'plan', 'implement', 'verify']);
  await page.goto(`/tasks/${task!.id}`);
  await taskDetails(page, 'Context');
  await expect(page.getByRole('button', { name: 'Review the changes' })).toBeVisible();
  await page.getByRole('button', { name: 'Return to Implement' }).click();
  await expectLifecycle(page, 'Implement', 5);
});

test('the server refuses a phase skip even if a request asks for one', async ({ page }) => {
  const { task } = await seed(page, 'Skip service', { task: { title: 'Try to skip' } });
  const skipped = await page.request.patch(`/api/tasks/${task!.id}`, { headers: { origin: ORIGIN }, data: { phase: 'implement' } });
  expect(skipped.status()).toBe(400);
  expect(((await skipped.json()) as { error: string }).error).toMatch(/does not permit moving/);
  await page.goto(`/tasks/${task!.id}`);
  await expectLifecycle(page, 'Requirement', 1);
});

test('a save that fails shows why and keeps what was typed', async ({ page }) => {
  const { task } = await seed(page, 'Failure service', { task: { title: 'Will fail to save' } });
  await page.goto(`/tasks/${task!.id}`);
  await taskDetails(page, 'Overview');
  await page.getByRole('button', { name: 'Edit task' }).click();
  await page.route(`**/api/tasks/${task!.id}`, route => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"The task could not be saved."}' }));
  await page.getByLabel('Title').fill('Edited but not saved');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('The task could not be saved.');
  await expect(page.getByLabel('Title')).toHaveValue('Edited but not saved');
  await page.unroute(`**/api/tasks/${task!.id}`);
});

test('a phase move that fails says why and leaves the task where it was', async ({ page }) => {
  const { task } = await seed(page, 'Move failure service', { task: { title: 'Will fail to move' } });
  await page.goto(`/tasks/${task!.id}`);
  await page.route(`**/api/tasks/${task!.id}`, route => route.fulfill({ status: 409, contentType: 'application/json', body: '{"error":"The task changed since this page loaded."}' }));
  await taskDetails(page, 'Context');
  await page.getByRole('button', { name: 'Load task context' }).click();
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('The task changed since this page loaded.');
  await expectLifecycle(page, 'Requirement', 1);
  await page.unroute(`**/api/tasks/${task!.id}`);
});

test('a missing task or project is a not-found page', async ({ page }) => {
  for (const path of ['/tasks/task-0000000000', '/projects/nobody-000000']) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(404);
    await expect(page.getByRole('heading', { name: 'Not found' })).toBeVisible();
  }
});

test('a damaged record is reported on the page, not hidden', async ({ page }) => {
  const { project } = await seed(page, 'Damaged service', { task: { title: 'Still readable' } });
  const damaged = join(HOME, 'tasks', 'task-damaged.json');
  await writeFile(damaged, '{ this is not json');
  try {
    for (const path of [`/projects/${project.id}`, '/', '/tasks']) {
      await page.goto(path);
      await expect(page.getByRole('main').getByRole('alert'), path).toContainText('Some stored records could not be read');
      await expect(page.getByRole('main').getByRole('alert'), path).toContainText('task-damaged.json');
    }
    await page.goto(`/projects/${project.id}`);
    await expect(page.getByRole('main').getByRole('link', { name: /Still readable/ })).toBeVisible();
  } finally {
    const { rm } = await import('node:fs/promises');
    await rm(damaged, { force: true });
  }
});

test('decision cards ask for each decision in the conversation, through the controls that enforce it', async ({ page }) => {
  const root = await freshRepo('decisions');
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.name', 'Axio E2E');
  git(root, 'config', 'user.email', 'e2e@example.invalid');
  git(root, 'config', 'commit.gpgsign', 'false');
  git(root, 'add', '.');
  git(root, 'commit', '-q', '-m', 'initial');
  const { task } = await seed(page, 'Decision service', { root, task: { title: 'Decide the work', checks: ['The check passes'] } });
  await advance(page, task!.id, ['load-context', 'investigate', 'plan']);
  await page.goto(`/tasks/${task!.id}`);

  // Plan: one place to approve, with the scope, the risks and the lifecycle's own moves.
  const plan = page.getByRole('region', { name: 'Approve the plan' });
  await expect(plan).toContainText('Waiting for you');
  await expect(plan).toContainText('Decision service · Decide the work · 1 acceptance check');
  await expect(plan).toContainText('never edits, stages or commits');
  // The lifecycle allows only Plan → Implement, so the card offers no other move.
  await expect(plan.getByRole('button', { name: /^Return to/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Approve plan' })).toHaveCount(1);
  await taskDetails(page, 'Context');
  await expect(page.getByRole('region', { name: 'Next step' })).toContainText('Decide on the plan in the Approve the plan card');
  expect(await axe(page), 'task page with a plan decision').toEqual([]);
  await plan.getByRole('button', { name: 'Approve plan' }).click();
  await expectLifecycle(page, 'Implement', 5);

  // Implement: the card opens the session form, where the approval is actually given.
  const awaiting = page.getByRole('region', { name: 'Approve changes for this task' });
  await expect(awaiting).toContainText('Waiting for you');
  await awaiting.getByRole('button', { name: 'Set up the implementation session' }).click();
  await expect(page.getByRole('group', { name: 'Suggested starts' }).getByRole('button', { name: 'Implement' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel('Assistant')).toHaveValue('manual');
  await page.getByRole('radio', { name: /^Manual/ }).check();
  await expect(page.getByRole('button', { name: 'Approve and start' })).toBeDisabled();
  await page.getByRole('checkbox', { name: /I approve changes to this project/ }).check();
  await page.getByRole('button', { name: 'Approve and start' }).click();
  const approved = page.getByRole('region', { name: 'Changes approved' });
  await expect(approved).toContainText(/Approved \d{4}-\d{2}-\d{2}/);
  await expect(approved).toContainText('The working tree was recorded at that moment');

  // Verify: the card reports the run state and leads to the Verify view, where runs are authorised.
  await advance(page, task!.id, ['verify']);
  await page.reload();
  const verification = page.getByRole('region', { name: 'Run the project checks' });
  await expect(verification).toContainText('No quality run yet');
  await expect(verification.getByRole('button', { name: /Run|Accept/ })).toHaveCount(0);
  await verification.getByRole('button', { name: 'Open Verify' }).click();
  await expect(page.getByRole('tablist', { name: 'Workspace view' }).getByRole('tab', { name: 'Tests' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { name: 'Project checks', exact: true })).toBeFocused();
  await expect(page.getByRole('region', { name: 'Project checks', exact: true })).toBeVisible();

  // Approval: the blockers come from the review record, and the decision stays in Verify.
  await advance(page, task!.id, ['review', 'evaluate', 'human-approval']);
  await page.reload();
  // The address kept the Verify view; the decision card is in the conversation (Agent).
  await taskView(page, 'Agent');
  const acceptance = page.getByRole('region', { name: 'Accept the change' });
  await expect(acceptance).toContainText('Blocked');
  await expect(acceptance.getByRole('list', { name: 'Why it cannot be accepted yet' })).not.toBeEmpty();
  await expect(acceptance.getByRole('button', { name: 'Accept' })).toHaveCount(0);
  expect(await axe(page), 'task page with an acceptance decision').toEqual([]);
});
