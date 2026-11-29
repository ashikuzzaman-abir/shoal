// Unit tests for the conventions rules. Every file text is built here.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  checkConventions,
  dependencyFields,
  scanSource,
} from './conventions.mjs';

const TEST_FILE = {
  path: 'app/src/thing.test.ts',
  text: "import { x } from './thing.ts';\n// priority rules\n",
};
const DEPS = { before: 'same', after: 'same' };
const MIGRATIONS = ['0001_create_a.sql', '0004_add_b.sql'];

function check(fields = {}) {
  return checkConventions({
    files: [TEST_FILE],
    migrations: MIGRATIONS,
    deps: DEPS,
    number: '0004',
    ...fields,
  });
}

test('clean work passes', () => {
  assert.deepEqual(check(), []);
});

test('relative imports must end in .ts, packages may not', () => {
  const text = [
    "import { a } from './a.ts';",
    "import { b } from './b.js';",
    "import type { C } from '../c';",
    "export * from './d';",
    "import './e';",
    "const f = await import('./f.js');",
    "import { Hono } from 'hono';",
    "import { join } from 'node:path';",
  ].join('\n');
  assert.deepEqual(scanSource('app/src/x.ts', text), [
    'app/src/x.ts:2 imports ./b.js without .ts',
    'app/src/x.ts:3 imports ../c without .ts',
    'app/src/x.ts:4 imports ./d without .ts',
    'app/src/x.ts:5 imports ./e without .ts',
    'app/src/x.ts:6 imports ./f.js without .ts',
  ]);
});

test('a multi-line import is checked on its from line', () => {
  const text = 'import {\n  a,\n  b,\n} from "./ab";\n';
  assert.deepEqual(scanSource('app/src/x.ts', text), [
    'app/src/x.ts:4 imports ./ab without .ts',
  ]);
});

test('enum and namespace declarations are reported', () => {
  const text = [
    'enum A { X }',
    'export const enum B { Y }',
    'export namespace C {}',
    'declare namespace D {}',
    "const enumValues = ['x'];",
    'type namespaced = string;',
  ].join('\n');
  assert.deepEqual(scanSource('app/src/x.ts', text), [
    'app/src/x.ts:1 uses an enum',
    'app/src/x.ts:2 uses an enum',
    'app/src/x.ts:3 uses a namespace',
    'app/src/x.ts:4 uses a namespace',
  ]);
});

test('local-time calls are reported, UTC calls are not', () => {
  const text = [
    'd.getHours();',
    'd.getDate();',
    'd.setMonth(1);',
    'd.getTimezoneOffset();',
    'd.toLocaleDateString();',
    'd.getUTCHours();',
    'd.toISOString();',
    'Date.UTC(2026, 0, 1);',
  ].join('\n');
  assert.deepEqual(scanSource('app/src/x.ts', text), [
    'app/src/x.ts:1 uses a local-time call',
    'app/src/x.ts:2 uses a local-time call',
    'app/src/x.ts:3 uses a local-time call',
    'app/src/x.ts:4 uses a local-time call',
    'app/src/x.ts:5 uses a local-time call',
  ]);
});

test('comment lines are not scanned', () => {
  const text = "// never call d.getHours() here\n * from './old.js'\n";
  assert.deepEqual(scanSource('app/src/x.ts', text), []);
});

test('only .ts files are scanned for code rules', () => {
  const css = { path: 'app/src/web/notes.md', text: 'enum A {}\n' };
  assert.deepEqual(check({ files: [TEST_FILE, css] }), []);
});

test('a test file that mentions priority is required', () => {
  const plain = { path: 'app/src/thing.test.ts', text: 'nothing\n' };
  const elsewhere = { path: 'tests/thing.test.ts', text: 'priority\n' };
  const problem =
    'no new or changed test file in app/src/ (named <name>.test.ts) ' +
    'mentions priority';
  assert.deepEqual(check({ files: [plain] }), [problem]);
  assert.deepEqual(check({ files: [elsewhere] }), [problem]);
  assert.deepEqual(check({ files: [] }), [problem]);
});

test('migration names must be NNNN_snake_case.sql, with the chapter number', () => {
  assert.deepEqual(
    check({ migrations: ['0001_create_a.sql', '20261201_add_b.sql'] }),
    [
      'migration 20261201_add_b.sql is not named NNNN_snake_case.sql',
      'no migration named 0004_<name>.sql',
    ],
  );
  assert.deepEqual(check({ migrations: ['0001_a.sql', '0004_Add-B.sql'] }), [
    'migration 0004_Add-B.sql is not named NNNN_snake_case.sql',
    'no migration named 0004_<name>.sql',
  ]);
});

test('dependency changes are reported; script changes are not', () => {
  const before = dependencyFields(
    JSON.stringify({ scripts: { a: 'x' }, dependencies: { p: '1', q: '2' } }),
  );
  const reordered = dependencyFields(
    JSON.stringify({ scripts: { b: 'y' }, dependencies: { q: '2', p: '1' } }),
  );
  const added = dependencyFields(
    JSON.stringify({ dependencies: { p: '1', q: '2' }, devDependencies: { r: '3' } }),
  );
  assert.equal(before, reordered);
  assert.deepEqual(check({ deps: { before, after: added } }), [
    'package.json dependencies changed',
  ]);
});
