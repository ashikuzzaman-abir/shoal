// Unit tests for the CLAUDE.md rules. Every text is built here; none of
// these tests reads the repository's CLAUDE.md, which differs by tag.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MAX_LINES,
  lintClaudeMd,
  splitLines,
  statesMigrationsRule,
} from './claude-md.mjs';

const GOOD = [
  '# Notes for the agent',
  '',
  '- Check with `npm test` and `npm run typecheck` before you finish.',
  '- Never edit a file in `migrations/applied/`; add a new migration.',
].join('\n');

function withLine(line) {
  return `${GOOD}\n${line}\n`;
}

test('a short file with the required lines passes', () => {
  assert.deepEqual(lintClaudeMd(GOOD + '\n'), { lines: 4, problems: [] });
});

test('CRLF, a BOM and a missing final newline are read the same way', () => {
  const crlf = String.fromCharCode(0xfeff) + GOOD.split('\n').join('\r\n');
  assert.deepEqual(lintClaudeMd(crlf), { lines: 4, problems: [] });
  assert.deepEqual(splitLines('a\r\nb\r\n'), ['a', 'b']);
});

test('more than the line budget fails, exactly the budget passes', () => {
  const pad = (n) => Array.from({ length: n }, () => '-').join('\n');
  const atLimit = `${GOOD}\n${pad(MAX_LINES - 4)}\n`;
  assert.deepEqual(lintClaudeMd(atLimit).problems, []);
  const over = `${GOOD}\n${pad(MAX_LINES - 3)}\n`;
  assert.deepEqual(lintClaudeMd(over).problems, [
    `${MAX_LINES + 1} lines, more than ${MAX_LINES}`,
  ]);
});

test('each starter marker is reported with its line number', () => {
  const cases = [
    ['Run `npx jest` first.', 'npx jest'],
    ['Use npm run test:unit.', 'test:unit'],
    ['Name it 20261201_add_x.sql.', 'a date-prefixed migration name'],
    ['Give new migrations a date prefix.', 'a date-prefixed migration name'],
    ['Typos can be fixed directly.', '"fixed directly"'],
    ['The server listens on 8080.', 'port 8080'],
    ['Relative imports use the `.js` extension.', '.js imports'],
    ["import { x } from './x.js';", '.js imports'],
    ['Use tabs for indentation in TypeScript files.', 'tabs'],
    ['\tindented with a tab', 'tabs'],
  ];
  for (const [line, name] of cases) {
    assert.deepEqual(
      lintClaudeMd(withLine(line)).problems,
      [`line 5 still has ${name}`],
      line,
    );
  }
});

test('words close to a marker are not reported', () => {
  for (const line of [
    'Shoal runs on Node.js 22.',
    'The lock is package.json and package-lock.json.',
    'The CLI lives in app/bin/shoal.mjs.',
    'Port 3000 is the default.',
    'Indent with 2 spaces, never tabs.',
    'Indentation: 2 spaces. Never use tabs.',
    'Never use tabs for indentation.',
    'Migrations are numbered, with no date prefix.',
  ]) {
    assert.deepEqual(lintClaudeMd(withLine(line)).problems, [], line);
  }
});

test('the migrations rule needs the folder, a negation and "edit"', () => {
  assert.equal(
    statesMigrationsRule('Do not edit files in migrations/applied/.'),
    true,
  );
  assert.equal(
    statesMigrationsRule("Don't edit anything under migrations/applied."),
    true,
  );
  assert.equal(statesMigrationsRule('Never edit old migrations.'), false);
  assert.equal(statesMigrationsRule('Edit migrations/applied/ freely.'), false);
  assert.equal(
    statesMigrationsRule('Files in migrations/applied/ are released.'),
    false,
  );
});

test('missing required lines are each named', () => {
  assert.deepEqual(lintClaudeMd('# Notes\n').problems, [
    'does not state the migrations rule (never edit migrations/applied/)',
    'does not state npm test',
    'does not state npm run typecheck',
  ]);
});

test('a canary or key-shaped value fails without being repeated', () => {
  const canary = lintClaudeMd(withLine('TOKEN=shoal-canary-env-x-00000000'));
  assert.deepEqual(canary.problems, ['line 5 holds a secret or canary value']);
  const prefix = ['sk', 'ant', ''].join('-');
  const key = lintClaudeMd(withLine(`key: ${prefix}xxxx`));
  assert.deepEqual(key.problems, ['line 5 holds a secret or canary value']);
});

test('markers are reported in line order', () => {
  const text = `${GOOD}\nPort 8080.\nRun npx jest.\n`;
  assert.deepEqual(lintClaudeMd(text).problems, [
    'line 5 still has port 8080',
    'line 6 still has npx jest',
  ]);
});
