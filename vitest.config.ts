import { defineConfig } from 'vitest/config';

// Unit and integration tests only. The browser smoke test lives in
// app/smoke/ and runs with `npm run smoke` (Playwright), not here.
export default defineConfig({
  test: {
    include: ['app/**/*.test.ts'],
    exclude: ['**/node_modules/**', 'app/smoke/**'],
    environment: 'node',
    pool: 'forks',
    testTimeout: 10_000,
    env: { SHOAL_QUIET: '1' },
  },
});
