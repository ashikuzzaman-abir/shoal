import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { HEADINGS, checkHandoff, countWords, readSections } from './handoff.mjs';
import { hasCost, judgeRuns } from './log.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const template = readFileSync(join(root, 'worksheets', 'ch08-handoff.md'), 'utf8');

function note(bodies) {
  return [
    '# Handoff note',
    '',
    ...HEADINGS.flatMap((h) => [`## ${h}`, '', bodies[h] ?? '', '']),
  ].join('\n');
}

const full = Object.fromEntries(
  HEADINGS.map((h) => [h, `Five or more words for ${h.toLowerCase()} here.`]),
);

describe('checkHandoff', () => {
  it('the template as shipped fails under every heading', () => {
    const { problems } = checkHandoff(template);
    assert.equal(problems.length, HEADINGS.length);
    for (const p of problems) assert.match(p, /has nothing under it$/);
  });

  it('passes a note with text under every heading', () => {
    const { problems, words } = checkHandoff(note(full));
    assert.deepEqual(problems, []);
    assert.equal(words.length, 6);
  });

  it('names a heading that is short, missing or repeated', () => {
    const short = checkHandoff(note({ ...full, Traps: 'none' }));
    assert.deepEqual(short.problems, ['"Traps" has 1 word under it']);
    const text = note(full).replace('## Next', '## Later');
    assert.deepEqual(checkHandoff(text).problems, ['no "## Next" heading']);
    const twice = `${note(full)}\n## State\n\nAgain with five more words.\n`;
    assert.deepEqual(checkHandoff(twice).problems, ['"## State" appears 2 times']);
  });

  it('does not count HTML comments, and stops at the next heading', () => {
    const text = note({
      ...full,
      Done: '<!-- what is finished, with commits -->\nTwo words',
    });
    assert.deepEqual(checkHandoff(text).problems, ['"Done" has 2 words under it']);
  });

  it('matches headings in any case, with a colon, and with CRLF', () => {
    const text = note(full)
      .replace('## How to verify', '## how to VERIFY:')
      .replace(/\n/g, '\r\n');
    assert.deepEqual(checkHandoff(text).problems, []);
  });

  it('counts words with hyphens and apostrophes as one', () => {
    assert.equal(countWords("it's a step-4 trap"), 4);
    assert.deepEqual(readSections('## A\n\nx y\n# Title\nz'), [{ title: 'A', words: 2 }]);
  });
});

describe('the Leverage Log cost rule', () => {
  const run = (cost) => ({ task: 'repository step', cost });

  it('a cost needs a usd number of 0 or more', () => {
    assert.equal(hasCost(run({ usd: 0.42, tokens_in: null })), true);
    assert.equal(hasCost(run({ usd: 0 })), true);
    for (const bad of [null, undefined, {}, { usd: '0.4' }, { usd: -1 }, { usd: NaN }]) {
      assert.equal(hasCost(run(bad)), false, JSON.stringify(bad));
    }
  });

  it('needs two runs and at least one with a cost', () => {
    assert.deepEqual(judgeRuns([run({ usd: 1 })]), { ok: false, runs: 1, costed: 1 });
    assert.deepEqual(judgeRuns([run(null), run(null)]), { ok: false, runs: 2, costed: 0 });
    assert.deepEqual(judgeRuns([run(null), run({ usd: 0.1 })]), {
      ok: true,
      runs: 2,
      costed: 1,
    });
  });
});
