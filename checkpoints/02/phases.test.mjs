// Unit tests for checkpoint 02's pure logic. Fixtures are abstract: block
// ids, labels and filler. None of them looks like a real session.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  LABELS,
  blockIds,
  compare,
  isPlaceholderTranscript,
  parseKey,
  parseWorksheet,
} from './phases.mjs';

function keyWith(blocks, extra = {}) {
  return {
    version: 1,
    status: 'ready',
    labels: [...LABELS],
    pass_ratio: 0.8,
    transcripts: [{ id: 'one', file: 'x.txt', blocks }],
    ...extra,
  };
}

const TEN = {
  B01: ['Plan'],
  B02: ['Explore', 'Plan'],
  B03: ['Edit'],
  B04: ['Verify'],
  B05: ['Steer'],
  B06: ['Plan'],
  B07: ['Explore'],
  B08: ['Edit'],
  B09: ['Verify'],
  B10: ['Steer'],
};

function sheet(rows) {
  return rows.map(([id, value]) => `${id}: ${value}`).join('\n');
}

test('a text with the author marker is a placeholder', () => {
  assert.equal(isPlaceholderTranscript('[AUTHOR: ...]\n=== B01 ===\n...'), true);
});

test('a text without marker lines is a placeholder', () => {
  assert.equal(isPlaceholderTranscript('...\n...\n'), true);
});

test('a text with marker lines and no author marker is a transcript', () => {
  assert.equal(isPlaceholderTranscript('...\n=== B01 ===\n...\n'), false);
});

test('blockIds lists marker ids in order and ignores near misses', () => {
  const text = ['...', '=== B02 ===', '=== B01 ===', '== B03 ==', ' === B04 ===']
    .join('\n');
  assert.deepEqual(blockIds(text), ['B02', 'B01']);
});

test('blockIds accepts CRLF line endings and three-digit ids', () => {
  assert.deepEqual(blockIds('=== B01 ===\r\n...\r\n=== B100 ===\r\n'), [
    'B01',
    'B100',
  ]);
});

test('parseKey accepts a valid key and a placeholder key', () => {
  assert.equal(parseKey(keyWith(TEN)).status, 'ready');
  const placeholder = keyWith({}, { status: 'placeholder' });
  assert.equal(parseKey(placeholder).status, 'placeholder');
});

test('parseKey rejects every malformed key', () => {
  const bad = [
    [keyWith(TEN, { version: 2 }), /version must be 1/],
    [keyWith(TEN, { status: 'done' }), /status must be/],
    [keyWith(TEN, { labels: [] }), /labels must be/],
    [keyWith(TEN, { labels: ['Plan', 'Dance'] }), /labels must be/],
    [keyWith(TEN, { pass_ratio: 0 }), /pass_ratio/],
    [keyWith(TEN, { pass_ratio: 1.5 }), /pass_ratio/],
    [keyWith({ b1: ['Plan'] }), /bad block id/],
    [keyWith({ B01: [] }), /at least one accepted label/],
    [keyWith({ B01: ['Dance'] }), /unknown label/],
    [keyWith({}), /needs blocks/],
    [
      keyWith(TEN, {
        transcripts: [
          { id: 'one', file: 'a', blocks: {} },
          { id: 'one', file: 'b', blocks: {} },
        ],
      }),
      /duplicate transcript id/,
    ],
    [null, /JSON object/],
  ];
  for (const [key, message] of bad) {
    assert.throws(() => parseKey(key), message);
  }
});

test('parseWorksheet ignores case, bullets, trailing words and CRLF', () => {
  const bom = String.fromCharCode(0xfeff);
  const lines = ['## one', 'B01: explore', '- B02: EXPLORE.', '* B03: Edit - ...'];
  const text = bom + lines.join(String.fromCharCode(13, 10));
  const parsed = parseWorksheet(text);
  assert.deepEqual(parsed.sections.one, {
    B01: 'explore',
    B02: 'EXPLORE',
    B03: 'Edit',
  });
  assert.deepEqual(parsed.duplicates, []);
});

test('parseWorksheet reports a duplicate row and keeps the first', () => {
  const parsed = parseWorksheet('## one\nB01: Plan\nB01: Edit\n');
  assert.deepEqual(parsed.sections.one, { B01: 'Plan' });
  assert.deepEqual(parsed.duplicates, [{ transcript: 'one', block: 'B01' }]);
});

test('parseWorksheet keeps rows before any heading under an empty name', () => {
  const parsed = parseWorksheet('B01: Plan\n## one\nB02: Edit\n');
  assert.deepEqual(parsed.sections[''], { B01: 'Plan' });
  assert.deepEqual(parsed.sections.one, { B02: 'Edit' });
});

test('parseWorksheet reads two sections; an empty value is unlabelled', () => {
  const parsed = parseWorksheet('## a\nB01:\n## b\nB01: Steer\nnot a row\n');
  assert.deepEqual(parsed.sections.a, { B01: '' });
  assert.deepEqual(parsed.sections.b, { B01: 'Steer' });
});

test('compare accepts any of the labels listed for a block', () => {
  const key = keyWith({ B01: ['Explore', 'Plan'], B02: ['Edit'] });
  const worksheet = parseWorksheet(sheet([['B01', 'plan'], ['B02', 'Edit']]));
  const [result] = compare(key, worksheet);
  assert.equal(result.correct, 2);
  assert.equal(result.total, 2);
  assert.deepEqual(result.wrong, []);
});

test('compare reports unknown ids, missing labels and invalid words', () => {
  const key = keyWith({ B01: ['Plan'], B02: ['Edit'], B03: ['Verify'] });
  const worksheet = parseWorksheet(
    sheet([['B01', 'Plan'], ['B03', 'Dance'], ['B09', 'Edit']]),
  );
  const [result] = compare(key, worksheet);
  assert.deepEqual(result.missing, ['B02']);
  assert.deepEqual(result.invalid, [{ block: 'B03', value: 'Dance' }]);
  assert.deepEqual(result.unknown, ['B09']);
  assert.equal(result.correct, 1);
});

test('compare lists each wrong block with the accepted labels', () => {
  const key = keyWith({ B01: ['Plan'], B02: ['Edit', 'Verify'] });
  const worksheet = parseWorksheet(sheet([['B01', 'Edit'], ['B02', 'Steer']]));
  const [result] = compare(key, worksheet);
  assert.deepEqual(result.wrong, [
    { block: 'B01', given: 'Edit', accepted: ['Plan'] },
    { block: 'B02', given: 'Steer', accepted: ['Edit', 'Verify'] },
  ]);
});

test('compare needs 8 of 10 at the default pass mark', () => {
  const key = keyWith(TEN);
  const right = Object.entries(TEN).map(([b, l]) => [b, l[0]]);
  const rows = (wrong) =>
    right.map(([b, l], i) => [b, i < wrong ? 'Steer' : l]);
  const atPass = compare(key, parseWorksheet(sheet(rows(2))))[0];
  assert.equal(atPass.needed, 8);
  assert.equal(atPass.correct, 8);
  assert.ok(atPass.correct >= atPass.needed);
  const below = compare(key, parseWorksheet(sheet(rows(3))))[0];
  assert.equal(below.correct, 7);
  assert.ok(below.correct < below.needed);
});

test('compare takes rows before any heading for a single transcript', () => {
  const key = keyWith({ B01: ['Plan'] });
  const [result] = compare(key, parseWorksheet('B01: Plan\n'));
  assert.equal(result.correct, 1);
});

test('compare matches the section heading ignoring case', () => {
  const key = keyWith({ B01: ['Plan'], B02: ['Edit'] });
  const text = '## One\nB01: Plan\nB02: Edit\n';
  const [result] = compare(key, parseWorksheet(text));
  assert.equal(result.correct, 2);
  assert.deepEqual(result.missing, []);
});

test('compare uses the only section of a single-transcript key', () => {
  const key = keyWith({ B01: ['Plan'], B02: ['Edit'] });
  const text = '## Session\nB01: Plan\nB02: Edit\nB02: Plan\n';
  const [result] = compare(key, parseWorksheet(text));
  assert.equal(result.correct, 2);
  assert.deepEqual(result.duplicates, ['B02']);
});

test('compare does not guess among several sections of a longer key', () => {
  const key = keyWith({ B01: ['Plan'] }, {
    transcripts: [
      { id: 'one', file: 'a.txt', blocks: { B01: ['Plan'] } },
      { id: 'two', file: 'b.txt', blocks: { B01: ['Edit'] } },
    ],
  });
  const text = '## ONE\nB01: Plan\n## Other\nB01: Edit\n';
  const [one, two] = compare(key, parseWorksheet(text));
  assert.equal(one.correct, 1);
  assert.deepEqual(two.missing, ['B01']);
});

test('the shipped key and transcript agree', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const key = parseKey(
    JSON.parse(readFileSync(join(root, 'checkpoints', '02', 'key.json'), 'utf8')),
  );
  for (const t of key.transcripts) {
    const text = readFileSync(join(root, t.file), 'utf8');
    if (key.status !== 'ready') {
      assert.deepEqual(t.blocks, {});
      assert.equal(isPlaceholderTranscript(text), true);
    } else {
      assert.equal(isPlaceholderTranscript(text), false);
      assert.deepEqual(blockIds(text), Object.keys(t.blocks));
    }
  }
});
