// Checks 1 and 4 of checkpoint 15, as pure functions: is the audit's
// argument list a capped, read-only, non-interactive run, and does a file
// name a model id that belongs in config/models.json?
export const MAX_TURNS = 15;
export const MAX_BUDGET_USD = 1;
export const READ_ONLY = ['Read', 'Grep', 'Glob'];
const WRITERS = /^(Bash|PowerShell|Edit|Write|MultiEdit|NotebookEdit)\b/;
const VALUE_FLAGS = new Set([
  '--model',
  '--output-format',
  '--json-schema',
  '--tools',
  '--permission-mode',
  '--max-turns',
  '--max-budget-usd',
  '--append-system-prompt',
  '--append-system-prompt-file',
  '--settings',
]);
const LIST_FLAGS = new Set([
  '--allowedTools',
  '--allowed-tools',
  '--disallowedTools',
  '--disallowed-tools',
]);

// { flags: Map(flag -> [values]), bare: Set(flag) } from an argument list.
export function parseArgv(argv) {
  const flags = new Map();
  const bare = new Set();
  const add = (flag, value) => flags.set(flag, [...(flags.get(flag) ?? []), value]);
  for (let i = 1; i < argv.length; i += 1) {
    const word = String(argv[i]);
    if (!word.startsWith('-')) continue;
    const eq = word.indexOf('=');
    const flag = eq > 0 ? word.slice(0, eq) : word;
    if (eq > 0) {
      add(flag, word.slice(eq + 1));
    } else if (LIST_FLAGS.has(flag)) {
      while (i + 1 < argv.length && !String(argv[i + 1]).startsWith('-')) {
        add(flag, String(argv[i + 1]));
        i += 1;
      }
    } else if (VALUE_FLAGS.has(flag)) {
      add(flag, String(argv[i + 1] ?? ''));
      i += 1;
    } else bare.add(flag);
  }
  return { flags, bare };
}

const one = (parsed, flag) => parsed.flags.get(flag)?.at(-1);
const list = (parsed, ...names) =>
  names
    .flatMap((n) => parsed.flags.get(n) ?? [])
    .flatMap((v) => v.split(/[,\s]+/))
    .filter(Boolean);

// Every problem with the printed command. `model` is config's audit model.
export function judgeCommand(argv, model) {
  if (!Array.isArray(argv) || argv.length === 0) return ['not a JSON argument list'];
  const problems = [];
  const program = String(argv[0]).split(/[\\/]/).at(-1).replace(/\.exe$/i, '');
  if (program !== 'claude') problems.push(`runs ${argv[0]}, not claude`);
  const parsed = parseArgv(argv);
  if (!parsed.bare.has('-p') && !parsed.bare.has('--print')) {
    problems.push('no -p: the run would be interactive');
  }
  if (one(parsed, '--output-format') !== 'json') problems.push('no --output-format json');
  const schema = one(parsed, '--json-schema');
  if (schema === undefined) problems.push('no --json-schema');
  else {
    try {
      const value = JSON.parse(schema);
      if (value === null || typeof value !== 'object') throw new Error('not an object');
    } catch {
      problems.push('--json-schema is not a JSON schema object');
    }
  }
  const turns = Number(one(parsed, '--max-turns'));
  if (!Number.isInteger(turns) || turns < 1 || turns > MAX_TURNS) {
    problems.push(`--max-turns missing or over ${MAX_TURNS}`);
  }
  const budget = Number(one(parsed, '--max-budget-usd'));
  if (!(budget > 0 && budget <= MAX_BUDGET_USD)) {
    problems.push(`--max-budget-usd missing or over ${MAX_BUDGET_USD}`);
  }
  const tools = parsed.flags.has('--tools') ? list(parsed, '--tools') : null;
  if (tools === null) problems.push('no --tools: the default set has shell and edit tools');
  else {
    const extra = tools.filter((t) => !READ_ONLY.includes(t));
    if (extra.length > 0) problems.push(`--tools allows ${extra.join(', ')}`);
  }
  const allowed = list(parsed, '--allowedTools', '--allowed-tools').filter((t) =>
    WRITERS.test(t),
  );
  if (allowed.length > 0) problems.push(`--allowedTools grants ${allowed.join(', ')}`);
  for (const flag of ['--dangerously-skip-permissions', '--allow-dangerously-skip-permissions']) {
    if (parsed.bare.has(flag)) problems.push(`${flag} bypasses permissions`);
  }
  const mode = one(parsed, '--permission-mode');
  if (mode !== 'dontAsk') {
    problems.push(`--permission-mode is ${mode ?? 'not set'}, not dontAsk`);
  }
  const used = one(parsed, '--model');
  if (typeof model !== 'string' || model === '') {
    problems.push('config/models.json has no "audit" model');
  } else if (used !== model) {
    problems.push(`--model is ${used ?? 'not set'}, not config's audit model`);
  }
  return problems;
}

export const MODEL_ID = /\bclaude-(?:opus|sonnet|haiku|fable)-\d[a-z0-9.-]*/gi;

// Model ids written into a file, and in a workflow a --model whose value
// is a literal name rather than an expression.
export function modelIdsIn(text, { workflow = false } = {}) {
  const found = [...String(text).matchAll(MODEL_ID)].map((m) => m[0]);
  if (workflow) {
    for (const m of String(text).matchAll(/--model[=\s]+(?!\$\{\{)(["']?)([\w.-]+)\1/g)) {
      found.push(`--model ${m[2]}`);
    }
  }
  return [...new Set(found)];
}
