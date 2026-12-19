import { defineConfig, devices } from '@playwright/test';
import { FAKE_CLAUDE, FAKE_SHELL, HOME, ORIGIN, PORT, TOKEN } from './e2e/support';

const chrome = devices['Desktop Chrome'];
const everyWidth = /(responsive|accessibility|drawer-layout)\.spec\.ts/;
const once = /(access|navigation|activity|add-project|engineering|journey|keyboard|shell|sessions|services|settings|terminals|terminal-sessions|terminal-workspace|files|workspace-views|workspace-audit|work|isolation|workflow-repositories|personal-conversation|personal-modes|project-groups|git-commit|personal-tests|personal-widths|workflow-commands|build-terminal|approve-build|idea-builder|diff-view|static-preview|personal-lifecycle|personal-followups)\.spec\.ts/;

/**
 * Browser verification for the workbench.
 *
 * The server is started directly, not through the launcher, because the tests need a
 * secret they know; it still binds 127.0.0.1 only. Records go to a scratch directory
 * that global setup empties, and the port differs from the default so a workbench the
 * person has open is never touched.
 *
 * The workbench keeps state on disk, so tests run one at a time against one server and
 * each creates its own uniquely named projects rather than depending on order.
 * Widths: the UI rule's 1440, 1024 and 768, plus 1920, 1280 (where the task page's
 * context panel appears) and 390 for a current phone.
 */
export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: true,
  retries: 0,
  reporter: [['list']],
  timeout: 30_000,
  expect: { timeout: 10_000 },
  use: { baseURL: ORIGIN, trace: 'off' },
  projects: [
    { name: 'desktop', testMatch: [everyWidth, once], use: { ...chrome, viewport: { width: 1440, height: 900 } } },
    { name: 'wide', testMatch: [everyWidth], use: { ...chrome, viewport: { width: 1920, height: 1080 } } },
    { name: 'laptop-1280', testMatch: [everyWidth], use: { ...chrome, viewport: { width: 1280, height: 800 } } },
    { name: 'laptop', testMatch: [everyWidth], use: { ...chrome, viewport: { width: 1024, height: 768 } } },
    { name: 'tablet', testMatch: [everyWidth], use: { ...chrome, viewport: { width: 768, height: 1024 } } },
    { name: 'mobile', testMatch: [everyWidth], use: { ...chrome, viewport: { width: 390, height: 844 } } },
  ],
  webServer: {
    command: `npx next start --hostname 127.0.0.1 --port ${PORT}`,
    url: `${ORIGIN}/unlock`,
    // A 403 from /unlock means the server is up; Playwright treats any status below 404 as ready.
    reuseExistingServer: false,
    timeout: 120_000,
    // AI sessions use the fake client in tests/fixtures, never a real model or subscription.
    env: {
      AX_WORKBENCH_TOKEN: TOKEN, AX_WORKBENCH_HOME: HOME, NEXT_TELEMETRY_DISABLED: '1',
      AX_WORKBENCH_TEST: '1', AX_WORKBENCH_CLAUDE_BIN: FAKE_CLAUDE, AX_FAKE_CLAUDE_EDITS: '1', AX_WORKBENCH_TERMINAL_SHELL: FAKE_SHELL,
      // Serve the build made with the same folder (see next.config.ts), never another process's.
      ...(process.env['AX_WORKBENCH_DIST_DIR'] ? { AX_WORKBENCH_DIST_DIR: process.env['AX_WORKBENCH_DIST_DIR'] } : {}),
    },
  },
});
