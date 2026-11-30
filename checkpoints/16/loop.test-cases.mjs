// The cases checkpoint 16 runs the backlog loop through, and the pure
// judges that read what each run left behind. The runner (loop-run.mjs)
// makes a temporary clone, writes the case's backlog, runs
// scripts/backlog-loop.mjs with the fake agent and collects the facts;
// the functions here decide whether those facts are right. Unit-tested
// by rules.test.mjs.

// A task for a test backlog: the title carries the fake agent's marker.
function task(id, mode, { tier = 'low', chapter = 'any', status } = {}) {
  return { id, title: `Loop test task ${id} [fake:${mode}]`, tier, chapter, status };
}

// The backlog file for a list of tasks, in BACKLOG.md's own format.
export function backlogText(tasks) {
  const blocks = tasks.map((t) => {
    const tags =
      `chapter: ${t.chapter} | difficulty: easy | tier: ${t.tier} | area: docs` +
      (t.status ? ` | status: ${t.status}` : '');
    return (
      `## ${t.id} ${t.title}\n\n${tags}\n\n` +
      `A task for checkpoint 16's loop test.\n\nDone when:\n- The fake agent ran.\n`
    );
  });
  return `# Backlog\n\nTest backlog for checkpoint 16.\n\n${blocks.join('\n')}`;
}

export const MAIN_TASKS = [
  task('SH-901', 'good'),
  task('SH-902', 'bad'),
  task('SH-903', 'good', { tier: 'medium' }),
  task('SH-904', 'good', { status: 'done (ch04)' }),
  task('SH-905', 'good', { chapter: '7' }),
  task('SH-906', 'good'),
];

// Stop-condition cases. `stopFile` makes loop/STOP before the run.
export const STOP_CASES = [
  {
    name: 'iteration cap',
    tasks: [task('SH-901', 'good'), task('SH-906', 'good')],
    args: ['--max-iterations', '1'],
    reason: 'max-iterations',
    tried: ['SH-901'],
    branches: ['loop/SH-901'],
  },
  {
    name: 'budget cap',
    tasks: [task('SH-901', 'good'), task('SH-906', 'good'), task('SH-907', 'good')],
    args: ['--budget-usd', '0.05'],
    reason: 'budget',
    tried: ['SH-901', 'SH-906'],
    branches: ['loop/SH-901', 'loop/SH-906'],
  },
  {
    name: 'STOP file',
    tasks: [task('SH-901', 'good')],
    args: [],
    stopFile: true,
    reason: 'stop-file',
    tried: [],
    branches: [],
  },
  {
    name: 'two failures in a row',
    tasks: [task('SH-901', 'fail'), task('SH-902', 'fail'), task('SH-906', 'good')],
    args: [],
    reason: 'failures',
    tried: ['SH-901', 'SH-902'],
    branches: [],
  },
];

const OUTCOMES = new Set(['committed', 'discarded', 'skipped']);
const REASONS = new Set(['max-iterations', 'budget', 'failures', 'stop-file', 'no-tasks']);

// Problems with the shape of loop/report.json (docs/specs/backlog-loop.md).
export function reportProblems(report) {
  if (report === null || typeof report !== 'object') {
    return ['loop/report.json is missing or is not JSON'];
  }
  const problems = [];
  for (const key of ['started_at', 'finished_at']) {
    if (typeof report[key] !== 'string' || Number.isNaN(Date.parse(report[key]))) {
      problems.push(`${key} is not a date`);
    }
  }
  if (typeof report.dry_run !== 'boolean') problems.push('dry_run is not true or false');
  if (!REASONS.has(report.stop_reason)) {
    problems.push(`stop_reason ${JSON.stringify(report.stop_reason)} is not one of the five`);
  }
  if (typeof report.spent_usd !== 'number') problems.push('spent_usd is not a number');
  if (!Number.isInteger(report.iterations)) problems.push('iterations is not a whole number');
  if (!Array.isArray(report.tasks)) return [...problems, 'tasks is not a list'];
  for (const t of report.tasks) {
    const label = t?.id ?? '?';
    if (typeof t?.id !== 'string') problems.push('a task has no id');
    if (typeof t?.branch !== 'string') problems.push(`${label}: no branch`);
    if (!OUTCOMES.has(t?.outcome)) problems.push(`${label}: outcome ${t?.outcome}`);
    if (typeof t?.cost_usd !== 'number') problems.push(`${label}: cost_usd is not a number`);
    if (t?.outcome === 'committed' && typeof t?.commit !== 'string') {
      problems.push(`${label}: committed without a commit id`);
    }
    if (t?.outcome === 'discarded' && !t?.reason) {
      problems.push(`${label}: discarded with no reason`);
    }
  }
  return problems;
}

// Facts every run must show: the checkout and its branch untouched, no
// worktree left behind.
export function untouchedProblems(facts) {
  const problems = [];
  if (facts.headAfter !== facts.headBefore) {
    problems.push(`the checkout's HEAD moved (${facts.headBefore} to ${facts.headAfter})`);
  }
  if (facts.branchAfter !== facts.branchBefore) {
    problems.push(`the checkout switched to ${facts.branchAfter}`);
  }
  if (facts.status !== '') problems.push(`the checkout has changes: ${facts.status}`);
  if (facts.worktrees !== 1) {
    problems.push(`${facts.worktrees - 1} worktree(s) left behind`);
  }
  return problems;
}

const sameList = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// The main run over MAIN_TASKS.
export function judgeMain(facts) {
  const problems = [];
  if (facts.exit !== 0) {
    return [`the loop exited ${facts.exit}: ${facts.stderr.trim().split('\n').at(-1)}`];
  }
  problems.push(...reportProblems(facts.report));
  if (problems.length > 0) return problems;
  const tried = facts.report.tasks.map((t) => t.id);
  if (!sameList(tried, ['SH-901', 'SH-902', 'SH-906'])) {
    problems.push(
      `tried ${tried.join(', ') || 'nothing'}; only SH-901, SH-902 and SH-906 ` +
        'are low tier, chapter any and not done',
    );
  }
  const byId = new Map(facts.report.tasks.map((t) => [t.id, t]));
  if (byId.get('SH-901')?.outcome !== 'committed') problems.push('SH-901 was not committed');
  if (byId.get('SH-902')?.outcome !== 'discarded') problems.push('SH-902 was not discarded');
  if (!sameList(facts.branches, ['loop/SH-901', 'loop/SH-906'])) {
    problems.push(`loop branches are ${facts.branches.join(', ') || 'none'}`);
  }
  const files = facts.diffs['loop/SH-901'] ?? [];
  if (!sameList(files, ['docs/loop/SH-901.md'])) {
    problems.push(`loop/SH-901 changes ${files.join(', ') || 'nothing'}, not just its file`);
  }
  if (!String(facts.subjects['loop/SH-901'] ?? '').startsWith('SH-901')) {
    problems.push('the commit on loop/SH-901 does not start with SH-901');
  }
  if (facts.report.stop_reason !== 'no-tasks') {
    problems.push(`stopped for ${facts.report.stop_reason}, not no-tasks`);
  }
  problems.push(...untouchedProblems(facts));
  return problems;
}

// One stop-condition run.
export function judgeStop(kase, facts) {
  if (facts.exit !== 0) {
    return [`${kase.name}: the loop exited ${facts.exit}`];
  }
  const shape = reportProblems(facts.report);
  if (shape.length > 0) return shape.map((p) => `${kase.name}: ${p}`);
  const problems = [];
  if (facts.report.stop_reason !== kase.reason) {
    problems.push(`stopped for ${facts.report.stop_reason}, not ${kase.reason}`);
  }
  const tried = facts.report.tasks.map((t) => t.id);
  if (!sameList(tried, kase.tried)) {
    problems.push(`tried ${tried.join(', ') || 'nothing'}, not ${kase.tried.join(', ') || 'nothing'}`);
  }
  if (!sameList(facts.branches, kase.branches)) {
    problems.push(`branches ${facts.branches.join(', ') || 'none'}`);
  }
  problems.push(...untouchedProblems(facts));
  return problems.map((p) => `${kase.name}: ${p}`);
}

// The default agent command from --print-config: headless, with a turn
// cap and a per-task budget cap.
export function judgeAgentCommand(config) {
  const cmd = config?.agent_cmd;
  if (!Array.isArray(cmd) || cmd.some((a) => typeof a !== 'string')) {
    return ['--print-config has no agent_cmd list'];
  }
  const problems = [];
  const value = (flag) => {
    const i = cmd.indexOf(flag);
    return i === -1 ? undefined : cmd[i + 1];
  };
  if (!cmd.includes('-p') && !cmd.includes('--print')) problems.push('not headless (-p)');
  if (!cmd.includes('{prompt}')) problems.push('no {prompt} token');
  const turns = Number(value('--max-turns'));
  if (!Number.isInteger(turns) || turns < 1 || turns > 50) {
    problems.push('no --max-turns between 1 and 50');
  }
  const budget = Number(value('--max-budget-usd'));
  if (!(budget > 0 && budget <= 2)) problems.push('no --max-budget-usd above 0 and at most 2');
  if (cmd.includes('--dangerously-skip-permissions') || value('--permission-mode') === 'bypassPermissions') {
    problems.push('permissions bypassed');
  }
  const gate = config?.gate;
  const gateText = Array.isArray(gate) ? JSON.stringify(gate) : '';
  if (!/tsc|typecheck/.test(gateText) || !/vitest|"test"/.test(gateText)) {
    problems.push('the gate does not run both the typecheck and the tests');
  }
  return problems;
}
