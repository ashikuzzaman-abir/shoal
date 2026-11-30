// A small validator for Claude Code skill files (SKILL.md), used by
// checkpoint 09 and reused by later chapters for subagent and plugin files.
// It covers only the rules and keys the book uses, from the skills pages of
// the Claude Code and Agent Skills documentation as checked on 2026-11-30;
// it is not a copy of any published schema.
//
// The pure functions (splitFrontmatter, checkName, checkDescription,
// checkBody, linkedFiles, lintTriggers, checkSkillText) take text and
// return problems as plain sentences. checkSkillDir reads a folder and runs
// `node --check` on its scripts.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, isAbsolute, join, normalize, relative } from 'node:path';
import { parse } from 'yaml';

export const NAME_MAX = 64;
export const DESCRIPTION_MAX = 1024;
// Claude Code truncates description plus when_to_use at this many
// characters in the skill listing.
export const LISTING_MAX = 1536;
export const BODY_MAX_LINES = 500;
export const NAME_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const RESERVED = ['anthropic', 'claude'];

// The frontmatter keys Claude Code documents for skills. Claude Code
// ignores any other key without a word, so a misspelt key is reported here.
export const SKILL_KEYS = [
  'name',
  'description',
  'when_to_use',
  'argument-hint',
  'arguments',
  'disable-model-invocation',
  'user-invocable',
  'allowed-tools',
  'disallowed-tools',
  'model',
  'effort',
  'context',
  'agent',
  'background',
  'hooks',
  'paths',
  'shell',
  'metadata',
  'license',
  'compatibility',
];

const SCRIPT = /\.(mjs|cjs|js)$/;

// { ok: true, data, body, bodyLine } or { ok: false, error }. The
// frontmatter must open on the first line of the file; bodyLine is the
// 1-based line on which the body starts.
export function splitFrontmatter(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  if (lines[0]?.trim() !== '---') {
    return { ok: false, error: 'the file does not start with a --- line' };
  }
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === '---');
  if (end === -1) {
    return { ok: false, error: 'the frontmatter has no closing --- line' };
  }
  let data;
  try {
    data = parse(lines.slice(1, end).join('\n'));
  } catch (err) {
    const first = String(err.message).split('\n')[0];
    return { ok: false, error: `the frontmatter is not valid YAML: ${first}` };
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, error: 'the frontmatter is not a set of key: value lines' };
  }
  return { ok: true, data, body: lines.slice(end + 1).join('\n'), bodyLine: end + 2 };
}

export function checkName(name, folder) {
  if (typeof name !== 'string' || name === '') return ['name is missing'];
  const problems = [];
  if (name.length > NAME_MAX) {
    problems.push(`name is ${name.length} characters (at most ${NAME_MAX})`);
  }
  if (!NAME_PATTERN.test(name)) {
    problems.push(`name "${name}" is not lowercase words joined by hyphens`);
  }
  for (const word of RESERVED) {
    if (name.includes(word)) problems.push(`name "${name}" contains "${word}"`);
  }
  if (folder !== undefined && name !== folder) {
    problems.push(`name "${name}" does not match its folder "${folder}"`);
  }
  return problems;
}

export function checkDescription(description, whenToUse) {
  if (typeof description !== 'string' || description.trim() === '') {
    return ['description is missing or empty'];
  }
  const problems = [];
  if (description.length > DESCRIPTION_MAX) {
    problems.push(
      `description is ${description.length} characters (at most ${DESCRIPTION_MAX})`,
    );
  }
  if (/[<>]/.test(description)) problems.push('description contains < or >');
  const extra = typeof whenToUse === 'string' ? whenToUse.length : 0;
  if (description.length + extra > LISTING_MAX) {
    problems.push(
      `description and when_to_use are ${description.length + extra} characters; ` +
        `the skill listing cuts them at ${LISTING_MAX}`,
    );
  }
  return problems;
}

export function checkKeys(data, allowed = SKILL_KEYS) {
  return Object.keys(data)
    .filter((k) => !allowed.includes(k))
    .map((k) => `unknown frontmatter key "${k}" (Claude Code would ignore it)`);
}

export function checkBody(body) {
  const lines = body.split(/\r?\n/);
  while (lines.length > 0 && lines.at(-1).trim() === '') lines.pop();
  const problems = [];
  if (lines.every((l) => l.trim() === '')) problems.push('the body is empty');
  if (lines.length > BODY_MAX_LINES) {
    problems.push(`the body is ${lines.length} lines (at most ${BODY_MAX_LINES})`);
  }
  return { lines: lines.length, problems };
}

function stripFences(body) {
  return body.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, '');
}

function cleanTarget(raw) {
  const target = raw.trim().replace(/^<|>$/g, '').split(/\s+/)[0] ?? '';
  return target.split('#')[0].split('?')[0];
}

// Paths, relative to the skill folder, that the body points at: Markdown
// links outside code blocks, and ${CLAUDE_SKILL_DIR}/... anywhere.
export function linkedFiles(body) {
  const found = new Set();
  const prose = stripFences(body).replace(/`[^`\n]*`/g, '');
  for (const m of prose.matchAll(/\[[^\]\n]*\]\(([^)\n]+)\)/g)) {
    const target = cleanTarget(m[1]);
    if (target === '' || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
    if (target.startsWith('/')) continue;
    found.add(target.replace(/^\.\//, ''));
  }
  for (const m of body.matchAll(/\$\{CLAUDE_SKILL_DIR\}[\\/]([\w./\\-]+)/g)) {
    found.add(m[1].replace(/\\/g, '/').replace(/[.,;:]+$/, ''));
  }
  return [...found].sort();
}

function words(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, ' ');
}

// The description lint: at least one action word and at least `min` of
// the trigger words (each may be several words, matched as whole words).
// It shows that the words are there, not that the skill fires.
export function lintTriggers(description, { actions, triggers, min }) {
  const text = ` ${words(description ?? '')} `;
  const has = (w) => text.includes(` ${words(w).trim()} `);
  const action = actions.filter(has);
  const trigger = triggers.filter(has);
  const problems = [];
  if (action.length === 0) {
    problems.push(`names no action (use one of: ${actions.join(', ')})`);
  }
  if (trigger.length < min) {
    problems.push(
      `has ${trigger.length} of the trigger words` +
        (trigger.length ? ` (${trigger.join(', ')})` : '') +
        `; needs ${min} of: ${triggers.join(', ')}`,
    );
  }
  return { action, trigger, problems };
}

// Every rule that needs only the file's text. `folder` is the name of the
// folder that holds it.
export function checkSkillText(text, folder) {
  const split = splitFrontmatter(text);
  if (!split.ok) return { ok: false, problems: [split.error], data: null };
  const { data, body } = split;
  const bodyCheck = checkBody(body);
  const problems = [
    ...checkKeys(data),
    ...checkName(data.name, folder),
    ...checkDescription(data.description, data.when_to_use),
    ...bodyCheck.problems,
  ];
  return {
    ok: problems.length === 0,
    problems,
    data,
    body,
    lines: bodyCheck.lines,
    links: linkedFiles(body),
  };
}

function filesUnder(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => relative(dir, join(d.parentPath ?? d.path, d.name)).split('\\').join('/'))
    .sort();
}

// Reads .claude/skills/<name>/ under `root`: SKILL.md, the files it
// links to, and `node --check` on every bundled script. Returns
// { ok, problems, data, lines, links, scripts }.
export function checkSkillDir(root, name, { kind = '.claude/skills' } = {}) {
  const dir = join(root, kind, name);
  const where = `${kind}/${name}/SKILL.md`;
  if (!existsSync(join(dir, 'SKILL.md'))) {
    return { ok: false, problems: [`there is no ${where}`], missing: true };
  }
  const text = readFileSync(join(dir, 'SKILL.md'), 'utf8');
  const result = checkSkillText(text, basename(dir));
  if (result.data === null) return { ...result, missing: false };
  const problems = [...result.problems];
  for (const link of result.links) {
    const full = normalize(join(dir, link));
    const rel = relative(dir, full);
    if (rel.startsWith('..') || isAbsolute(rel)) {
      problems.push(`links outside its folder: ${link}`);
    } else if (!existsSync(full) || !statSync(full).isFile()) {
      problems.push(`links to a missing file: ${link}`);
    }
  }
  const scripts = filesUnder(dir).filter((f) => SCRIPT.test(f));
  for (const script of scripts) {
    const run = spawnSync(process.execPath, ['--check', join(dir, script)], {
      encoding: 'utf8',
    });
    if (run.status !== 0) {
      const why = (run.stderr ?? '').split(/\r?\n/).find((l) => /Error/.test(l));
      problems.push(`${script} fails node --check${why ? `: ${why.trim()}` : ''}`);
    }
  }
  return { ...result, ok: problems.length === 0, problems, scripts, missing: false };
}
