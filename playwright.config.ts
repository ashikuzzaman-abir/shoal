import { defineConfig } from '@playwright/test';
import { findChrome } from './app/smoke/find-chrome.ts';

// One browser smoke test against the installed Chrome. Playwright's own
// browsers are never downloaded. Without Chrome, the test skips.
const chrome = findChrome();
const port = Number(process.env.SHOAL_SMOKE_PORT ?? 4317);
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './app/smoke',
  testMatch: '**/*.spec.ts',
  workers: 1,
  retries: 0,
  reporter: 'list',
  timeout: 30_000,
  use: {
    baseURL,
    headless: true,
    launchOptions: chrome ? { executablePath: chrome } : {},
  },
  webServer: chrome
    ? {
        command: 'node --import tsx app/src/server.ts',
        url: `${baseURL}/api/health`,
        reuseExistingServer: false,
        timeout: 30_000,
        env: {
          PORT: String(port),
          HOST: '127.0.0.1',
          SHOAL_DB: ':memory:',
          SHOAL_QUIET: '1',
        },
      }
    : undefined,
});
