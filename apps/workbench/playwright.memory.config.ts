import { defineConfig, devices } from '@playwright/test';
import { FAKE_CLAUDE, FAKE_SHELL, HOME, ORIGIN, PORT, TOKEN } from './e2e/support';

/**
 * Opt-in memory measurement (`npm run measure:memory`), kept out of `npm run check`:
 * it reports numbers rather than asserting them. Same isolated server and scratch
 * records as the browser tests, Chromium only, synthetic data, no real model.
 */
export default defineConfig({
  testDir: './perf',
  testMatch: /\.measure\.ts$/,
  globalSetup: './e2e/global-setup.ts',
  workers: 1,
  retries: 0,
  reporter: [['list']],
  timeout: 120_000,
  use: { baseURL: ORIGIN, ...devices['Desktop Chrome'], viewport: { width: 1920, height: 1080 } },
  webServer: {
    command: `npx next start --hostname 127.0.0.1 --port ${PORT}`,
    url: `${ORIGIN}/unlock`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      AX_WORKBENCH_TOKEN: TOKEN, AX_WORKBENCH_HOME: HOME, NEXT_TELEMETRY_DISABLED: '1',
      AX_WORKBENCH_TEST: '1', AX_WORKBENCH_CLAUDE_BIN: FAKE_CLAUDE, AX_WORKBENCH_TERMINAL_SHELL: FAKE_SHELL,
    },
  },
});
