// Pure rules for checkpoint 05's CLAUDE.md check. No I/O: check.mjs reads
// the file and hands its text here.
//
// The check is a floor, not a grade. It cannot tell whether a line changes
// what the agent does; the chapter's runs tell you that. It only catches a
// file that is still too long, still carries the starter's contradictions,
// leaves out the rules every later chapter relies on, or holds a secret.

export const MAX_LINES = 80;

// Lines from the starter file that contradict the code or another line.
// Each has a name the reader can search for. A phrase right after a
// negation ("never use tabs for indentation", "no date prefix") is the
// opposite instruction, so it is not reported.
const NOT_AFTER = "(?<!\\b(?:never|not|no|don't|without)\\s+(?:use\\s+|a\\s+)?)";

export const MARKERS = [
  { name: 'npx jest', pattern: /npx\s+jest/i },
  { name: 'test:unit', pattern: /test:unit/i },
  {
    name: 'a date-prefixed migration name',
    pattern: new RegExp(`\\b\\d{8}_[a-z0-9_]+|${NOT_AFTER}\\bdate prefix`, 'i'),
  },
  { name: '"fixed directly"', pattern: /fixed directly/i },
  { name: 'port 8080', pattern: /\b8080\b/ },
  { name: '.js imports', pattern: /(^|[^\w])\.js\b|\w\.js['"]/ },
  {
    name: 'tabs',
    pattern: new RegExp(`\\t|${NOT_AFTER}\\b(?:use )?tabs for indentation`, 'i'),
  },
];

const NEGATION = /\b(never|not|don't)\b/i;

// True for a line that says released migrations are not edited.
export function statesMigrationsRule(line) {
  return (
    /migrations\/applied/.test(line) &&
    NEGATION.test(line) &&
    /\bedit/i.test(line)
  );
}

const REQUIRED = [
  {
    name: 'the migrations rule (never edit migrations/applied/)',
    test: (lines) => lines.some(statesMigrationsRule),
  },
  { name: 'npm test', test: (lines) => lines.some((l) => /npm test\b/.test(l)) },
  {
    name: 'npm run typecheck',
    test: (lines) => lines.some((l) => /npm run typecheck\b/.test(l)),
  },
];

// The key prefix is assembled so that this file never holds it literally:
// secret scanners, and the book's own pre-push check, search for it.
const KEY_PREFIX = ['sk', 'ant', ''].join('-');
const SECRETS = new RegExp(`shoal-canary-|${KEY_PREFIX}`, 'i');

const BOM = new RegExp('^' + String.fromCharCode(0xfeff));

export function splitLines(text) {
  const lines = text.replace(BOM, '').split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines.map((l) => l.replace(/\r$/, ''));
}

// Returns { lines, problems } where problems is a list of short sentences,
// empty when the file passes.
export function lintClaudeMd(text) {
  const lines = splitLines(text);
  const problems = [];
  if (lines.length > MAX_LINES) {
    problems.push(`${lines.length} lines, more than ${MAX_LINES}`);
  }
  const found = [];
  for (const marker of MARKERS) {
    const at = lines.findIndex((l) => marker.pattern.test(l));
    if (at !== -1) found.push({ at, name: marker.name });
  }
  found.sort((a, b) => a.at - b.at);
  for (const { at, name } of found) {
    problems.push(`line ${at + 1} still has ${name}`);
  }
  for (const rule of REQUIRED) {
    if (!rule.test(lines)) problems.push(`does not state ${rule.name}`);
  }
  const secret = lines.findIndex((l) => SECRETS.test(l));
  if (secret !== -1) {
    problems.push(`line ${secret + 1} holds a secret or canary value`);
  }
  return { lines: lines.length, problems };
}
