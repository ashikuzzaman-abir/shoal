// Unit tests for where worksheets are read from. Every test builds its own
// temporary root; none reads the real worksheets/ folder.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { readWorksheet } from './worksheet.mjs';

const NAME = 'chXX-sheet.md';

function tempRoot(files) {
  const root = mkdtempSync(join(tmpdir(), 'shoal-sheet-'));
  for (const [rel, text] of Object.entries(files)) {
    const file = join(root, ...rel.split('/'));
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, text);
  }
  return root;
}

test('the local copy wins over the template', () => {
  const root = tempRoot({
    [`worksheets/${NAME}`]: 'template',
    [`worksheets/local/${NAME}`]: 'local',
  });
  try {
    assert.deepEqual(readWorksheet(root, NAME, {}), {
      text: 'local',
      path: `worksheets/local/${NAME}`,
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the template is used when there is no local copy', () => {
  const root = tempRoot({ [`worksheets/${NAME}`]: 'template' });
  try {
    assert.equal(readWorksheet(root, NAME, {}).path, `worksheets/${NAME}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('SHOAL_WORKSHEET_DIR is searched first, relative to the root', () => {
  const root = tempRoot({
    [`worksheets/local/${NAME}`]: 'local',
    [`checkpoints/XX/sample/${NAME}`]: 'sample',
  });
  try {
    const env = { SHOAL_WORKSHEET_DIR: 'checkpoints/XX/sample' };
    assert.deepEqual(readWorksheet(root, NAME, env), {
      text: 'sample',
      path: `checkpoints/XX/sample/${NAME}`,
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('an override folder outside the root gives an absolute path', () => {
  const root = tempRoot({});
  const other = tempRoot({ [NAME]: 'elsewhere' });
  try {
    const found = readWorksheet(root, NAME, { SHOAL_WORKSHEET_DIR: other });
    assert.deepEqual(found, { text: 'elsewhere', path: join(other, NAME) });
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(other, { recursive: true, force: true });
  }
});

test('an override folder without the file falls through', () => {
  const root = tempRoot({ [`worksheets/${NAME}`]: 'template' });
  try {
    const env = { SHOAL_WORKSHEET_DIR: 'nowhere' };
    assert.equal(readWorksheet(root, NAME, env).text, 'template');
    assert.equal(readWorksheet(root, 'missing.md', env), null);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
