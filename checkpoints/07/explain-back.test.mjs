import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkExplainBack, countWords, readAnswers } from './explain-back.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const template = readFileSync(
  join(root, 'worksheets', 'ch07-explain-back.md'),
  'utf8',
);

const long = 'word '.repeat(20).trim();

function sheet(answers) {
  return answers
    .map((a, i) => `## ${i + 1}. Question ${i + 1}?\n\nWhy is it so?\n\n${a}\n`)
    .join('\n');
}

describe('countWords', () => {
  it('counts runs of letters and digits, keeping contractions whole', () => {
    assert.equal(countWords("it's the issues_fts table, 0005 too"), 7);
    assert.equal(countWords(''), 0);
    assert.equal(countWords('-- * --'), 0);
  });
});

describe('readAnswers', () => {
  it('counts only the text after Answer:, not the question', () => {
    const [a] = readAnswers(
      '## 1. Why?\n\nA long question text here.\n\nAnswer: two words\n',
    );
    assert.deepEqual(a, { number: 1, hasAnswerLine: true, words: 2 });
  });

  it('ignores HTML comments, and stops at the next heading', () => {
    const text =
      '## 1. Q?\nAnswer:\n<!-- write here, a hint of many words -->\n' +
      'three real words\n' +
      '# Notes\nnot part of it\n## 2. Q?\nAnswer: one\n';
    const answers = readAnswers(text);
    assert.deepEqual(
      answers.map((a) => a.words),
      [3, 1],
    );
  });

  it('accepts a bold Answer label and CRLF line ends', () => {
    const [a] = readAnswers('## 1. Q?\r\n**Answer:** yes it does\r\n');
    assert.equal(a.words, 3);
  });
});

describe('checkExplainBack', () => {
  it('fails the template as shipped, on every question', () => {
    const { problems } = checkExplainBack(template);
    assert.deepEqual(problems, [
      'question 1 has no answer, at least 20 needed',
      'question 2 has no answer, at least 20 needed',
      'question 3 has no answer, at least 20 needed',
    ]);
  });

  it('passes three answers of at least twenty words', () => {
    const text = sheet([
      `Answer: ${long}`,
      `Answer:\n${long}`,
      `Answer: ${long} more`,
    ]);
    assert.deepEqual(checkExplainBack(text).problems, []);
  });

  it('names a short answer, a missing Answer line and a missing question', () => {
    const text = sheet(['Answer: too short', long]);
    assert.deepEqual(checkExplainBack(text).problems, [
      'question 1 has 2 words, at least 20 needed',
      'question 2 has no "Answer:" line',
      'question 3 is missing (a heading "## 3. ...")',
    ]);
  });

  it('refuses a question that appears twice', () => {
    const text = sheet([`Answer: ${long}`, `Answer: ${long}`, `Answer: ${long}`]);
    const twice = `${text}\n## 2. Again?\nAnswer: ${long}\n`;
    assert.deepEqual(checkExplainBack(twice).problems, [
      'question 2 appears 2 times',
    ]);
  });

  it('passes the sample answers when they ship', () => {
    let sample;
    try {
      sample = readFileSync(
        join(root, 'checkpoints', '07', 'sample', 'ch07-explain-back.md'),
        'utf8',
      );
    } catch {
      return;
    }
    assert.deepEqual(checkExplainBack(sample).problems, []);
  });
});
