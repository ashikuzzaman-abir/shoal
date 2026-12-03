import { defineConfig } from 'vitest/config';

// Unit tests of shoal-explain (TypeScript twin). Run from the repository
// root with `npm run test:agents`; vitest is the root's.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    exclude: ['**/node_modules/**'],
    environment: 'node',
    pool: 'forks',
    testTimeout: 10_000,
  },
});
