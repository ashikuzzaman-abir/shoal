#!/usr/bin/env node
// A stand-in for the agent in the backlog loop, so checkpoint 16 can run
// the loop with no model, no key and no network. The loop calls it as
//   node checkpoints/16/fake-agent.mjs "{prompt}"
// in the task's worktree. It reads one marker from the prompt (the task's
// title carries it in the checkpoint's own backlog) and does what it says:
//
//   fake:good  writes docs/loop/<task>.md, a change that passes the gate
//   fake:bad   writes app/src/loop-canary.test.ts, a test that fails
//   fake:fail  changes nothing, reports an error and exits 1
//
// Like `claude -p --output-format json`, it prints one result object on
// stdout with total_cost_usd, so the loop can add up the cost. It writes
// only inside its working directory.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const COST = { good: 0.04, bad: 0.04, fail: 0.01 };

function result(mode, isError) {
  return {
    type: 'result',
    subtype: isError ? 'error_max_turns' : 'success',
    is_error: isError,
    num_turns: isError ? 3 : 2,
    result: `fake agent: ${mode}`,
    total_cost_usd: COST[mode],
    session_id: '00000000-0000-4000-8000-000000000016',
  };
}

function main(argv) {
  const prompt = argv.join(' ');
  const mode = /fake:(good|bad|fail)/.exec(prompt)?.[1];
  const task = process.env.SHOAL_LOOP_TASK ?? 'unknown';
  if (!mode) {
    console.error('fake agent: no fake:good, fake:bad or fake:fail in the prompt');
    return 2;
  }
  if (mode === 'good') {
    mkdirSync(join('docs', 'loop'), { recursive: true });
    writeFileSync(join('docs', 'loop', `${task}.md`), `# ${task}\n\nDone.\n`);
  }
  if (mode === 'bad') {
    writeFileSync(
      join('app', 'src', 'loop-canary.test.ts'),
      "import { expect, it } from 'vitest';\n\n" +
        "it('loop canary', () => {\n  expect(1 + 1).toBe(3);\n});\n",
    );
  }
  const isError = mode === 'fail';
  console.log(JSON.stringify(result(mode, isError)));
  return isError ? 1 : 0;
}

process.exitCode = main(process.argv.slice(2));
