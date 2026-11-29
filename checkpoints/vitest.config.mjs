// Vitest settings for the checkpoint acceptance tests (*.accept.ts) only.
// The default config, which `npm test` uses, never includes them, so a
// chapter's acceptance tests can fail without turning npm test red.
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export default defineConfig({
  root,
  test: {
    include: ['checkpoints/**/*.accept.ts'],
    exclude: ['**/node_modules/**'],
    environment: 'node',
    pool: 'forks',
    testTimeout: 20_000,
    env: { SHOAL_QUIET: '1' },
  },
});
