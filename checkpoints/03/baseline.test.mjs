// Unit tests for checkpoint 03's pure rules. Entries are synthetic and
// neutral. No test reads a real log or the home folder.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  LEVELS,
  MAX_LABEL,
  assessBaseline,
  baselineEntries,
  classifyIds,
  distinctDays,
  labelProblems,
  parseDelegationWorksheet,
  utcDay,
  validRows,
} from './baseline.mjs';

function entry(n, extra = {}) {
  const id = n.toString(16).padStart(6, '0');
  return {
    id,
    repo: 'work-a',
    task: `task ${n}`,
    started_at: '2026-11-23T09:00:00Z',
    stopped_at: '2026-11-23T10:00:00Z',
    ...extra,
  };
}

function entries(count, extra = () => ({})) {
  return Array.from({ length: count }, (_, i) => entry(i + 1, extra(i)));
}

test('baselineEntries leaves out Shoal and the clone folder name', () => {
  const list = [
    entry(1, { repo: 'shoal' }),
    entry(2, { repo: 'my-clone' }),
    entry(3, { repo: 'My-Clone' }),
    entry(4),
  ];
  const kept = baselineEntries(list, ['shoal', 'my-clone']);
  assert.deepEqual(kept.map((e) => e.id), [entry(4).id]);
});

test('baselineEntries leaves out entries that are still running', () => {
  const list = [entry(1), entry(2, { stopped_at: null })];
  assert.equal(baselineEntries(list, ['shoal']).length, 1);
});

test('nine entries are below the threshold and ten are enough', () => {
  assert.equal(assessBaseline(entries(9)).enoughEntries, false);
  assert.equal(assessBaseline(entries(10)).enoughEntries, true);
});

test('two days are below the threshold and three are enough', () => {
  const onDay = (d) => (i) => ({ started_at: `2026-11-${d + (i % 2)}T09:00:00Z` });
  const two = assessBaseline(entries(10, onDay(20)));
  assert.equal(two.days, 2);
  assert.equal(two.enoughDays, false);
  const list = entries(10, onDay(20));
  list[9].started_at = '2026-11-25T09:00:00Z';
  assert.equal(assessBaseline(list).enoughDays, true);
});

test('distinctDays counts calendar days, not entries', () => {
  const days = [
    '2026-11-23T08:00:00Z',
    '2026-11-23T17:00:00Z',
    '2026-11-24T08:00:00Z',
  ];
  const list = days.map((d, i) => entry(i + 1, { started_at: d }));
  assert.equal(distinctDays(list).size, 2);
  list.push(entry(9, { started_at: '2026-11-25T08:00:00Z' }));
  assert.equal(distinctDays(list).size, 3);
});

test('the day is taken in UTC, even for an entry with an offset', () => {
  assert.equal(utcDay('2026-11-23T23:30:00Z'), '2026-11-23');
  assert.equal(utcDay('2026-11-23T23:30:00-05:00'), '2026-11-24');
  assert.equal(utcDay('2026-11-24T01:30:00+03:00'), '2026-11-23');
  assert.equal(utcDay('nonsense'), null);
  assert.equal(utcDay(undefined), null);
});

function template() {
  const rows = Array.from({ length: 10 }, () => '- ??????:').join('\n');
  return `# Title\n\n- hand: text\n\n## Tasks\n\n${rows}\n`;
}

test('the shipped template parses as ten unfilled rows', () => {
  const path = join(
    dirname(fileURLToPath(import.meta.url)),
    '..',
    '..',
    'worksheets',
    'ch03-delegation.md',
  );
  const parsed = parseDelegationWorksheet(readFileSync(path, 'utf8'));
  assert.equal(parsed.rows.length, 10);
  assert.equal(parsed.unfilled.length, 10);
  assert.equal(validRows(parsed).length, 0);
});

test('only rows after the Tasks heading count', () => {
  const text = '- a1b2c3: pair\n## Tasks\n- d4e5f6: hand\n';
  const parsed = parseDelegationWorksheet(text);
  assert.deepEqual(parsed.rows.map((r) => r.id), ['d4e5f6']);
});

test('parsing tolerates CRLF, a BOM, bullets and upper case', () => {
  const bom = String.fromCharCode(0xfeff);
  const lines = ['## Tasks', '- A1B2C3: PAIR short label', '* d4e5f6: Hand'];
  const parsed = parseDelegationWorksheet(bom + lines.join('\r\n') + '\r\n');
  assert.deepEqual(parsed.rows, [
    { id: 'a1b2c3', level: 'pair', label: 'short label' },
    { id: 'd4e5f6', level: 'hand', label: '' },
  ]);
});

test('question-mark rows and rows without a level are unfilled', () => {
  const text = '## Tasks\n- ??????:\n- a1b2c3:\n- a1b2c4: pair\n- zzzzzz: pair\n';
  const parsed = parseDelegationWorksheet(text);
  assert.equal(parsed.rows.length, 4);
  assert.deepEqual(parsed.unfilled.map((r) => r.id), ['??????', 'a1b2c3', 'zzzzzz']);
  assert.deepEqual(validRows(parsed).map((r) => r.id), ['a1b2c4']);
});

test('an unknown level is reported and does not count as a row', () => {
  const parsed = parseDelegationWorksheet('## Tasks\n- a1b2c3: maybe\n');
  assert.deepEqual(parsed.invalidLevels.map((r) => r.id), ['a1b2c3']);
  assert.equal(validRows(parsed).length, 0);
  assert.deepEqual(LEVELS, ['hand', 'explain', 'pair', 'delegate']);
});

test('a duplicate id is reported once', () => {
  const text = '## Tasks\n- a1b2c3: pair\n- A1B2C3: hand\n- a1b2c3: explain\n';
  assert.deepEqual(parseDelegationWorksheet(text).duplicates, ['a1b2c3']);
});

test('ids from a Shoal entry, a running entry or nowhere are named', () => {
  const mine = entries(2);
  const shoalEntry = entry(20, { repo: 'shoal' });
  const running = entry(21, { stopped_at: null });
  const all = [...mine, shoalEntry, running];
  const baseline = baselineEntries(all, ['shoal']).filter((e) => e !== running);
  const rows = [mine[0].id, shoalEntry.id, running.id, 'ffffff'].map((id) => ({
    id,
  }));
  const found = classifyIds(rows, all, baseline);
  assert.deepEqual(found, {
    shoal: [shoalEntry.id],
    running: [running.id],
    none: ['ffffff'],
  });
});

test('a label of 24 characters passes and 25 does not', () => {
  const list = entries(2);
  const rows = [
    { id: list[0].id, label: 'x'.repeat(MAX_LABEL) },
    { id: list[1].id, label: 'x'.repeat(MAX_LABEL + 1) },
  ];
  assert.deepEqual(labelProblems(rows, list), [list[1].id]);
});

test('a label equal to the task text is caught in any case', () => {
  const list = [entry(1, { task: 'Task One' })];
  const same = [{ id: list[0].id, label: 'task one' }];
  const other = [{ id: list[0].id, label: 'something else' }];
  assert.deepEqual(labelProblems(same, list), [list[0].id]);
  assert.deepEqual(labelProblems(other, list), []);
  assert.deepEqual(labelProblems([{ id: list[0].id, label: '' }], list), []);
});

test('ten filled rows parse as ten valid rows', () => {
  const rows = entries(10).map((e) => `- ${e.id}: delegate`);
  const parsed = parseDelegationWorksheet(template() + rows.join('\n'));
  assert.equal(validRows(parsed).length, 10);
  assert.equal(parsed.duplicates.length, 0);
});

test('rows without a bullet count', () => {
  const text = '## Tasks\na1b2c3: pair\n  d4e5f6: hand short\n';
  const parsed = parseDelegationWorksheet(text);
  assert.deepEqual(validRows(parsed).map((r) => r.id), ['a1b2c3', 'd4e5f6']);
  assert.equal(parsed.ignored.length, 0);
});

test('punctuation after the level is dropped', () => {
  const text = '## Tasks\n- a1b2c3: Pair.\n- d4e5f6: hand,\n- 0a1b2c: explain;\n';
  const parsed = parseDelegationWorksheet(text);
  assert.deepEqual(validRows(parsed).map((r) => r.level), ['pair', 'hand', 'explain']);
  assert.equal(parsed.invalidLevels.length, 0);
});

test('a renamed Tasks heading, at any level, still finds the rows', () => {
  const renamed = parseDelegationWorksheet('# My tasks\n- a1b2c3: pair\n');
  assert.equal(renamed.headingFound, false);
  assert.equal(validRows(renamed).length, 1);
  const deeper = parseDelegationWorksheet('### Tasks:\n- a1b2c3: pair\n');
  assert.equal(deeper.headingFound, true);
  assert.equal(validRows(deeper).length, 1);
});

test('the instructions above the rows do not become rows', () => {
  const text = template().replace('## Tasks', '## Work');
  const parsed = parseDelegationWorksheet(text + '- a1b2c3: pair\n');
  assert.deepEqual(validRows(parsed).map((r) => r.id), ['a1b2c3']);
});

test('lines that hold an id but are not rows are counted, not quoted', () => {
  const text = '## Tasks\n- a1b2c3 pair\n- d4e5f6: hand\nnotes on 0a1b2c later\n';
  const parsed = parseDelegationWorksheet(text);
  assert.equal(parsed.ignored.length, 2);
  assert.deepEqual(validRows(parsed).map((r) => r.id), ['d4e5f6']);
});

test('an ordinary word of six letters is not taken for an id', () => {
  const parsed = parseDelegationWorksheet('## Tasks\nfacade and decade\n');
  assert.equal(parsed.ignored.length, 0);
});
