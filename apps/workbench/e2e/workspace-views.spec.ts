import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Request } from '@playwright/test';
import { chooseTheme, freshRepo, openAdvanced, ORIGIN, seed, setClaude, shownTestsTab, taskView, unifiedPanel, unlock } from './support';

/*
 * The four views exist below 1024 px (and in Work). From 1024 px a Personal task is the
 * unified workspace: Preview, Code and Changes in the right panel, Terminal and Tests in
 * the bottom one. The tests of the switcher itself run at NARROW; the others use the
 * unified places and keep proving the same thing.
 *
 * The task workspace's Agent, Terminal, Changes and Verify views. A view is a layout over one task:
 * switching it must keep the URL's other parameters, every draft, the target project
 * and any running stream, and must never start a job, send an AI request or reload the
 * page from the server. All data is synthetic: fresh repositories under the e2e scratch
 * directory and the fake Claude client from tests/fixtures.
 */

test.beforeEach(async ({ page }) => {
  await unlock(page);
});

/** Below the unified workspace's breakpoint: the Agent / Changes / Tests / Terminal switcher. */
const NARROW = { width: 1000, height: 900 };

async function axe(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  return result.violations.map(violation => `${violation.id}: ${violation.nodes.map(node => node.target.join(' ')).join(', ')}`);
}

function git(root: string, ...args: string[]) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  expect(result.status, result.stderr).toBe(0);
}

/** A synthetic repository with one commit, then one modified and one new file. */
async function changedRepo(label: string): Promise<string> {
  const root = await freshRepo(label);
  await writeFile(join(root, 'README.md'), '# Atlas\n\nFirst line.\n');
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.name', 'Axio E2E');
  git(root, 'config', 'user.email', 'axio@example.invalid');
  git(root, 'config', 'commit.gpgsign', 'false');
  git(root, 'add', '--', '.');
  git(root, 'commit', '-q', '-m', 'initial');
  await writeFile(join(root, 'README.md'), '# Atlas\n\nFirst line.\nA prepared change.\n');
  await writeFile(join(root, 'src', 'main', 'java', 'Order.java'), 'class Order {}\n');
  return root;
}

async function manualSession(page: Page, taskId: string, prompt: string, reply?: string): Promise<string> {
  const headers = { origin: ORIGIN };
  const created = await page.request.post('/api/sessions', { headers, data: { taskId, provider: 'manual', templateId: 'investigate', prompt } });
  expect(created.status(), await created.text()).toBe(201);
  const id = ((await created.json()) as { session: { id: string } }).session.id;
  if (reply) expect((await page.request.post(`/api/sessions/${id}/reply`, { headers, data: { reply } })).status()).toBe(202);
  return id;
}

function views(page: Page) {
  const list = page.getByRole('tablist', { name: 'Workspace view' });
  return {
    list,
    agent: list.getByRole('tab', { name: 'Agent' }),
    terminal: list.getByRole('tab', { name: 'Terminal' }),
    changes: list.getByRole('tab', { name: 'Changes' }),
    // A Personal task calls the view Tests, a Work task Verify; the same view either way.
    verify: list.getByRole('tab', { name: /^(Verify|Tests)$/ }),
  };
}

/**
 * Records every request after this point that would mean a view change did more than
 * change the layout: a write, anything about sessions, or a server re-render.
 */
function watchForWork(page: Page): () => string[] {
  const seen: string[] = [];
  const listener = (request: Request) => {
    const url = new URL(request.url());
    // Link prefetches (the sidebar's, as links scroll into view) are not caused by a view change.
    if (request.headers()['next-router-prefetch']) return;
    const rsc = request.headers()['rsc'] === '1' || url.searchParams.has('_rsc');
    if (request.method() !== 'GET' || url.pathname.startsWith('/api/sessions') || rsc) seen.push(`${request.method()} ${url.pathname}${url.search}`);
  };
  page.on('request', listener);
  return () => {
    page.off('request', listener);
    return seen;
  };
}

test('old and invalid links open the right view; views keep the URL, history and reload', async ({ page }) => {
  await page.setViewportSize(NARROW);
  const { task } = await seed(page, 'Views service', { task: { title: 'Views task' } });
  const session = await manualSession(page, task!.id, 'Investigate the views.', 'Recorded reply.');
  const { agent, terminal, changes, verify } = views(page);

  // A link from before views existed, and an invalid view, both land on Agent.
  for (const path of [`/tasks/${task!.id}?session=${session}`, `/tasks/${task!.id}?session=${session}&view=nonsense`]) {
    await page.goto(path);
    await expect(agent).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('region', { name: 'AI sessions' })).toBeVisible();
  }
  // Links to the views' earlier names (Code, Review) open their successors.
  await page.goto(`/tasks/${task!.id}?session=${session}&view=code`);
  await expect(changes).toHaveAttribute('aria-selected', 'true');
  await page.goto(`/tasks/${task!.id}?session=${session}&view=review`);
  await expect(verify).toHaveAttribute('aria-selected', 'true');

  await page.goto(`/tasks/${task!.id}?session=${session}`);
  const done = watchForWork(page);
  await changes.click();
  await expect(page).toHaveURL(`${ORIGIN}/tasks/${task!.id}?session=${session}&view=changes`);
  await expect(changes).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { name: 'Changes', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'AI sessions' })).toBeHidden();
  await verify.click();
  await expect(page).toHaveURL(`${ORIGIN}/tasks/${task!.id}?session=${session}&view=verify`);
  // A Personal task's Verify leads with its project checks.
  await expect(page.getByRole('heading', { name: 'Project checks', exact: true })).toBeVisible();
  // The Terminal view shows the task's terminals and starts none.
  await terminal.click();
  await expect(page).toHaveURL(`${ORIGIN}/tasks/${task!.id}?session=${session}&view=terminal`);
  await expect(page.getByRole('tabpanel', { name: 'Terminal' }).getByText(/No terminal open/)).toBeVisible();
  const open = await page.request.get(`/api/terminals?taskId=${task!.id}`);
  expect(((await open.json()) as { terminals: unknown[] }).terminals).toHaveLength(0);

  // Back and Forward move between views without asking the server for the page.
  await page.goBack();
  await expect(verify).toHaveAttribute('aria-selected', 'true');
  await page.goBack();
  await expect(changes).toHaveAttribute('aria-selected', 'true');
  await page.goBack();
  await expect(agent).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL(`${ORIGIN}/tasks/${task!.id}?session=${session}`);
  await page.goForward();
  await expect(changes).toHaveAttribute('aria-selected', 'true');
  expect(done(), 'switching views wrote nothing, touched no session and re-rendered nothing on the server').toEqual([]);

  // Reload keeps the view, and the identity stays visible in every view.
  await page.reload();
  await expect(changes).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { name: 'Views task', level: 1 })).toBeVisible();
  await expect(page.getByRole('main').getByText('Views service').first()).toBeVisible();
  await agent.click();
  await expect(page.getByRole('list', { name: 'Conversation', exact: true })).toContainText('Recorded reply.');
});

test('Atlas and Birch keep separate drafts and targets across every view', async ({ page }) => {
  const { task: atlas } = await seed(page, 'Atlas', { task: { title: 'Atlas checkout fails' } });
  const { task: birch } = await seed(page, 'Birch', { task: { title: 'Birch invoice export' } });
  const main = await manualSession(page, atlas!.id, 'Why does checkout fail?', 'Investigating Atlas.');
  const other = await manualSession(page, birch!.id, 'Export invoices.', 'Investigating Birch.');

  await page.goto(`/tasks/${atlas!.id}?session=${main}&beside=${other}`);
  // Make room for both panes.
  await page.getByRole('button', { name: 'Hide task details' }).click();
  const mainPane = page.getByRole('region', { name: 'AI sessions' });
  const besidePane = page.getByRole('region', { name: 'Session beside' });
  await expect(besidePane.getByText('Different project')).toBeVisible();
  await expect(besidePane.getByRole('heading', { name: 'Beside: Birch invoice export' })).toBeVisible();
  // Each composer names the session it acts on.
  await expect(mainPane.getByText('To Atlas checkout fails · Atlas')).toBeVisible();
  await expect(besidePane.getByText('To Birch invoice export · Birch')).toBeVisible();

  await mainPane.getByLabel('Ask about this task').fill('Atlas draft: check the payment client');
  await besidePane.getByLabel('Ask about this task').fill('Birch draft: confirm the CSV columns');

  // Every other place of the unified workspace, and back: nothing is sent or reloaded.
  const done = watchForWork(page);
  for (const place of ['Changes', 'Code', 'Tests', 'Terminal', 'Preview'] as const) await unifiedPanel(page, place);
  expect(done()).toEqual([]);
  await expect(page).toHaveURL(`${ORIGIN}/tasks/${atlas!.id}?session=${main}&beside=${other}`);
  await expect(mainPane.getByLabel('Ask about this task')).toHaveValue('Atlas draft: check the payment client');
  await expect(besidePane.getByLabel('Ask about this task')).toHaveValue('Birch draft: confirm the CSV columns');

  // Sending in one pane leaves the other's draft and conversation alone.
  await besidePane.getByRole('button', { name: 'Add to the conversation' }).click();
  await expect(besidePane.getByRole('list', { name: 'Conversation beside' })).toContainText('Birch draft: confirm the CSV columns');
  await expect(mainPane.getByLabel('Ask about this task')).toHaveValue('Atlas draft: check the payment client');
  await expect(mainPane.getByRole('list', { name: 'Conversation', exact: true })).not.toContainText('Birch draft');

  // A link to a session in Verify opens its Tests beside the conversation.
  await page.goto(`/tasks/${atlas!.id}?session=${main}&view=verify`);
  await expect(shownTestsTab(page)).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL(`${ORIGIN}/tasks/${atlas!.id}?session=${main}`);
  expect(await axe(page), 'tests panel').toEqual([]);
  await page.getByRole('button', { name: 'Show task details' }).click();
});

test('a running stream keeps one connection while views change, and can still be stopped', async ({ page }) => {
  await page.addInitScript(() => {
    const Native = window.EventSource;
    (window as unknown as { __streams: number }).__streams = 0;
    window.EventSource = class extends Native {
      constructor(url: string | URL, init?: EventSourceInit) {
        super(url, init);
        (window as unknown as { __streams: number }).__streams += 1;
      }
    };
  });
  await setClaude(page, true);
  const { task } = await seed(page, 'Stream service', { task: { title: 'Stream task' } });
  await page.goto(`/tasks/${task!.id}`);
  await page.getByLabel('Ask about this task').fill('FAKE:SLOW investigate');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const conversation = page.getByRole('list', { name: 'Conversation', exact: true });
  await expect(conversation).toContainText('Reading the order service first.');
  // Starting a session navigates to it and refreshes once; let that settle first.
  await expect(page).toHaveURL(/\?session=session-/);
  await page.waitForLoadState('domcontentloaded');
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
  const before = await page.evaluate(() => (window as unknown as { __streams: number }).__streams);

  const done = watchForWork(page);
  for (const place of ['Changes', 'Tests', 'Terminal', 'Code', 'Tests', 'Changes', 'Terminal', 'Preview'] as const) await unifiedPanel(page, place);
  expect(done(), 'no AI request, job or reload').toEqual([]);
  expect(await page.evaluate(() => (window as unknown as { __streams: number }).__streams), 'no second stream').toBe(before);

  await expect(conversation).toContainText('Reading the order service first.');
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(conversation).toContainText('Stopped by you.');
  await setClaude(page, false);
});

test('Changes shows changed paths and a recorded diff, read-only, with no baseline and no run', async ({ page }) => {
  const root = await changedRepo('atlas-code');
  const { task } = await seed(page, 'Atlas code', { root, task: { title: 'Inspect the prepared change' } });
  await page.goto(`/tasks/${task!.id}?view=changes`);

  await expect(page.getByText(/main/).and(page.locator('.font-mono')).first()).toBeVisible();
  await expect(page.getByText('Earlier changes may be included.')).toBeVisible();
  const files = page.getByRole('list', { name: 'Changed files' });
  await expect(files).toContainText('README.md');
  await expect(files).toContainText('src/main/java/Order.java');
  await expect(page.getByText('Select a changed file to read its recorded diff.', { exact: false })).toBeVisible();

  await files.getByRole('button', { name: /README\.md/ }).click();
  await expect(page.getByRole('region', { name: 'Unstaged diff' })).toContainText('+A prepared change.');

  // The Output area is the recorded summary only, and says so.
  const output = page.getByText('Recorded run summary · read-only');
  await expect(output).toBeVisible();
  await output.click();
  await expect(page.getByText(/No run is attached to this task, so there is no recorded output/)).toBeVisible();

  // There is nothing here that writes a project file or runs a command.
  const main = page.getByRole('tabpanel', { name: 'Changes' });
  await expect(main).toBeVisible();
  // The diff itself is read-only. Staging and committing live in their own panel (Personal,
  // decision of 2026-12-18), which stages nothing by itself and offers no discard.
  const panel = main.getByTestId('git-commit');
  await expect(panel).toBeVisible();
  await expect(main.getByRole('button', { name: /Run|Save|Discard|Reset|Push/ })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Stage selected' })).toBeDisabled();
  expect(await axe(page), 'changes view').toEqual([]);
  git(root, 'status', '--porcelain=v1');
  expect(spawnSync('git', ['diff', '--cached', '--name-only'], { cwd: root, encoding: 'utf8' }).stdout.trim()).toBe('');
});

test('Review shows stale evidence and keeps the exact-plan approval before any run', async ({ page }) => {
  const root = await freshRepo('atlas-review');
  const declaration = await readFile(new URL('../../../.ax/project.yaml', import.meta.url), 'utf8');
  await mkdir(join(root, '.ax'));
  await writeFile(join(root, '.ax', 'project.yaml'), declaration
    .replace('test: npm test', 'test: node check.mjs')
    .replace(/^(  (?:build|lint|typecheck|integration_tests|security):) true$/gm, '$1 false'));
  await writeFile(join(root, 'package.json'), '{"name":"review-demo"}');
  await writeFile(join(root, 'check.mjs'), 'process.exit(0);\n');
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.name', 'Axio E2E');
  git(root, 'config', 'user.email', 'axio@example.invalid');
  git(root, 'config', 'commit.gpgsign', 'false');
  git(root, 'add', '--', '.');
  git(root, 'commit', '-q', '-m', 'initial');
  const cli = fileURLToPath(new URL('../../../packages/cli/dist/index.js', import.meta.url));
  const run = spawnSync(process.execPath, [cli, 'quality', '--execute'], { cwd: root, encoding: 'utf8' });
  expect(run.stdout, run.stderr).toContain('Status: PASSED');
  const runId = run.stdout.match(/run-[a-f0-9-]{36}/)![0];

  const { task } = await seed(page, 'Atlas review', { root, task: { title: 'Review the checkout fix' } });
  await page.goto(`/tasks/${task!.id}?view=verify`);
  // Personal: the formal summary is under Advanced, and the checks lead.
  await openAdvanced(page);
  const summary = page.getByRole('region', { name: 'Where this task stands' });
  await expect(summary).toContainText('No recorded run.');

  const verification = page.getByRole('region', { name: 'Project checks' });
  await page.getByLabel('CLI run ID').fill(runId);
  await page.getByRole('button', { name: 'Attach CLI run' }).click();
  await expect(verification.getByText(/Matches the current clean commit/)).toBeVisible();
  await page.reload();
  await openAdvanced(page);
  // The summary and the check rows report the same recorded run.
  await expect(page.getByTestId('check-state-unit_tests')).toHaveText('Passed');
  // Unit tests passed, but the manual checks did not run, so the run as a whole is incomplete.
  await expect(summary).toContainText('Incomplete · current: matches the clean commit');

  // The checkout changes: the same run is now stale, in the summary, the rows and Changes' Output.
  await writeFile(join(root, 'check.mjs'), 'process.exit(1);\n');
  await page.reload();
  await openAdvanced(page);
  await expect(summary).toContainText('stale: the tree changed after this run');
  await expect(page.getByTestId('check-state-unit_tests')).toHaveText('Passed earlier · needs recheck');
  await taskView(page, 'Changes');
  await expect(page.getByRole('list', { name: 'Recorded gate output' })).toContainText('$ node check.mjs');
  await taskView(page, 'Tests');

  // Running still needs the exact plan to be approved, and a view change never runs it.
  await expect(verification.getByRole('button', { name: 'Run now' })).toHaveCount(0);
  await verification.getByRole('button', { name: 'Run all project checks…' }).click();
  await expect(verification.getByText(/Run 1 command in this project as you\?/)).toBeVisible();
  await verification.getByRole('button', { name: 'Cancel' }).click();
});

test('keyboard and the command palette switch views; a phone shows one surface', async ({ page }) => {
  await page.setViewportSize(NARROW);
  const { task } = await seed(page, 'Keys service', { task: { title: 'Keyboard task' } });
  await page.goto(`/tasks/${task!.id}`);
  const { agent, terminal, changes, verify } = views(page);

  // The order is Agent, Changes, Verify, Terminal.
  await agent.focus();
  await page.keyboard.press('ArrowRight');
  await expect(changes).toBeFocused();
  await expect(changes).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('End');
  await expect(terminal).toBeFocused();
  await expect(page).toHaveURL(/view=terminal/);
  await page.keyboard.press('ArrowLeft');
  await expect(verify).toBeFocused();
  await expect(page).toHaveURL(/view=verify/);

  await page.keyboard.press('ControlOrMeta+k');
  const search = page.getByRole('combobox');
  await search.fill('view agent');
  await page.keyboard.press('Enter');
  await expect(agent).toHaveAttribute('aria-selected', 'true');
  await expect(page).not.toHaveURL(/view=/);

  await page.setViewportSize({ width: 390, height: 844 });
  await verify.click();
  // A Personal task's Verify leads with its project checks.
  await expect(page.getByRole('heading', { name: 'Project checks', exact: true })).toBeVisible();
  // Icon-only on a phone, but every tab keeps its name and nothing overflows sideways.
  await expect(changes).toHaveAccessibleName('Changes');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  expect(await axe(page), 'verify view on a phone').toEqual([]);
});

test('a view never bypasses the access check', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  for (const view of ['agent', 'terminal', 'changes', 'verify']) {
    const response = await page.goto(`${ORIGIN}/tasks/anything?view=${view}`);
    expect(response?.status()).toBe(403);
    await expect(page.getByText('Open Axio with the link its launcher printed.')).toBeVisible();
  }
  await context.close();
});

test('a stored dark theme survives a reload and every view switch', async ({ page }) => {
  await page.setViewportSize(NARROW);
  await page.emulateMedia({ colorScheme: 'light' });
  const { task } = await seed(page, 'Theme service', { task: { title: 'Theme task' } });
  await page.goto(`/tasks/${task!.id}`);
  await chooseTheme(page, 'Dark');
  await page.reload();
  // Once the page is interactive (a view switch needs hydration), the class is still there.
  const { agent, terminal, changes, verify } = views(page);
  for (const tab of [changes, verify, terminal, agent]) {
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  }
  await chooseTheme(page, 'System');
  await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);
});

test('Alt+1 to Alt+4 switch views without any request, and leave typing alone', async ({ page }) => {
  await page.setViewportSize(NARROW);
  const { task } = await seed(page, 'Shortcut Atlas', { task: { title: 'Shortcut task' } });
  const id = await manualSession(page, task!.id, 'Investigate shortcuts.', 'A reply.');
  await page.goto(`/tasks/${task!.id}?session=${id}`);
  const tabs = views(page);
  await expect(tabs.agent).toHaveAttribute('aria-keyshortcuts', 'Alt+1');
  await expect(tabs.verify).toHaveAttribute('aria-keyshortcuts', 'Alt+4');
  const work = watchForWork(page);

  await page.locator('body').press('Alt+3');
  await expect(tabs.changes).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL(/view=changes/);
  await page.keyboard.press('Alt+4');
  await expect(tabs.verify).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Alt+2');
  await expect(tabs.terminal).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Alt+1');
  await expect(tabs.agent).toHaveAttribute('aria-selected', 'true');
  await expect(page).not.toHaveURL(/view=/);

  // From inside the composer the chord still switches (Alt+digit types nothing on
  // Windows or Linux), and the draft is kept.
  const composer = page.getByLabel('Ask about this task');
  await composer.fill('Half-written follow-up');
  await composer.press('Alt+3');
  await expect(tabs.changes).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Alt+1');
  await expect(composer).toHaveValue('Half-written follow-up');

  // A chord with Ctrl (AltGr on Windows) or Shift is not the shortcut.
  await page.keyboard.press('Control+Alt+3');
  await page.keyboard.press('Alt+Shift+4');
  await expect(tabs.agent).toHaveAttribute('aria-selected', 'true');
  expect(work()).toEqual([]);
});

test('find in conversation: counts, steps, highlights, and stays on the page', async ({ page }) => {
  const { task: atlas } = await seed(page, 'Find Atlas', { task: { title: 'Atlas find task' } });
  const { task: birch } = await seed(page, 'Find Birch', { task: { title: 'Birch find task' } });
  const main = await manualSession(page, atlas!.id, 'Where is the order service?', 'The Order service cancels an order. Order rules live in OrderPolicy.');
  const other = await manualSession(page, birch!.id, 'Check the birch module.', 'Birch has no order code at all.');
  await page.goto(`/tasks/${atlas!.id}?session=${main}&beside=${other}`);
  // Both panes fit once the task panel is hidden.
  await page.getByRole('button', { name: 'Hide task details' }).click();
  const panes = page.getByRole('button', { name: 'Find in conversation' });
  await expect(panes).toHaveCount(2);

  const requests: string[] = [];
  page.on('request', request => {
    if (request.headers()['next-router-prefetch'] || request.method() === 'GET' && new URL(request.url()).pathname.startsWith('/_next/static/')) return;
    requests.push(`${request.method()} ${new URL(request.url()).pathname}`);
  });

  // Ctrl+F from inside the main conversation opens its own search.
  await page.getByRole('list', { name: 'Conversation', exact: true }).click();
  await page.keyboard.press('Control+F');
  const search = page.getByRole('search', { name: 'Find in this conversation: Conversation', exact: true });
  const box = search.getByRole('searchbox', { name: 'Find in this conversation' });
  await expect(box).toBeFocused();
  await box.fill('order');
  // The prompt, the reply's three, and OrderPolicy: five in the main pane only.
  await expect(search.getByRole('status')).toHaveText('1 of 5');
  const painted = () => page.evaluate(() => [CSS.highlights.get('ax-find')?.size ?? 0, CSS.highlights.get('ax-find-current')?.size ?? 0]);
  expect(await painted()).toEqual([5, 1]);
  await box.press('Enter');
  await expect(search.getByRole('status')).toHaveText('2 of 5');
  await box.press('Shift+Enter');
  await box.press('Shift+Enter');
  await expect(search.getByRole('status')).toHaveText('5 of 5');
  await box.fill('no such words');
  await expect(search.getByRole('status')).toHaveText('No matches');
  await expect(search.getByRole('button', { name: 'Next match' })).toBeDisabled();

  // The beside pane searches separately.
  await panes.last().click();
  const beside = page.getByRole('search', { name: 'Find in this conversation: Conversation beside' });
  await beside.getByRole('searchbox').fill('order');
  await expect(beside.getByRole('status')).toHaveText('1 of 1');

  // Escape closes it and returns focus to its button.
  await box.press('Escape');
  await expect(search).toHaveCount(0);
  await expect(panes.first()).toBeFocused();
  // Only the beside pane's one match is still painted.
  expect(await painted()).toEqual([1, 1]);

  // Nothing was asked of the server: the search reads only what the page shows.
  expect(requests).toEqual([]);
  expect(await axe(page)).toEqual([]);
});

test('conversation history lists the conversations; New conversation is one button', async ({ page }) => {
  const { task } = await seed(page, 'Picker Atlas', { task: { title: 'Picker task' } });
  const id = await manualSession(page, task!.id, 'Investigate the picker.', 'A reply.');
  await page.goto(`/tasks/${task!.id}?session=${id}`);
  const history = page.getByRole('button', { name: 'Conversation history (1)' });
  await history.click();
  const items = page.getByRole('menuitem');
  await expect(items).toHaveCount(1);
  await expect(items.first()).toHaveAttribute('aria-current', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'New conversation', exact: true })).toHaveCount(1);
  await page.getByRole('button', { name: 'New conversation', exact: true }).click();
  await history.click();
  await expect(page.getByRole('menuitem').first()).not.toHaveAttribute('aria-current', 'true');
});

test('from 1024 px each place is single: old links and Alt+1–4 open the right panel or the bottom one', async ({ page }) => {
  const { task } = await seed(page, 'Unified Atlas', { task: { title: 'Unified task' } });
  const id = await manualSession(page, task!.id, 'Investigate the layout.', 'A reply.');
  const side = page.getByRole('region', { name: 'Preview, Code and Changes' });
  const work = watchForWork(page);

  // No switcher, and no second Changes: the right panel's tab is the only one.
  await page.goto(`/tasks/${task!.id}?session=${id}&view=changes`);
  await expect(side.getByRole('tab', { name: 'Changes', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tablist', { name: 'Workspace view' })).toBeHidden();
  await expect(page.getByRole('tab', { name: 'Changes' })).toHaveCount(1);
  await expect(page.getByTestId('git-commit')).toHaveCount(1);
  // The address is rewritten in place, keeping the session.
  await expect(page).toHaveURL(`${ORIGIN}/tasks/${task!.id}?session=${id}`);
  await expect(page.getByRole('region', { name: 'AI sessions' })).toBeVisible();

  // Tests opens in the bottom panel, beside the conversation.
  await page.goto(`/tasks/${task!.id}?session=${id}&view=verify`);
  await expect(shownTestsTab(page)).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { name: 'Project checks', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'AI sessions' })).toBeVisible();

  // The shortcuts still reach each place; the draft is kept.
  const composer = page.getByLabel('Ask about this task');
  await composer.fill('Half-written follow-up');
  await composer.press('Alt+3');
  await expect(side.getByRole('tab', { name: 'Changes', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Alt+4');
  await expect(shownTestsTab(page)).toHaveAttribute('aria-selected', 'true');
  await expect(composer).toHaveValue('Half-written follow-up');
  // Collapsing the bottom panel hides it without closing anything.
  await page.getByRole('button', { name: 'Collapse the bottom panel (terminals keep running)' }).click();
  await expect(page.getByRole('tablist', { name: 'Bottom panel' })).toBeHidden();
  expect(work().filter(item => !item.startsWith('GET')), 'nothing written').toEqual([]);
  expect(await axe(page), 'unified workspace').toEqual([]);
});
