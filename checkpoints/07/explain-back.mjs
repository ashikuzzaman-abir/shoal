// Pure logic for checkpoint 07's explain-back check. The worksheet has
// three questions, each a heading "## N. ..." followed by the question and
// an "Answer:" line. Only the text after "Answer:" counts, up to the next
// heading, with HTML comments removed, so the question itself never counts
// as an answer. The checkpoint checks that each answer is long enough to
// be an explanation; what it says is for the reader and a reviewer.

export const QUESTIONS = 3;
export const MIN_WORDS = 20;

const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;

export function countWords(text) {
  return (text.match(WORD) ?? []).length;
}

function stripComments(text) {
  return text.replace(/<!--[\s\S]*?(-->|$)/g, ' ');
}

// Returns one entry per question heading found: { number, hasAnswerLine,
// words }. Headings are "## 1." to "## 9.", in any order.
export function readAnswers(text) {
  const lines = stripComments(text.replace(/\r\n/g, '\n')).split('\n');
  const sections = [];
  let current = null;
  for (const line of lines) {
    const heading = /^##\s+(\d)\.\s/.exec(line);
    if (heading) {
      current = { number: Number(heading[1]), body: [], answer: null };
      sections.push(current);
      continue;
    }
    if (/^#{1,2}\s/.test(line)) {
      current = null;
      continue;
    }
    if (current === null) continue;
    const start = /^\s*\**answer\**\s*:\**(.*)$/i.exec(line);
    if (current.answer === null && start) {
      current.answer = [start[1]];
    } else if (current.answer !== null) {
      current.answer.push(line);
    }
  }
  return sections.map((s) => ({
    number: s.number,
    hasAnswerLine: s.answer !== null,
    words: s.answer === null ? 0 : countWords(s.answer.join('\n')),
  }));
}

// The problems with a filled-in worksheet, in question order; an empty
// list means every question has an answer of at least `min` words.
export function checkExplainBack(
  text,
  { questions = QUESTIONS, min = MIN_WORDS } = {},
) {
  const answers = readAnswers(text);
  const problems = [];
  for (let n = 1; n <= questions; n += 1) {
    const found = answers.filter((a) => a.number === n);
    if (found.length === 0) {
      problems.push(`question ${n} is missing (a heading "## ${n}. ...")`);
    } else if (found.length > 1) {
      problems.push(`question ${n} appears ${found.length} times`);
    } else if (!found[0].hasAnswerLine) {
      problems.push(`question ${n} has no "Answer:" line`);
    } else if (found[0].words < min) {
      const words = found[0].words;
      problems.push(
        `question ${n} has ${words === 0 ? 'no answer' : `${words} words`}` +
          `, at least ${min} needed`,
      );
    }
  }
  return { answers, problems };
}
