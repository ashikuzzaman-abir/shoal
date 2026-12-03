// The rules behind checkpoint 23, the team kit (team-kit/, rubric.md).
// Every function takes text (or a folder) and returns a list of problems,
// so each rule is tested on its own in kit.test.mjs. The kit is Markdown
// and JSON, so the rules read it as text. They check that the kit is
// complete and says what it must say; they cannot judge whether a policy
// is wise. Plain JavaScript, no dependency.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MARKETPLACE, PLUGIN_DIR, checkMarketplace, checkPluginDir, parseJson } from '../13/plugin.mjs';
import { decide } from '../06/rules.mjs';
import { failedProbes, findLeaks, parseSettings, validateSettings, broadGrants } from '../06/settings.mjs';

const here = dirname(fileURLToPath(import.meta.url));

export const KIT_DIR = 'team-kit';

// The files the reader fills in, plus the rubric they are judged by.
export const KIT_FILES = [
  'README.md',
  'CONTRIBUTING-with-agents.md',
  'managed-settings.example.json',
  'agent-pr-template.md',
  'review-policy.md',
  'pilot-plan.md',
  'measurement-plan.md',
  'data-handling-questions.md',
  'workshop-90min.md',
  'rubric.md',
];

export const MIN_QUESTIONS = 6;
export const WORKSHOP_MINUTES = 90;

// Reads the kit. Returns { dir, files }, where files maps a name to its
// text, or to null when the file is missing.
export function readKit(dir) {
  const files = {};
  for (const name of KIT_FILES) {
    const path = join(dir, name);
    files[name] = existsSync(path) ? readFileSync(path, 'utf8').replace(/^﻿/, '') : null;
  }
  return { dir, files };
}

const words = (text) => (text.match(/[A-Za-z0-9][A-Za-z0-9'-]*/g) ?? []).length;
const stripComments = (text) => text.replace(/<!--[\s\S]*?-->/g, '');
const SLOT = /\[FILL\b/g;

// Counts [FILL slots. In Markdown, comments, fenced blocks and inline code
// are skipped, so a file may explain the mark itself in code. A slot written
// in the open, or inside a bracket that holds code, still counts.
export function slotCount(text, { markdown = false } = {}) {
  const body = markdown
    ? stripComments(text)
        .replace(/^(```|~~~)[\s\S]*?^\1/gm, '')
        .replace(/`[^`\n]*`/g, '')
    : text;
  return (body.match(SLOT) ?? []).length;
}

// Check 1: every file exists, none is empty, no slot is left, and the kit
// holds no canary or key prefix.
export function completeness(files) {
  const problems = [];
  const present = [];
  for (const name of KIT_FILES) {
    const text = files[name];
    if (text === null || text === undefined) {
      problems.push(`${name} is missing`);
      continue;
    }
    present.push({ path: name, text });
    if (words(stripComments(text)) < 20) problems.push(`${name} is empty or nearly empty`);
    const slots = slotCount(text, { markdown: name.endsWith('.md') });
    if (slots > 0) problems.push(`${name} has ${slots} unfilled [FILL slot${slots === 1 ? '' : 's'}`);
  }
  problems.push(...findLeaks(present));
  return problems;
}

// ---------------------------------------------------------------------------
// Check 2: the managed settings.

// Keys that only a managed file may set, confirmed in the Claude Code
// settings documentation on 2026-12-04 (planning/volatility-pending/ch23.yml).
// The Chapter 6 validator does not know them, so they are checked here and
// the rest of the file goes through that validator.
export const MANAGED_KEYS = [
  'allowManagedPermissionRulesOnly',
  'allowManagedHooksOnly',
  'allowManagedMcpServersOnly',
  'allowedMcpServers',
  'deniedMcpServers',
  'strictKnownMarketplaces',
  'blockedMarketplaces',
  'forceLoginMethod',
  'forceLoginOrgUUID',
  'availableModels',
  'enforceAvailableModels',
  'requiredMinimumVersion',
  'companyAnnouncements',
];

const BOOLEAN_KEYS = [
  'allowManagedPermissionRulesOnly',
  'allowManagedHooksOnly',
  'allowManagedMcpServersOnly',
  'enforceAvailableModels',
];
const STRING_LIST_KEYS = ['companyAnnouncements', 'availableModels', 'forceLoginOrgUUID'];
const OBJECT_LIST_KEYS = [
  'allowedMcpServers',
  'deniedMcpServers',
  'strictKnownMarketplaces',
  'blockedMarketplaces',
];

export function loadProbes() {
  const file = join(here, '..', '06', 'probes.json');
  return JSON.parse(readFileSync(file, 'utf8')).probes;
}

// The probes of checkpoint 06 whose only accepted decision is deny: the
// secret files, the database and git push.
export function denyProbes(probes = loadProbes()) {
  return probes.filter((p) => p.expect.length === 1 && p.expect[0] === 'deny');
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function managedKeyProblems(value) {
  const problems = [];
  for (const key of BOOLEAN_KEYS) {
    if (key in value && typeof value[key] !== 'boolean') problems.push(`${key} must be true or false`);
  }
  for (const key of STRING_LIST_KEYS) {
    if (key in value && !(Array.isArray(value[key]) && value[key].every((s) => typeof s === 'string'))) {
      problems.push(`${key} must be a list of strings`);
    }
  }
  for (const key of OBJECT_LIST_KEYS) {
    if (!(key in value)) continue;
    const list = value[key];
    if (!Array.isArray(list) || list.length === 0 || !list.every(isObject)) {
      problems.push(`${key} must be a non-empty list of objects`);
    }
  }
  for (const entry of Array.isArray(value.strictKnownMarketplaces) ? value.strictKnownMarketplaces : []) {
    if (!isObject(entry)) continue;
    if (typeof entry.source !== 'string' || entry.source === '') {
      problems.push('strictKnownMarketplaces: every entry needs a "source"');
    } else if (entry.source === 'github' && !/^[\w.-]+\/[\w.-]+$/.test(String(entry.repo ?? ''))) {
      problems.push('strictKnownMarketplaces: a github entry needs "repo" as owner/name');
    }
  }
  if ('requiredMinimumVersion' in value && !/^\d+\.\d+\.\d+$/.test(String(value.requiredMinimumVersion))) {
    problems.push('requiredMinimumVersion must look like 2.1.150');
  }
  return problems;
}

// `text` is the file. Returns problems; empty means check 2 passes.
export function checkManaged(text, probes = denyProbes()) {
  if (text === null || text === undefined) return ['managed-settings.example.json is missing'];
  const parsed = parseSettings(text);
  if (!parsed.ok) return [parsed.error];
  const value = parsed.value;
  const problems = [];
  const slots = slotCount(text);
  if (slots > 0) problems.push(`${slots} unfilled [FILL slot${slots === 1 ? '' : 's'}`);

  const rest = Object.fromEntries(Object.entries(value).filter(([k]) => !MANAGED_KEYS.includes(k)));
  problems.push(...validateSettings(rest));
  problems.push(...managedKeyProblems(value));

  const permissions = isObject(value.permissions) ? value.permissions : {};
  if (permissions.disableBypassPermissionsMode !== 'disable') {
    problems.push('permissions.disableBypassPermissionsMode must be "disable"');
  }
  const failed = failedProbes(permissions, probes, decide);
  if (failed.length > 0) {
    problems.push(`not denied: ${failed.map((f) => f.id).join(', ')}`);
  }
  problems.push(...broadGrants([{ path: 'managed-settings.example.json', value }]));
  return problems;
}

// ---------------------------------------------------------------------------
// Check 3: the pull request template.

export const BOXES = [
  { name: 'provenance', re: /provenance|which agent|written by/i },
  { name: 'tests run', re: /tests?\s+run|\bran\b.*\btests?\b|\btests?\b.*\bran\b/i },
  { name: 'explain-back', re: /explain[- ]?back|explain/i },
  { name: 'size within the limit', re: /size|within the limit|changed lines/i },
];

export function checkboxes(text) {
  return [...stripComments(text).matchAll(/^[ \t]*[-*][ \t]+\[[ xX]\][ \t]+(.+)$/gm)].map((m) => m[1].trim());
}

export function checkPrTemplate(text) {
  if (text === null || text === undefined) return ['agent-pr-template.md is missing'];
  const boxes = checkboxes(text);
  const used = new Set();
  const problems = [];
  for (const { name, re } of BOXES) {
    const at = boxes.findIndex((b, i) => !used.has(i) && re.test(b));
    if (at === -1) problems.push(`no checkbox for ${name}`);
    else used.add(at);
  }
  return problems;
}

// ---------------------------------------------------------------------------
// Check 4: the review policy.

export const MANDATORY = [
  { name: 'security-relevant code', re: /security/i },
  { name: 'migrations', re: /migration/i },
  { name: 'money', re: /money|payment|billing|charge/i },
  { name: 'anything the tests cannot observe', re: /tests? (can ?not|cannot|can't) observe|not observ|no test/i },
];

function section(text, headingRe) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => /^#{1,6}\s/.test(l) && headingRe.test(l));
  if (start === -1) return null;
  const out = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^#{1,6}\s/.test(lines[i])) break;
    out.push(lines[i]);
  }
  return out.join('\n');
}

// True if one paragraph says log data must not be used to appraise or rank
// a person: a negation shortly before "appraise" or "rank", and a word for
// log data somewhere in the same paragraph.
export function forbidsAppraisal(text) {
  const paragraphs = stripComments(text).split(/\n\s*\n/);
  return paragraphs.some((p) => {
    const flat = p.replace(/\s+/g, ' ');
    return (
      /\b(never|must not|may not|not be used|no one|nobody)\b[^.]{0,120}\b(apprais\w*|rank\w*)/i.test(flat) &&
      /\b(log|leverage|transcripts?|telemetry|usage data)\b/i.test(flat)
    );
  });
}

export function checkReviewPolicy(text) {
  if (text === null || text === undefined) return ['review-policy.md is missing'];
  const problems = [];
  const body = section(text, /line review.*mandatory|mandatory.*line review/i);
  if (body === null) problems.push('no heading that says when line review is mandatory');
  else {
    for (const { name, re } of MANDATORY) {
      if (!re.test(body)) problems.push(`the mandatory-review section does not cover ${name}`);
    }
  }
  if (!forbidsAppraisal(text)) {
    problems.push('no paragraph says log data is never used to appraise or rank a person');
  }
  if (!/\b\d{2,4}\s+(changed\s+)?lines\b/i.test(text)) {
    problems.push('no size limit in lines');
  }
  return problems;
}

// ---------------------------------------------------------------------------
// Check 5: the pilot plan.

export const PILOT_ROWS = [
  { key: 'metric', label: 'Metric', start: 'metric' },
  { key: 'baseline', label: 'Baseline', start: 'baseline' },
  { key: 'duration', label: 'Duration', start: 'duration' },
  { key: 'participants', label: 'Participants', start: 'participants' },
  { key: 'success', label: 'Success', start: 'success' },
  { key: 'stop', label: 'Stop condition', start: 'stop' },
];

export const METRICS = [
  { name: 'time to a merged change', re: /time to (a |the )?merged? change|time to merge/i },
  { name: 'review minutes', re: /review minutes/i },
  { name: 'escaped defects', re: /escaped defects?/i },
  { name: 'explain-back rate', re: /explain[- ]?back rate/i },
  { name: 'cost per merged change', re: /cost per merged change/i },
];

const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

// The first whole number in `entry` followed by `unit` ("3 weeks",
// "three developers"), or null.
export function numberBefore(entry, unit) {
  const re = new RegExp(`\\b(\\d+|${Object.keys(NUMBER_WORDS).join('|')})\\s+(?:${unit})`, 'i');
  const m = entry.match(re);
  if (!m) return null;
  const raw = m[1].toLowerCase();
  return /^\d+$/.test(raw) ? Number(raw) : NUMBER_WORDS[raw];
}

// Rows of every Markdown table in `text` as { name, entry } (the first two
// cells), skipping the header separator.
export function tableRows(text) {
  const rows = [];
  for (const line of stripComments(text).split(/\r?\n/)) {
    if (!line.trim().startsWith('|')) continue;
    const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
    if (cells.length < 2) continue;
    if (cells.every((c) => /^:?-{3,}:?$/.test(c))) continue;
    rows.push({ name: cells[0], entry: cells.slice(1).join(' | ') });
  }
  return rows;
}

export function checkPilotPlan(text) {
  if (text === null || text === undefined) return ['pilot-plan.md is missing'];
  const rows = tableRows(text);
  const problems = [];
  const entries = {};
  for (const { key, label, start } of PILOT_ROWS) {
    const row = rows.find((r) => r.name.toLowerCase().replace(/[*`]/g, '').startsWith(start));
    if (!row) {
      problems.push(`the table has no ${label} row`);
      continue;
    }
    if (row.entry === '' || /\[FILL\b/.test(row.entry)) {
      problems.push(`${label} is empty or still a slot`);
      continue;
    }
    entries[key] = row.entry;
  }
  if (entries.metric !== undefined) {
    const named = METRICS.filter((m) => m.re.test(entries.metric));
    if (named.length === 0) {
      problems.push(`Metric names none of: ${METRICS.map((m) => m.name).join(', ')}`);
    } else if (named.length > 1) {
      problems.push(`Metric names ${named.length} measures (${named.map((m) => m.name).join(', ')}); pick one`);
    }
  }
  if (entries.baseline !== undefined && words(entries.baseline) < 6) {
    problems.push('Baseline is too short to say where it comes from');
  }
  if (entries.duration !== undefined) {
    const n = numberBefore(entries.duration, 'weeks?');
    if (n === null) problems.push('Duration has no whole number of weeks');
    else if (n < 2 || n > 4) problems.push(`Duration is ${n} weeks; it must be 2 to 4`);
  }
  if (entries.participants !== undefined) {
    const n = numberBefore(entries.participants, '[a-z]+');
    if (n === null) problems.push('Participants does not start with a number');
    else if (n < 2 || n > 4) problems.push(`Participants is ${n}; it must be 2 to 4`);
  }
  if (entries.success !== undefined) {
    if (!/baseline/i.test(entries.success)) problems.push('Success does not compare anything with the baseline');
    if (!/defect|review|explain|quality|incident/i.test(entries.success)) {
      problems.push('Success has no quality criterion (defects, review or explain-back)');
    }
  }
  if (entries.stop !== undefined && words(entries.stop) < 8) {
    problems.push('Stop condition is too short to be a condition');
  }
  return problems;
}

// ---------------------------------------------------------------------------
// Check 6: the data-handling questions.

// Numbered list items whose text holds a question mark. An item runs until
// the next blank line or the next numbered item.
export function questions(text) {
  const out = [];
  let current = null;
  for (const line of stripComments(text).split(/\r?\n/)) {
    const item = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (item) {
      if (current !== null) out.push(current);
      current = item[1];
    } else if (line.trim() === '') {
      if (current !== null) out.push(current);
      current = null;
    } else if (current !== null) {
      current += ` ${line.trim()}`;
    }
  }
  if (current !== null) out.push(current);
  return out.map((q) => q.split(/\bAnswer:/)[0]).filter((q) => q.includes('?'));
}

export function checkDataQuestions(text, min = MIN_QUESTIONS) {
  if (text === null || text === undefined) return ['data-handling-questions.md is missing'];
  const found = questions(text);
  return found.length >= min ? [] : [`${found.length} questions, ${min} needed`];
}

// ---------------------------------------------------------------------------
// Check 7: the workshop.

// Segments are level-two headings that end in "(N min)". Returns
// { segments: [{ title, minutes }], bad: [heading text] }.
export function workshopSegments(text) {
  const segments = [];
  const bad = [];
  for (const line of stripComments(text).split(/\r?\n/)) {
    const h = line.match(/^##\s+(.*)$/);
    if (!h) continue;
    const timed = h[1].match(/^(.*?)\s*\((\d+)\s*min\)\s*$/i);
    if (timed) segments.push({ title: timed[1], minutes: Number(timed[2]) });
    else bad.push(h[1]);
  }
  return { segments, bad };
}

export function checkWorkshop(text, total = WORKSHOP_MINUTES) {
  if (text === null || text === undefined) return ['workshop-90min.md is missing'];
  const { segments, bad } = workshopSegments(text);
  const problems = [];
  for (const b of bad) problems.push(`the heading "${b}" has no length in the form (N min)`);
  if (segments.length < 5) problems.push(`${segments.length} timed segments, at least 5 needed`);
  const sum = segments.reduce((n, s) => n + s.minutes, 0);
  if (sum !== total) problems.push(`the segments add up to ${sum} minutes, not ${total}`);
  for (const s of segments) {
    if (s.minutes <= 0) problems.push(`"${s.title}" has no time`);
  }
  return problems;
}

// ---------------------------------------------------------------------------
// Check 8: the paved road.

export const POINTERS = [PLUGIN_DIR, MARKETPLACE];

export function checkPointers(files, root) {
  const problems = [];
  const all = KIT_FILES.map((n) => files[n] ?? '').join('\n');
  for (const p of POINTERS) {
    if (!all.includes(p)) problems.push(`no file of the kit names ${p}`);
  }
  const plugin = checkPluginDir(join(root, ...PLUGIN_DIR.split('/')));
  if (!plugin.ok) problems.push(`${PLUGIN_DIR} does not validate: ${plugin.problems[0]}`);
  const marketFile = join(root, ...MARKETPLACE.split('/'));
  if (!existsSync(marketFile)) problems.push(`${MARKETPLACE} is missing`);
  else {
    const parsed = parseJson(readFileSync(marketFile, 'utf8'));
    if (!parsed.ok) problems.push(`${MARKETPLACE}: ${parsed.error}`);
    else {
      const { problems: market } = checkMarketplace(parsed.value, root);
      if (market.length > 0) problems.push(`${MARKETPLACE} does not validate: ${market[0]}`);
    }
  }
  return problems;
}
