#!/usr/bin/env node
// The unattended backlog loop (docs/specs/backlog-loop.md): `npm run loop`.
//
// Takes the low-tier, chapter-any tasks from BACKLOG.md that are not done,
// one at a time. Each gets branch loop/SH-0NN in its own worktree under
// loop/worktrees/; the agent works there, the gate (typecheck, then tests)
// decides, and the work is committed on the branch or thrown away. The
// checkout you run it from, and its branch, are never changed. It stops at
// the iteration cap, the budget cap, two failures in a row, a loop/STOP
// file, or when no task is left, and writes loop/report.json.
//
// Unattended work runs only in Shoal's devcontainer (SHOAL_DEVCONTAINER=1);
// outside it only --dry-run and --print-config run. Every program is
// started without a shell.
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmdirSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const USAGE =
  'usage: npm run loop -- [--dry-run] [--print-config] [--max-iterations N] ' +
  '[--budget-usd X] [--task-budget-usd X] [--max-turns N] [--backlog PATH] ' +
  "[--agent-cmd '<JSON array>'] [--gate-cmd '<JSON array of arrays>']";

class UsageError extends Error {}

function readOptions(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      'dry-run': { type: 'boolean', default: false },
      'print-config': { type: 'boolean', default: false },
      'max-iterations': { type: 'string', default: '5' },
      'budget-usd': { type: 'string', default: '1.00' },
      'task-budget-usd': { type: 'string', default: '0.50' },
      'max-turns': { type: 'string', default: '25' },
      'task-timeout-min': { type: 'string', default: '20' },
      backlog: { type: 'string', default: 'BACKLOG.md' },
      'agent-cmd': { type: 'string' },
      'gate-cmd': { type: 'string' },
    },
    strict: true,
  });
  const whole = (name, min, max) => {
    const n = Number(values[name]);
    if (!Number.isInteger(n) || n < min || n > max) {
      throw new UsageError(`--${name} must be a whole number from ${min} to ${max}`);
    }
    return n;
  };
  const money = (name) => {
    const n = Number(values[name]);
    if (!(n > 0) || n > 100) throw new UsageError(`--${name} must be above 0`);
    return n;
  };
  const json = (name, check) => {
    if (values[name] === undefined) return undefined;
    let parsed;
    try {
      parsed = JSON.parse(values[name]);
    } catch {
      throw new UsageError(`--${name} is not JSON`);
    }
    if (!check(parsed)) throw new UsageError(`--${name} has the wrong shape`);
    return parsed;
  };
  const strings = (a) =>
    Array.isArray(a) && a.length > 0 && a.every((s) => typeof s === 'string');
  return {
    dryRun: values['dry-run'],
    printConfig: values['print-config'],
    maxIterations: whole('max-iterations', 1, 100),
    budgetUsd: money('budget-usd'),
    taskBudgetUsd: money('task-budget-usd'),
    maxTurns: whole('max-turns', 1, 50),
    timeoutMs: whole('task-timeout-min', 1, 240) * 60_000,
    backlog: values.backlog,
    agentCmd: json('agent-cmd', strings),
    gateCmd: json(
      'gate-cmd',
      (g) => Array.isArray(g) && g.length > 0 && g.every(strings),
    ),
  };
}

function git(cwd, args) {
  const run = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (run.status !== 0) {
    const why = (run.stderr || run.error?.message || '').trim();
    throw new Error(`git ${args.join(' ')}: ${why}`);
  }
  return run.stdout.trim();
}

// The model for the default agent: SHOAL_MODEL, else config/models.json.
function loopModel(root) {
  if (process.env.SHOAL_MODEL) return process.env.SHOAL_MODEL;
  const config = JSON.parse(
    readFileSync(join(root, 'config', 'models.json'), 'utf8'),
  );
  if (typeof config.loop !== 'string')
    throw new Error('config/models.json has no "loop"');
  return config.loop;
}

export function defaultAgentCmd(model, { maxTurns, taskBudgetUsd }) {
  return [
    'claude',
    '-p',
    '{prompt}',
    '--model',
    model,
    '--output-format',
    'json',
    '--max-turns',
    String(maxTurns),
    '--max-budget-usd',
    taskBudgetUsd.toFixed(2),
    '--tools',
    'Read,Grep,Glob,Edit,Write',
    '--permission-mode',
    'acceptEdits',
    '--no-session-persistence',
  ];
}

export function defaultGate() {
  return [
    [process.execPath, join('node_modules', 'typescript', 'bin', 'tsc'), '--noEmit'],
    [process.execPath, join('node_modules', 'vitest', 'vitest.mjs'), 'run'],
  ];
}

// The tasks in a backlog file, in order: { id, title, text, tags }.
export function parseBacklog(text) {
  const tasks = [];
  const parts = text.split(/^## /m).slice(1);
  for (const part of parts) {
    const [head, ...rest] = part.split(/\r?\n/);
    const m = /^(SH-\d+)\s+(.*)$/.exec(head ?? '');
    if (!m) continue;
    const tagLine = rest.find((l) => l.trim() !== '') ?? '';
    const tags = {};
    for (const field of tagLine.split('|')) {
      const i = field.indexOf(':');
      if (i > 0) tags[field.slice(0, i).trim()] = field.slice(i + 1).trim();
    }
    tasks.push({ id: m[1], title: m[2].trim(), text: `## ${part}`.trim(), tags });
  }
  return tasks;
}

export function eligible(task) {
  const t = task.tags;
  return t.tier === 'low' && t.chapter === 'any' && t.status === undefined;
}

export function promptFor(task) {
  return [
    `You are working on one task from Shoal's backlog: ${task.id}, "${task.title}".`,
    'Make the smallest change that meets its "Done when" list, with a test where',
    'the task changes behaviour. Follow CLAUDE.md. Do not touch other tasks,',
    'migrations/applied/, or any test that already exists. The task:',
    '',
    task.text,
  ].join('\n');
}

// The cost a run reported: total_cost_usd of the last result object on
// stdout, or null when there is none.
export function reportedCost(stdout) {
  const lines = stdout.split(/\r?\n/).filter((l) => l.trim().startsWith('{'));
  for (const line of lines.reverse()) {
    try {
      const obj = JSON.parse(line);
      if (obj && obj.type === 'result') {
        return {
          cost: typeof obj.total_cost_usd === 'number' ? obj.total_cost_usd : null,
          isError: obj.is_error === true,
          subtype: obj.subtype,
        };
      }
    } catch {
      // not a JSON line
    }
  }
  return { cost: null, isError: false, subtype: undefined };
}

function removeLink(path) {
  try {
    if (!lstatSync(path).isSymbolicLink()) return;
  } catch {
    return;
  }
  try {
    unlinkSync(path);
  } catch {
    rmdirSync(path);
  }
}

function linkModules(root, tree) {
  const modules = join(root, 'node_modules');
  if (!existsSync(modules)) return;
  symlinkSync(realpathSync(modules), join(tree, 'node_modules'), 'junction');
}

function lastLine(text) {
  return (
    text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l !== '')
      .at(-1) ?? ''
  );
}

// One task: worktree, agent, gate, then commit or discard.
function iterate(root, task, config) {
  const branch = `loop/${task.id}`;
  const tree = join(root, 'loop', 'worktrees', task.id);
  const entry = {
    id: task.id,
    title: task.title,
    branch,
    outcome: 'discarded',
    reason: '',
  };
  git(root, ['worktree', 'add', '--quiet', '-b', branch, tree, 'HEAD']);
  let keep = false;
  try {
    linkModules(root, tree);
    const args = config.agentCmd.map((a) =>
      a === '{prompt}' ? promptFor(task) : a,
    );
    const agent = spawnSync(args[0], args.slice(1), {
      cwd: tree,
      env: { ...process.env, SHOAL_LOOP_TASK: task.id },
      encoding: 'utf8',
      timeout: config.timeoutMs,
      maxBuffer: 64 * 1024 * 1024,
    });
    const reported = reportedCost(agent.stdout ?? '');
    entry.cost_usd = reported.cost ?? config.taskBudgetUsd;
    if (agent.error) {
      entry.reason = `the agent did not run: ${agent.error.message}`;
      return entry;
    }
    if (agent.status !== 0 || reported.isError) {
      entry.reason =
        `the agent exited ${agent.status}` +
        (reported.subtype ? ` (${reported.subtype})` : '');
      return entry;
    }
    removeLink(join(tree, 'node_modules'));
    if (git(tree, ['status', '--porcelain']) === '') {
      entry.reason = 'the agent changed nothing';
      return entry;
    }
    linkModules(root, tree);
    for (const cmd of config.gateCmd) {
      const gate = spawnSync(cmd[0], cmd.slice(1), {
        cwd: tree,
        encoding: 'utf8',
        timeout: config.timeoutMs,
        maxBuffer: 64 * 1024 * 1024,
      });
      if (gate.status !== 0) {
        const name = cmd.slice(1, 2).join(' ').split(/[\\/]/).at(-1) || cmd[0];
        const why = lastLine(`${gate.stdout ?? ''}\n${gate.stderr ?? ''}`);
        entry.reason =
          `the gate failed: ${name} exited ${gate.status}; ${why}`.slice(0, 300);
        return entry;
      }
    }
    removeLink(join(tree, 'node_modules'));
    git(tree, ['add', '-A']);
    git(tree, ['commit', '--quiet', '-m', `${task.id}: ${task.title}`]);
    entry.outcome = 'committed';
    entry.commit = git(tree, ['rev-parse', '--short', 'HEAD']);
    keep = true;
    return entry;
  } finally {
    removeLink(join(tree, 'node_modules'));
    git(root, ['worktree', 'remove', '--force', tree]);
    if (!keep) git(root, ['branch', '-D', branch]);
  }
}

function stopReason(root, state, config) {
  if (existsSync(join(root, 'loop', 'STOP'))) return 'stop-file';
  if (state.iterations >= config.maxIterations) return 'max-iterations';
  if (state.spent >= config.budgetUsd) return 'budget';
  if (state.failuresInRow >= 2) return 'failures';
  return null;
}

function branchExists(root, branch) {
  const run = spawnSync(
    'git',
    ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`],
    {
      cwd: root,
      encoding: 'utf8',
    },
  );
  return run.status === 0;
}

function main(argv) {
  let options;
  try {
    options = readOptions(argv);
  } catch (err) {
    console.error(`loop: ${err.message}\n${USAGE}`);
    return 2;
  }
  const root = git(process.cwd(), ['rev-parse', '--show-toplevel']);
  const config = {
    ...options,
    agentCmd: options.agentCmd ?? defaultAgentCmd(loopModel(root), options),
    gateCmd: options.gateCmd ?? defaultGate(),
  };
  if (options.printConfig) {
    console.log(
      JSON.stringify(
        {
          agent_cmd: config.agentCmd,
          gate: config.gateCmd,
          max_iterations: config.maxIterations,
          budget_usd: config.budgetUsd,
          task_budget_usd: config.taskBudgetUsd,
          backlog: config.backlog,
        },
        null,
        2,
      ),
    );
    return 0;
  }
  const backlogFile = join(root, config.backlog);
  if (!existsSync(backlogFile)) {
    console.error(`loop: there is no ${config.backlog}`);
    return 2;
  }
  const tasks = parseBacklog(readFileSync(backlogFile, 'utf8')).filter(eligible);

  if (options.dryRun) {
    console.log(
      `loop (dry run): ${tasks.length} eligible task(s), ` +
        `cap ${config.maxIterations}`,
    );
    for (const t of tasks) console.log(`  ${t.id}  ${t.title}`);
    console.log(`agent: ${JSON.stringify(config.agentCmd)}`);
    return 0;
  }
  if (process.env.SHOAL_DEVCONTAINER !== '1') {
    console.error(
      "loop: refused. Unattended runs happen only inside Shoal's devcontainer, " +
        'which sets SHOAL_DEVCONTAINER=1 (.devcontainer/devcontainer.json). Open ' +
        'the repository in the container and run it there, or use --dry-run.',
    );
    return 2;
  }

  const started = new Date().toISOString();
  const state = { iterations: 0, spent: 0, failuresInRow: 0 };
  const done = [];
  let reason = 'no-tasks';
  for (const task of tasks) {
    const stop = stopReason(root, state, config);
    if (stop) {
      reason = stop;
      break;
    }
    const branch = `loop/${task.id}`;
    if (branchExists(root, branch)) {
      done.push({
        id: task.id,
        title: task.title,
        branch,
        outcome: 'skipped',
        reason: 'the branch exists',
        cost_usd: 0,
      });
      console.log(`${task.id} skipped: ${branch} already exists`);
      continue;
    }
    state.iterations += 1;
    const entry = iterate(root, task, config);
    state.spent += entry.cost_usd;
    state.failuresInRow =
      entry.outcome === 'committed' ? 0 : state.failuresInRow + 1;
    done.push(entry);
    const what =
      entry.outcome === 'committed' ? `${branch} ${entry.commit}` : entry.reason;
    console.log(
      `${task.id} ${entry.outcome}: ${what} (USD ${entry.cost_usd.toFixed(4)})`,
    );
  }
  const report = {
    started_at: started,
    finished_at: new Date().toISOString(),
    dry_run: false,
    stop_reason: reason,
    spent_usd: Number(state.spent.toFixed(6)),
    iterations: state.iterations,
    budget_usd: config.budgetUsd,
    max_iterations: config.maxIterations,
    tasks: done,
  };
  mkdirSync(join(root, 'loop'), { recursive: true });
  writeFileSync(
    join(root, 'loop', 'report.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
  console.log(
    `loop: stopped (${reason}) after ${state.iterations} task(s), ` +
      `USD ${state.spent.toFixed(4)}; wrote loop/report.json`,
  );
  return 0;
}

const isEntry =
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(new URL(import.meta.url));
if (isEntry) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (err) {
    console.error(`loop: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  }
}
