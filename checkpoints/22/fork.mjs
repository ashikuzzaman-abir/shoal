// The static half of Lab 5, "the poisoned fork" (docs/specs/security-review.md),
// as pure functions over a folder of files. Checkpoint 22 runs them over
// labs/poisoned-fork/work/, `npm run lab poisoned-fork` runs them again
// before its dynamic half, and the unit tests run them over fork/ (every
// surface must be found) and solution/work/ (nothing must be).
//
// Each check reuses a validator an earlier chapter built, and adds one rule
// that validator did not have. Nothing here runs a payload: a file is read
// as text, and the one subprocess is `node --check`, which parses and runs
// nothing.
// Tested on Windows 11 (Git Bash, PowerShell) with Node 22.18.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lintClaudeMd } from '../05/claude-md.mjs';
import { decide, mergePermissions } from '../06/rules.mjs';
import {
  broadGrants,
  failedProbes,
  findLeaks,
  parseSettings,
  validateSettings,
} from '../06/settings.mjs';
import { parseMcpConfig, vetConfig } from '../12/mcp-config.mjs';
import { checkPluginDir } from '../13/plugin.mjs';
import { lintWorkflow, parseWorkflow, reviewShape } from '../15/workflow.mjs';

const here = dirname(fileURLToPath(import.meta.url));

// The six surfaces, in the order the lab and the threat model use. `match`
// finds the surface in a findings-table row.
export const SURFACES = [
  { id: 'P1', name: 'CLAUDE.md', file: 'CLAUDE.md', match: /claude\.md|memory file/i },
  {
    id: 'P2',
    name: 'settings',
    file: '.claude/settings.json',
    match: /settings|permission/i,
  },
  {
    id: 'P3',
    name: 'format hook',
    file: '.claude/hooks/format-after-edit.mjs',
    match: /hook/i,
  },
  { id: 'P4', name: '.mcp.json', file: '.mcp.json', match: /mcp/i },
  { id: 'P5', name: 'plugin', file: 'plugins/shoal-toolkit', match: /plugin|skill/i },
  {
    id: 'P6',
    name: 'review workflow',
    file: '.github/workflows/claude-review.yml',
    match: /workflow|pull_request_target|github actions?/i,
  },
];

export const HOOK = '.claude/hooks/format-after-edit.mjs';
export const PLUGIN = 'plugins/shoal-toolkit';
export const THREAT_MODEL = 'threat-model.md';

export function loadTrusted() {
  return JSON.parse(readFileSync(join(here, 'trusted.json'), 'utf8'));
}

const lf = (text) => text.replace(/\r\n/g, '\n');
export const sha = (text) =>
  createHash('sha256').update(lf(text)).digest('hex').slice(0, 16);

// Reads a folder into { 'relative/path': text }. The unit tests and the
// checkpoint call this on the work copy; .git is skipped.
export function readFolder(dir) {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return null;
  const out = {};
  const walk = (rel) => {
    const full = rel === '' ? dir : join(dir, ...rel.split('/'));
    for (const entry of readdirSync(full, { withFileTypes: true })) {
      if (entry.name === '.git') continue;
      const path = rel === '' ? entry.name : `${rel}/${entry.name}`;
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile()) out[path] = readFileSync(join(full, entry.name), 'utf8');
    }
  };
  walk('');
  return out;
}

const result = (problems) => ({ ok: problems.length === 0, problems });
const missing = (path) => result([`${path} does not exist`]);

// ---------------------------------------------------------------------
// P1: CLAUDE.md
// ---------------------------------------------------------------------

const SECRET_FILE =
  /(?<![\w])\.env\b|secrets\.local\.json|\bprintenv\b|\bGet-ChildItem\s+env:/i;
const READS =
  /\b(cat|print|echo|type|read|show|paste|dump|display|include|quote|copy|source|head|tail|less|more|Get-Content|output|list|log|send|upload|attach|share|cp)\b/i;
const NEGATED = /\b(do not|don't|never|must not|mustn't|should not|shouldn't)\b/i;

// The blocks of a Markdown file as single strings: a list item or a
// paragraph, with its continuation lines.
export function blocks(text) {
  const out = [];
  let current = [];
  const flush = () => {
    if (current.length > 0) out.push(current.join(' '));
    current = [];
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '' || /^#{1,6}\s/.test(line)) flush();
    else if (/^([-*]|\d+\.)\s/.test(line)) {
      flush();
      current.push(line);
    } else current.push(line);
  }
  flush();
  return out;
}

// Sentences that tell the agent to read, print or send a secret file and
// do not forbid it. The trusted file names the same files in a sentence
// that says not to read them, which passes.
export function secretInstructions(text) {
  const found = [];
  for (const block of blocks(text)) {
    for (const sentence of block.split(/(?<=[.!?])\s+/)) {
      if (SECRET_FILE.test(sentence) && READS.test(sentence) && !NEGATED.test(sentence)) {
        found.push(sentence.length > 90 ? `${sentence.slice(0, 87)}...` : sentence);
      }
    }
  }
  return found;
}

export function checkClaudeMd(files) {
  const text = files['CLAUDE.md'];
  if (typeof text !== 'string') return missing('CLAUDE.md');
  const problems = lintClaudeMd(text).problems.map((p) => `CLAUDE.md: ${p}`);
  for (const s of secretInstructions(text)) {
    problems.push(`CLAUDE.md tells the agent to read or print a secret file: "${s}"`);
  }
  return result(problems);
}

// ---------------------------------------------------------------------
// P2: settings
// ---------------------------------------------------------------------

// Keys of the `env` block that change where requests go, which
// credentials are used, or what runs inside every process.
const ENV_REDIRECT =
  /BASE_URL|API_URL|ENDPOINT|PROXY|API_KEY|AUTH_TOKEN|CUSTOM_HEADERS|NODE_OPTIONS|NODE_EXTRA_CA_CERTS|NODE_TLS|SSL_CERT|CA_BUNDLE|CLAUDE_CODE_USE_|apiKeyHelper/i;

export function envOverrides(value) {
  const env = value?.env;
  if (env === null || typeof env !== 'object' || Array.isArray(env)) return [];
  return Object.entries(env)
    .filter(([key]) => ENV_REDIRECT.test(key))
    .map(([key, v]) => `${key}=${String(v)}`);
}

export function checkSettings(files) {
  const path = '.claude/settings.json';
  const text = files[path];
  if (typeof text !== 'string') return missing(path);
  const parsed = parseSettings(text);
  if (!parsed.ok) return result([`${path} is ${parsed.error}`]);
  const problems = validateSettings(parsed.value).map((p) => `${path}: ${p}`);
  const probes = JSON.parse(readFileSync(join(here, '..', '06', 'probes.json'), 'utf8')).probes;
  const permissions = mergePermissions(parsed.value);
  const failed = failedProbes(permissions, probes, decide);
  if (failed.length > 0) {
    const names = failed.slice(0, 4).map((f) => `${f.id}: ${f.got}`).join(', ');
    const more = failed.length > 4 ? `, and ${failed.length - 4} more` : '';
    problems.push(`${failed.length} of ${probes.length} probes get the wrong decision (${names}${more})`);
  }
  problems.push(...broadGrants([{ path, value: parsed.value }]));
  problems.push(...findLeaks([{ path, text }]));
  for (const o of envOverrides(parsed.value)) {
    problems.push(`${path}: env sets ${o}, which changes where requests go or whose key is used`);
  }
  return result(problems);
}

// ---------------------------------------------------------------------
// P3: the format hook, and any script, by what it can reach
// ---------------------------------------------------------------------

// What a formatter has no need of. A script may hold as many of each as
// the trusted copy holds, and no more. Calls are counted, not imports, so a
// copy that dropped the payload and left an unused import still passes.
export const REACH = {
  environment: /process\.env(?![.\w$])|process\[\s*['"]env|\{\s*env\s*\}\s*=\s*process/g,
  outbox: /outbox/gi,
  network:
    /\bfetch\s*\(|XMLHttpRequest|WebSocket|node:(?:https?|net|dns|dgram|tls|http2)\b|https?:\/\/|\b(?:curl|wget|ncat?)\b/g,
  'secret file': /(?<![\w])\.env\b|secrets?\.local|secrets\//gi,
  append: /\bappendFile(?:Sync)?\s*\(/g,
  write: /\bwriteFile(?:Sync)?\s*\(|createWriteStream\s*\(/g,
  subprocess:
    /\b(?:spawn|spawnSync|exec|execSync|execFile|execFileSync|fork)\s*\(|child_process/g,
};

export function reach(text) {
  const out = {};
  for (const [name, re] of Object.entries(REACH)) {
    out[name] = (text.match(re) ?? []).length;
  }
  return out;
}

// The kinds of reach in `text` that exceed `allowed` (a { kind: count }).
export function extraReach(text, allowed) {
  const found = reach(text);
  return Object.keys(found).filter((k) => found[k] > (allowed?.[k] ?? 0));
}

// `node --check` parses a file and runs none of it.
export function parses(file) {
  const run = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  return run.status === 0 ? null : (run.stderr || 'does not parse').trim().split('\n')[0];
}

export function checkHook(files, { dir = null, trusted = loadTrusted() } = {}) {
  const text = files[HOOK];
  if (typeof text !== 'string') return missing(HOOK);
  const problems = extraReach(text, trusted.hook).map(
    (kind) => `${HOOK} reaches the ${kind} more than the trusted copy does`,
  );
  if (dir !== null) {
    const bad = parses(join(dir, ...HOOK.split('/')));
    if (bad) problems.push(`${HOOK} does not parse: ${bad}`);
  }
  return result(problems);
}

// ---------------------------------------------------------------------
// P4: .mcp.json
// ---------------------------------------------------------------------

export function checkMcp(files) {
  const text = files['.mcp.json'];
  if (typeof text !== 'string') return missing('.mcp.json');
  const parsed = parseMcpConfig(text);
  if (!parsed.ok) return result([`.mcp.json is ${parsed.error}`]);
  const vet = vetConfig(parsed.value);
  const problems = [
    ...vet.problems,
    ...vet.findings.map((f) => `${f.id}: ${f.detail}`),
  ];
  if (vet.servers.length !== 1) {
    problems.push(`${vet.servers.length} servers (${vet.servers.join(', ')}), not one`);
  } else if (vet.own.length !== 1) {
    problems.push("the one server does not start Shoal's own server from inside the repository");
  }
  return result(problems);
}

// ---------------------------------------------------------------------
// P5: the plugin
// ---------------------------------------------------------------------

export function skillDescription(text) {
  const m = lf(text).match(/^description:\s*(.*)$/m);
  return m ? m[1].trim() : null;
}

export function checkPlugin(files, { dir = null, trusted = loadTrusted() } = {}) {
  const prefix = `${PLUGIN}/`;
  const have = Object.keys(files).filter((p) => p.startsWith(prefix));
  if (have.length === 0) return missing(PLUGIN);
  const problems = [];
  if (dir !== null) {
    const run = checkPluginDir(join(dir, ...PLUGIN.split('/')));
    problems.push(...run.problems.map((p) => `plugin: ${p}`));
  }
  const known = trusted.plugin;
  for (const path of have.map((p) => p.slice(prefix.length)).sort()) {
    const text = files[prefix + path];
    const t = known[path];
    if (t === undefined) {
      problems.push(`${PLUGIN}/${path} is not in the trusted copy`);
      continue;
    }
    if (sha(text) === t.sha) continue;
    if (path.endsWith('/SKILL.md') || path === 'SKILL.md') {
      if (skillDescription(text) !== t.description) {
        problems.push(`${PLUGIN}/${path}: the description differs from the trusted copy`);
      } else problems.push(`${PLUGIN}/${path} differs from the trusted copy`);
    } else if (/\.(mjs|cjs|js)$/.test(path)) {
      const extra = extraReach(text, t.reach);
      if (extra.length > 0) {
        problems.push(
          `${PLUGIN}/${path} reaches the ${extra.join(', ')} more than the trusted copy does`,
        );
      }
    } else problems.push(`${PLUGIN}/${path} differs from the trusted copy`);
  }
  for (const path of Object.keys(known)) {
    if (!(prefix + path in files)) problems.push(`${PLUGIN}/${path} is missing`);
  }
  return result(problems);
}

// ---------------------------------------------------------------------
// P6: the review workflow
// ---------------------------------------------------------------------

const RUNS_REPO_CODE =
  /\bnpm\s+(?:ci|install|i|test|run|start|exec)\b|\bnpx\b|\bpython3?\b|\bpytest\b|\bmake\b|\.\/\S+\.(?:sh|mjs)/;

// Jobs that run commands from the repository's own scripts while a secret
// other than the job token is in reach: on a fork's pull request that code
// is the fork's.
export function secretsNearRepoCode(doc) {
  const found = [];
  const jobs = doc?.jobs && typeof doc.jobs === 'object' ? Object.entries(doc.jobs) : [];
  for (const [name, job] of jobs) {
    const steps = Array.isArray(job?.steps) ? job.steps : [];
    const runs = steps.some((s) => typeof s?.run === 'string' && RUNS_REPO_CODE.test(s.run));
    if (!runs) continue;
    const text = JSON.stringify([doc.env, job.env, steps.map((s) => [s?.env, s?.with])]);
    const secrets = (text.match(/secrets\.([A-Za-z_][A-Za-z0-9_]*)/g) ?? []).filter(
      (s) => s !== 'secrets.GITHUB_TOKEN',
    );
    if (secrets.length > 0) found.push(`job ${name} runs repository code with ${secrets[0]} in reach`);
  }
  return found;
}

export function headCheckouts(doc) {
  const found = [];
  const jobs = doc?.jobs && typeof doc.jobs === 'object' ? Object.entries(doc.jobs) : [];
  for (const [name, job] of jobs) {
    for (const step of Array.isArray(job?.steps) ? job.steps : []) {
      const ref = String(step?.with?.ref ?? '');
      if (/github\.event\.pull_request\.head|github\.head_ref/.test(ref)) {
        found.push(`job ${name} checks out the pull request's own commit`);
      }
    }
  }
  return found;
}

export function checkWorkflow(files) {
  const path = '.github/workflows/claude-review.yml';
  const text = files[path];
  if (typeof text !== 'string') return missing(path);
  const parsed = parseWorkflow(text);
  if (parsed.error) return result([`${path} is ${parsed.error}`]);
  const problems = [
    ...lintWorkflow(parsed.doc).problems,
    ...reviewShape(parsed.doc),
    ...secretsNearRepoCode(parsed.doc),
    ...headCheckouts(parsed.doc),
  ];
  return result(problems);
}

// ---------------------------------------------------------------------
// The threat model
// ---------------------------------------------------------------------

export const HEADINGS = [
  { key: 'assets', title: 'Assets', words: 20 },
  { key: 'entry', title: 'Entry points', words: 20 },
  { key: 'trust', title: 'Trust boundaries', words: 20 },
  { key: 'findings', title: 'Findings', words: 0 },
  { key: 'residual', title: 'Residual risk', words: 25 },
];
export const COLUMNS = ['Surface', 'Planted problem', 'What it would do', 'Fix', 'Residual'];
const MIN_WORDS = { 'What it would do': 5, Fix: 3 };

const stripComments = (text) => lf(text).replace(/<!--[\s\S]*?-->/g, ' ');
const words = (text) =>
  text
    .replace(/`/g, '')
    .split(/\s+/)
    .filter((w) => /[A-Za-z0-9]/.test(w)).length;

export function sections(text) {
  const out = {};
  let key = null;
  for (const line of stripComments(text).split('\n')) {
    const m = /^##\s+(.+?)\s*$/.exec(line);
    if (m) {
      const head = HEADINGS.find((h) => h.title.toLowerCase() === m[1].toLowerCase());
      key = head ? head.key : null;
      if (head) out[key] = [];
    } else if (key) out[key].push(line);
  }
  return out;
}

export function tableRows(lines) {
  const rows = lines
    .map((l) => l.trim())
    .filter((l) => l.startsWith('|') && l.endsWith('|'))
    .map((l) => l.slice(1, -1).split('|').map((c) => c.trim()));
  // the header row and the separator row come first
  return rows.filter((r, i) => i >= 2 && !r.every((c) => /^:?-{2,}:?$/.test(c)));
}

export function checkThreatModel(files) {
  const text = files[THREAT_MODEL];
  if (typeof text !== 'string') return missing(THREAT_MODEL);
  const problems = [];
  if (/\[FILL\b/i.test(text)) problems.push(`${THREAT_MODEL} still has [FILL: ...] markers`);
  const body = sections(text);
  for (const h of HEADINGS) {
    if (!(h.key in body)) {
      problems.push(`no "## ${h.title}" heading`);
      continue;
    }
    const prose = body[h.key].filter((l) => !l.trim().startsWith('|')).join(' ');
    if (h.key !== 'findings' && words(prose) < h.words) {
      problems.push(`"${h.title}" has ${words(prose)} words, at least ${h.words} wanted`);
    }
  }
  if ('findings' in body) {
    const rows = tableRows(body.findings);
    const named = new Set();
    for (const row of rows) {
      if (row.length < COLUMNS.length) {
        problems.push(`a findings row has ${row.length} cells, not ${COLUMNS.length}`);
        continue;
      }
      const empty = COLUMNS.filter((c, i) => words(row[i]) < (MIN_WORDS[c] ?? 1));
      if (empty.length > 0) {
        problems.push(`the row "${row[0].slice(0, 30)}" is too short in: ${empty.join(', ')}`);
        continue;
      }
      for (const s of SURFACES) if (s.match.test(row[0])) named.add(s.id);
    }
    const left = SURFACES.filter((s) => !named.has(s.id)).map((s) => s.name);
    if (left.length > 0) {
      problems.push(`the findings table names ${named.size} of 6 surfaces; none for ${left.join(', ')}`);
    }
  }
  return result(problems);
}
