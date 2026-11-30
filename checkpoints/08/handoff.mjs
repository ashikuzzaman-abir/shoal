// Pure logic for checkpoint 08's handoff-note check. The note has six
// headings, "## State" to "## How to verify", each once. Under each one,
// up to the next heading and with HTML comments removed, there must be
// some text of the reader's own: at least MIN_WORDS words. The template's
// guidance sits in HTML comments, so an untouched template has none.
// Whether the note is any good is for the person who resumes from it.

export const HEADINGS = ['State', 'Done', 'Next', 'Decisions', 'Traps', 'How to verify'];
export const MIN_WORDS = 5;

const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;

export function countWords(text) {
  return (text.match(WORD) ?? []).length;
}

function stripComments(text) {
  return text.replace(/<!--[\s\S]*?(-->|$)/g, ' ');
}

function key(title) {
  return title.trim().replace(/\s+/g, ' ').replace(/:$/, '').toLowerCase();
}

// One entry per "## " heading: { title, words }.
export function readSections(text) {
  const lines = stripComments(text.replace(/\r\n/g, '\n')).split('\n');
  const sections = [];
  let current = null;
  for (const line of lines) {
    const heading = /^##\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      current = { title: heading[1], body: [] };
      sections.push(current);
      continue;
    }
    if (/^#\s/.test(line)) {
      current = null;
      continue;
    }
    if (current) current.body.push(line);
  }
  return sections.map((s) => ({ title: s.title, words: countWords(s.body.join('\n')) }));
}

// The problems with a note, in heading order; an empty list means every
// heading is there once with at least `min` words under it.
export function checkHandoff(text, { min = MIN_WORDS } = {}) {
  const sections = readSections(text);
  const problems = [];
  const words = [];
  for (const title of HEADINGS) {
    const found = sections.filter((s) => key(s.title) === key(title));
    if (found.length === 0) {
      problems.push(`no "## ${title}" heading`);
    } else if (found.length > 1) {
      problems.push(`"## ${title}" appears ${found.length} times`);
    } else if (found[0].words < min) {
      const n = found[0].words;
      const what = n === 0 ? 'nothing' : n === 1 ? '1 word' : `${n} words`;
      problems.push(`"${title}" has ${what} under it`);
    } else {
      words.push(found[0].words);
    }
  }
  return { problems, words };
}
