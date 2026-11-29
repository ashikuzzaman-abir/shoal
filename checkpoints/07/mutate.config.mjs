// Vitest settings for the mutation drill (npm run checkpoint 07 -- --mutate).
// They run only the reader's own search tests: app/src/search.test.ts
// and any app/src/search-<name>.test.ts.
//
// With a mutant chosen, a small plugin points every import of
// app/src/search.ts at checkpoints/07/mutants/<mutant>.ts instead, from
// the tests and from the app code alike. Imports made from inside the
// mutants folder are left alone, which is how a mutant reaches the real
// searchIssues it wraps. Without a mutant, the tests run unchanged.
//
// Choose the mutant with SHOAL_MUTANT=m1 (or m2, m3), or with Vitest's
// --mode m1, which works the same in every shell:
//   npx vitest run --config checkpoints/07/mutate.config.mjs --mode m1
import { existsSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
export const MUTANTS = ['m1', 'm2', 'm3'];

// Paths compared as Vite writes them: forward slashes, no query string,
// and the drive letter in one case on Windows.
function normal(path) {
  const clean = resolve(path.split('?')[0]).split(sep).join('/');
  return process.platform === 'win32' ? clean.toLowerCase() : clean;
}

export function mutantPlugin(name) {
  const target = normal(join(root, 'app', 'src', 'search.ts'));
  const mutantsDir = normal(join(here, 'mutants')) + '/';
  const file = join(here, 'mutants', `${name}.ts`);
  if (!existsSync(file)) throw new Error(`no mutant ${name}`);
  return {
    name: 'shoal-mutant',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (!importer || !source.includes('search')) return null;
      if (normal(importer).startsWith(mutantsDir)) return null;
      const found = await this.resolve(source, importer, {
        ...options,
        skipSelf: true,
      });
      if (found && normal(found.id) === target) return file;
      return null;
    },
  };
}

export default defineConfig(({ mode }) => {
  const chosen = MUTANTS.includes(mode) ? mode : process.env.SHOAL_MUTANT;
  if (chosen && !MUTANTS.includes(chosen)) {
    throw new Error(`unknown mutant ${chosen}; use one of ${MUTANTS.join(', ')}`);
  }
  return {
    root,
    plugins: chosen ? [mutantPlugin(chosen)] : [],
    test: {
      include: ['app/src/search.test.ts', 'app/src/search-*.test.ts'],
      exclude: ['**/node_modules/**'],
      environment: 'node',
      pool: 'forks',
      testTimeout: 10_000,
      env: { SHOAL_QUIET: '1' },
    },
  };
});
