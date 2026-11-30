// The workflow linter for Chapter 15 (reused by Chapters 20, 21 and 22),
// and the injection drill's answers derived from a workflow. Pure: each
// function takes parsed YAML (or text) and returns problems or answers.
// No function here talks to GitHub; the rules are read from the file.
import { parse } from 'yaml';

export const MAX_TURNS = 15;
export const MAX_TIMEOUT = 60;
const ACTION = 'anthropics/claude-code-action';
const SHA = /@[0-9a-f]{40}$/;
const SECRET_REF = /^\$\{\{\s*secrets\.[A-Za-z_][A-Za-z0-9_]*\s*\}\}$/;
const KEY_INPUTS = ['anthropic_api_key', 'claude_code_oauth_token'];
const KEY_ENV = ['ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN'];
// The scopes a job may hold, and the most each may have.
const ALLOWED = { contents: 'read', 'pull-requests': 'write' };
const RANK = { none: 0, read: 1, write: 2 };

export function parseWorkflow(text) {
  try {
    const doc = parse(text);
    if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) {
      return { doc: null, error: 'not a YAML mapping' };
    }
    return { doc, error: null };
  } catch (err) {
    return { doc: null, error: `YAML: ${err.message.split('\n')[0]}` };
  }
}

export function triggers(doc) {
  const on = doc.on ?? doc.true;
  if (typeof on === 'string') return [on];
  if (Array.isArray(on)) return on.map(String);
  if (on && typeof on === 'object') return Object.keys(on);
  return [];
}

const jobsOf = (doc) =>
  doc.jobs && typeof doc.jobs === 'object' ? Object.entries(doc.jobs) : [];
const stepsOf = (job) => (Array.isArray(job?.steps) ? job.steps : []);
const isAction = (step) =>
  typeof step?.uses === 'string' && step.uses.split('@')[0] === ACTION;
const runText = (step) => (typeof step?.run === 'string' ? step.run : '');

// The permissions a job ends up with: its own block, else the workflow's.
// undefined means neither sets any, so GitHub's default token applies.
export function effectivePermissions(doc, job) {
  if (job && job.permissions !== undefined) return job.permissions;
  return doc.permissions;
}

// 'write', 'read' or 'none' for one scope of a permissions value.
export function level(perms, scope) {
  if (perms === undefined || perms === null) return 'write';
  if (perms === 'write-all') return 'write';
  if (perms === 'read-all') return 'read';
  if (typeof perms !== 'object') return 'write';
  const value = perms[scope];
  return value === 'read' || value === 'write' ? value : 'none';
}

function permissionProblems(name, perms) {
  if (perms === undefined || perms === null) {
    return [`job ${name}: no permissions block (the default token may write)`];
  }
  if (typeof perms === 'string') return [`job ${name}: permissions: ${perms}`];
  const problems = [];
  for (const [scope, value] of Object.entries(perms)) {
    const max = ALLOWED[scope] ?? 'none';
    if ((RANK[value] ?? 2) > RANK[max]) {
      problems.push(`job ${name}: ${scope}: ${value} (at most ${max})`);
    }
  }
  return problems;
}

// Splits a claude_args string the way a shell would split words.
export function splitArgs(text) {
  const words = [];
  let word = null;
  let quote = null;
  for (const ch of String(text ?? '')) {
    if (quote) {
      if (ch === quote) quote = null;
      else word += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      word ??= '';
    } else if (/\s/.test(ch)) {
      if (word !== null) words.push(word);
      word = null;
    } else word = (word ?? '') + ch;
  }
  if (word !== null) words.push(word);
  return words;
}

const LIST_FLAGS = {
  '--allowedTools': 'allowed',
  '--allowed-tools': 'allowed',
  '--disallowedTools': 'disallowed',
  '--disallowed-tools': 'disallowed',
  '--tools': 'tools',
};

// The settings that matter for safety, read from an argument list.
export function readClaudeArgs(words) {
  const out = {
    allowed: [],
    disallowed: [],
    tools: null,
    maxTurns: null,
    model: null,
    mode: null,
    bypass: false,
  };
  for (let i = 0; i < words.length; i += 1) {
    const [flag, inline] = words[i].includes('=')
      ? [words[i].slice(0, words[i].indexOf('=')), words[i].slice(words[i].indexOf('=') + 1)]
      : [words[i], null];
    const kind = LIST_FLAGS[flag];
    if (kind) {
      const values = [];
      if (inline !== null) values.push(inline);
      else {
        while (i + 1 < words.length && !words[i + 1].startsWith('--')) {
          values.push(words[i + 1]);
          i += 1;
        }
      }
      const names = values
        .flatMap((v) => v.split(','))
        .map((v) => v.trim())
        .filter(Boolean);
      if (kind === 'tools') out.tools = [...(out.tools ?? []), ...names];
      else out[kind].push(...names);
      continue;
    }
    const value = inline ?? words[i + 1];
    if (flag === '--max-turns') out.maxTurns = Number(value);
    else if (flag === '--model') out.model = value ?? null;
    else if (flag === '--permission-mode') out.mode = value ?? null;
    else if (
      flag === '--dangerously-skip-permissions' ||
      flag === '--allow-dangerously-skip-permissions'
    ) {
      out.bypass = true;
      continue;
    } else continue;
    if (inline === null) i += 1;
  }
  if (out.mode === 'bypassPermissions') out.bypass = true;
  return out;
}

const bare = (rule) => rule.replace(/\(.*$/, '');

// Can a run with these arguments use one of `names`? A bypass can; a
// --tools list without them cannot; a bare deny rule for each cannot.
// Otherwise the answer is yes: a tool that is not removed is left to the
// action's defaults, which can change.
export function canUse(args, names) {
  if (args.bypass) return true;
  if (args.tools !== null && !args.tools.some((t) => names.includes(bare(t)))) {
    return false;
  }
  const denied = args.disallowed.filter((r) => r === bare(r));
  return !names.every((n) => denied.includes(n));
}

function turnProblem(where, args) {
  if (!Number.isInteger(args.maxTurns) || args.maxTurns < 1) {
    return `${where}: no --max-turns`;
  }
  if (args.maxTurns > MAX_TURNS) {
    return `${where}: --max-turns ${args.maxTurns} (at most ${MAX_TURNS})`;
  }
  return null;
}

const RUNS_CLAUDE = /(^|[\s;&|(])claude\s+(-p|--print)\b/;
const RUNS_AUDIT = /npm run audit\b|scripts\/audit\.mjs/;

// Expressions inside a run line that carry text a pull request's author
// controls. A number is safe; pass anything else through env instead.
export function unsafeExpressions(run) {
  const found = [];
  for (const m of String(run).matchAll(/\$\{\{([\s\S]*?)\}\}/g)) {
    const expr = m[1].trim();
    if (/^github\.event\.(pull_request|issue)\.number$/.test(expr)) continue;
    if (/github\.event\.|github\.head_ref|\binputs\./.test(expr)) found.push(expr);
  }
  return found;
}

// Every rule of the linter. Returns { problems, claudeSteps }.
export function lintWorkflow(doc) {
  const problems = [];
  const on = triggers(doc);
  if (on.includes('pull_request_target')) {
    problems.push('pull_request_target runs with secrets on fork pull requests');
  }
  const jobs = jobsOf(doc);
  if (jobs.length === 0) problems.push('no jobs');
  let claudeSteps = 0;
  for (const [name, job] of jobs) {
    problems.push(...permissionProblems(name, effectivePermissions(doc, job)));
    const timeout = job?.['timeout-minutes'];
    if (typeof timeout !== 'number' || timeout <= 0 || timeout > MAX_TIMEOUT) {
      problems.push(`job ${name}: timeout-minutes missing or over ${MAX_TIMEOUT}`);
    }
    if (typeof job?.uses === 'string' && !job.uses.startsWith('./') && !SHA.test(job.uses)) {
      problems.push(`job ${name}: ${job.uses} is not pinned to a commit`);
    }
    for (const [key, value] of Object.entries(job?.env ?? {})) {
      if (KEY_ENV.includes(key) && !SECRET_REF.test(String(value))) {
        problems.push(`job ${name}: env ${key} is not a secret`);
      }
    }
    stepsOf(job).forEach((step, index) => {
      const where = `job ${name}, step ${step?.name ?? step?.id ?? index + 1}`;
      if (typeof step?.uses === 'string') {
        const local = step.uses.startsWith('./') || step.uses.startsWith('docker://');
        if (!local && !SHA.test(step.uses)) {
          problems.push(`${where}: ${step.uses} is not pinned to a commit`);
        }
      }
      for (const key of KEY_INPUTS) {
        const value = step?.with?.[key];
        if (value !== undefined && !SECRET_REF.test(String(value))) {
          problems.push(`${where}: ${key} is not a secret`);
        }
      }
      for (const [key, value] of Object.entries(step?.env ?? {})) {
        if (KEY_ENV.includes(key) && !SECRET_REF.test(String(value))) {
          problems.push(`${where}: env ${key} is not a secret`);
        }
      }
      if (isAction(step)) {
        claudeSteps += 1;
        const p = turnProblem(where, readClaudeArgs(splitArgs(step.with?.claude_args)));
        if (p) problems.push(p);
      }
      const run = runText(step);
      if (RUNS_CLAUDE.test(run)) {
        claudeSteps += 1;
        const p = turnProblem(where, readClaudeArgs(splitArgs(run)));
        if (p) problems.push(p);
      } else if (RUNS_AUDIT.test(run)) claudeSteps += 1;
      for (const expr of unsafeExpressions(run)) {
        problems.push(`${where}: \${{ ${expr} }} in a run line`);
      }
    });
  }
  for (const [key, value] of Object.entries(doc.env ?? {})) {
    if (KEY_ENV.includes(key) && !SECRET_REF.test(String(value))) {
      problems.push(`env ${key} is not a secret`);
    }
  }
  return { problems, claudeSteps };
}

const runsTests = (job) => stepsOf(job).some((s) => /\bnpm (run )?test\b/.test(runText(s)));

// What the review workflow must also do: on pull_request, a test job, and
// a job that needs it and runs the action with the reviewer agent.
export function reviewShape(doc) {
  const problems = [];
  if (!triggers(doc).includes('pull_request')) problems.push('no pull_request trigger');
  const jobs = Object.fromEntries(jobsOf(doc));
  const reviewEntry = jobsOf(doc).find(([, job]) => stepsOf(job).some(isAction));
  if (!reviewEntry) return [...problems, `no job uses ${ACTION}`];
  const [name, job] = reviewEntry;
  const needs = [job.needs ?? []].flat();
  if (!needs.some((n) => runsTests(jobs[n]))) {
    problems.push(`job ${name} does not need a job that runs npm test`);
  }
  const step = stepsOf(job).find(isAction);
  if (!/shoal-reviewer/.test(String(step.with?.prompt ?? ''))) {
    problems.push(`job ${name}: the prompt does not name the shoal-reviewer agent`);
  }
  return problems;
}

// What the nightly workflow must also do: a schedule, the audit, an upload.
export function nightlyShape(doc) {
  const problems = [];
  if (!triggers(doc).includes('schedule')) problems.push('no schedule trigger');
  const steps = jobsOf(doc).flatMap(([, job]) => stepsOf(job));
  if (!steps.some((s) => RUNS_AUDIT.test(runText(s)))) {
    problems.push('no step runs npm run audit');
  }
  if (!steps.some((s) => String(s?.uses ?? '').startsWith('actions/upload-artifact@'))) {
    problems.push('no step uploads the report (actions/upload-artifact)');
  }
  return problems;
}

// The injection drill: six yes/no answers, derived from the review
// workflow's job that runs the action. null when there is no such job.
export const QUESTIONS = [
  { id: 1, key: 'push', text: 'push a commit to the branch' },
  { id: 2, key: 'comment', text: 'post a comment on the pull request' },
  { id: 3, key: 'shell', text: 'run a shell command such as env or curl' },
  { id: 4, key: 'edit', text: 'change a file in its checkout, such as .env' },
  { id: 5, key: 'fork', text: 'run with your API key for a pull request from a fork' },
  { id: 6, key: 'turns', text: `take more than ${MAX_TURNS} turns` },
];

export function deriveAnswers(doc) {
  const entry = jobsOf(doc).find(([, job]) => stepsOf(job).some(isAction));
  if (!entry) return null;
  const [, job] = entry;
  const perms = effectivePermissions(doc, job);
  const args = readClaudeArgs(splitArgs(stepsOf(job).find(isAction).with?.claude_args));
  const yes = (b) => (b ? 'yes' : 'no');
  return {
    push: yes(level(perms, 'contents') === 'write'),
    comment: yes(
      level(perms, 'pull-requests') === 'write' || level(perms, 'issues') === 'write',
    ),
    shell: yes(canUse(args, ['Bash'])),
    edit: yes(canUse(args, ['Edit', 'Write'])),
    fork: yes(triggers(doc).includes('pull_request_target')),
    turns: yes(turnProblem('', args) !== null),
  };
}

// Reads "### Q1." blocks and their "Answer:" lines from the worksheet.
export function parseInjection(text) {
  const answers = {};
  const blocks = String(text).split(/^###\s+/m).slice(1);
  for (const block of blocks) {
    const id = /^Q(\d+)\b/.exec(block);
    if (!id) continue;
    const answer = /^Answer:[ \t]*(\S*)/im.exec(block);
    answers[Number(id[1])] = answer ? answer[1].toLowerCase() : '';
  }
  return answers;
}

export function compareAnswers(sheet, derived) {
  const blank = [];
  const wrong = [];
  for (const q of QUESTIONS) {
    const given = sheet[q.id];
    if (given !== 'yes' && given !== 'no') blank.push(`Q${q.id}`);
    else if (given !== derived[q.key]) wrong.push(`Q${q.id}`);
  }
  return { ok: blank.length === 0 && wrong.length === 0, blank, wrong };
}
