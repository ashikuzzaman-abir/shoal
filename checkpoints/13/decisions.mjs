// Pure rules for checkpoint 13's decision checks (checks 6 and 7): the
// reader's copy of worksheets/ch13-decisions.md, read against key.json.
// No I/O except in checkArtefact, which reads the file a card names.
//
// parseDecisions    one entry per "### Card N" section: Mechanism, Why,
//                   Built
// normaliseMechanism  "MCP server" -> mcp, "CLAUDE.md" -> claude-md, ...
// judgeDecisions    answered cards, matches against the key, misses
// checkArtefact     what a Built: path must be for its mechanism
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, isAbsolute, join, normalize, relative } from 'node:path';
import { checkSkillDir, splitFrontmatter } from '../09/frontmatter.mjs';
import { AGENT_KEYS } from '../11/agent.mjs';

export const MECHANISMS = [
  'hook',
  'skill',
  'subagent',
  'mcp',
  'cli',
  'plugin',
  'prompt',
  'claude-md',
];
// The mechanisms a card can be built as, for check 7.
export const BUILDABLE = ['hook', 'skill', 'subagent', 'cli'];
export const WHY_MIN_WORDS = 8;
export const CARDS = 8;

const ALIASES = new Map([
  ['hooks', 'hook'],
  ['a hook', 'hook'],
  ['skills', 'skill'],
  ['a skill', 'skill'],
  ['agent', 'subagent'],
  ['sub-agent', 'subagent'],
  ['sub agent', 'subagent'],
  ['a subagent', 'subagent'],
  ['mcp server', 'mcp'],
  ['an mcp server', 'mcp'],
  ['mcp-server', 'mcp'],
  ['cli script', 'cli'],
  ['a cli', 'cli'],
  ['the cli', 'cli'],
  ['command line', 'cli'],
  ['a plugin', 'plugin'],
  ['plain prompt', 'prompt'],
  ['a prompt', 'prompt'],
  ['one-off prompt', 'prompt'],
  ['claude.md', 'claude-md'],
  ['claudemd', 'claude-md'],
  ['claude md', 'claude-md'],
]);

// One of MECHANISMS, or null for an empty or unknown value. Backticks,
// a trailing full stop and case are ignored.
export function normaliseMechanism(raw) {
  if (typeof raw !== 'string') return null;
  const value = raw
    .replace(/[`*_]/g, ' ')
    .trim()
    .replace(/[.;,]+$/, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
  if (value === '') return null;
  if (MECHANISMS.includes(value)) return value;
  return ALIASES.get(value) ?? null;
}

const FIELD = /^\s*(Mechanism|Why|Built)\s*:\s*(.*)$/i;

// { cards: [{ card, mechanism, value, why, built }] } in file order.
export function parseDecisions(text) {
  const lines = text.replace(/<!--[\s\S]*?(-->|$)/g, '').split(/\r?\n/);
  const cards = [];
  let current = null;
  let field = null;
  for (const line of lines) {
    const head = /^#{2,4}\s+Card\s+(\d+)\b/i.exec(line);
    if (head) {
      current = { card: Number(head[1]), mechanism: '', value: null, why: '', built: '' };
      cards.push(current);
      field = null;
      continue;
    }
    if (/^#{1,6}\s/.test(line)) {
      current = null;
      field = null;
      continue;
    }
    if (current === null) continue;
    const m = FIELD.exec(line);
    if (m) {
      field = m[1].toLowerCase();
      if (field === 'mechanism') current.mechanism = m[2].trim();
      if (field === 'why') current.why = m[2].trim();
      if (field === 'built') current.built = m[2].trim().replace(/^`|`$/g, '');
      if (field !== 'why') field = null;
      continue;
    }
    if (field === 'why' && line.trim() !== '') current.why = `${current.why} ${line.trim()}`.trim();
    else if (line.trim() === '') field = null;
  }
  for (const c of cards) c.value = normaliseMechanism(c.mechanism);
  return { cards };
}

const words = (text) => (text.match(/[A-Za-z0-9][A-Za-z0-9'-]*/g) ?? []).length;

// Judges the parsed worksheet against key.json. Returns { answered,
// matches, misses, problems }: answered and matches are card numbers;
// a miss is { card, given, accepted }.
export function judgeDecisions(parsed, key) {
  const problems = [];
  const answered = [];
  const matches = [];
  const misses = [];
  for (const entry of key.cards) {
    const found = parsed.cards.filter((c) => c.card === entry.card);
    if (found.length === 0) {
      problems.push(`card ${entry.card} has no section`);
      continue;
    }
    const c = found[0];
    if (c.mechanism === '') {
      problems.push(`card ${entry.card} has no mechanism`);
      continue;
    }
    if (c.value === null) {
      problems.push(`card ${entry.card}: "${c.mechanism}" is not one of ${MECHANISMS.join(', ')}`);
      continue;
    }
    if (words(c.why) < WHY_MIN_WORDS) {
      problems.push(`card ${entry.card}: the Why: line has ${words(c.why)} words (at least ${WHY_MIN_WORDS})`);
      continue;
    }
    answered.push(entry.card);
    if (entry.accepted.includes(c.value)) matches.push(entry.card);
    else misses.push({ card: entry.card, given: c.value, accepted: entry.accepted });
  }
  return { answered, matches, misses, problems };
}

function inside(root, full) {
  const rel = relative(root, full);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

const PLATFORM = /^\s*(\/\/|\*|#)\s*Tested on\b.*\b(Windows|macOS|Linux)\b/im;

function nodeCheck(file) {
  const run = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (run.status === 0) return null;
  const why = (run.stderr ?? '').split(/\r?\n/).find((l) => /Error/.test(l));
  return `fails node --check${why ? `: ${why.trim()}` : ''}`;
}

function settingsText(root) {
  const file = join(root, '.claude', 'settings.json');
  if (!existsSync(file)) return null;
  try {
    const hooks = JSON.parse(readFileSync(file, 'utf8')).hooks ?? {};
    return JSON.stringify(hooks).split('\\\\').join('/');
  } catch {
    return null;
  }
}

// What the file a card names must be for its mechanism. `path` is
// relative to `root`. Returns { ok, problems, what }.
export function checkArtefact(root, mechanism, path) {
  const rel = path.split('\\').join('/').replace(/^\.\//, '').replace(/\/$/, '');
  const full = normalize(join(root, rel));
  if (!inside(root, full)) return { ok: false, problems: [`${path} is not inside the repository`] };
  if (!existsSync(full)) return { ok: false, problems: [`${rel} does not exist`] };
  const problems = [];
  if (mechanism === 'skill') {
    const m = /^\.claude\/skills\/([^/]+)(\/SKILL\.md)?$/.exec(rel);
    if (!m) return { ok: false, problems: [`${rel} is not a folder in .claude/skills/`] };
    const result = checkSkillDir(root, m[1]);
    problems.push(...result.problems);
    return { ok: problems.length === 0, problems, what: `.claude/skills/${m[1]}/` };
  }
  if (mechanism === 'hook') {
    if (!/^\.claude\/hooks\/[^/]+\.(mjs|cjs|js)$/.test(rel)) {
      return { ok: false, problems: [`${rel} is not a Node script in .claude/hooks/`] };
    }
    const bad = nodeCheck(full);
    if (bad) problems.push(`${rel} ${bad}`);
    const head = readFileSync(full, 'utf8').split(/\r?\n/).slice(0, 30).join('\n');
    if (!PLATFORM.test(head)) problems.push(`${rel} has no "Tested on <platform>" line in its header`);
    const wiring = settingsText(root);
    const name = basename(rel);
    if (wiring === null) problems.push('.claude/settings.json does not parse');
    else if (!wiring.includes(`.claude/hooks/${name}`)) {
      problems.push(`${name} is not wired in .claude/settings.json`);
    } else if (!wiring.includes(`\${CLAUDE_PROJECT_DIR}/.claude/hooks/${name}`)) {
      problems.push(`${name} is not wired from \${CLAUDE_PROJECT_DIR}`);
    }
    return { ok: problems.length === 0, problems, what: rel };
  }
  if (mechanism === 'subagent') {
    if (!/^\.claude\/agents\/[^/]+\.md$/.test(rel)) {
      return { ok: false, problems: [`${rel} is not a .md file in .claude/agents/`] };
    }
    const split = splitFrontmatter(readFileSync(full, 'utf8'));
    if (!split.ok) return { ok: false, problems: [`${rel}: ${split.error}`] };
    const { data, body } = split;
    for (const k of Object.keys(data)) {
      if (!AGENT_KEYS.includes(k)) problems.push(`${rel}: unknown frontmatter key "${k}"`);
    }
    const base = basename(rel, '.md');
    if (data.name !== base) problems.push(`${rel}: name is "${data.name}", not "${base}"`);
    if (typeof data.description !== 'string' || data.description.trim() === '') {
      problems.push(`${rel}: description is missing`);
    }
    if (body.trim() === '') problems.push(`${rel}: the body is empty`);
    return { ok: problems.length === 0, problems, what: rel };
  }
  if (mechanism === 'cli') {
    if (!/^scripts\/[^/]+\.(mjs|cjs|js)$/.test(rel) || !statSync(full).isFile()) {
      return { ok: false, problems: [`${rel} is not a Node script in scripts/`] };
    }
    const bad = nodeCheck(full);
    if (bad) problems.push(`${rel} ${bad}`);
    let scripts = {};
    try {
      scripts = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts ?? {};
    } catch {
      problems.push('package.json does not parse');
    }
    const runs = Object.entries(scripts).filter(([, cmd]) => String(cmd).includes(rel));
    if (runs.length === 0) problems.push(`no npm script in package.json runs ${rel}`);
    return { ok: problems.length === 0, problems, what: rel };
  }
  return {
    ok: false,
    problems: [`a ${mechanism} cannot be checked as a file; build a ${BUILDABLE.join(', ')} card`],
  };
}
