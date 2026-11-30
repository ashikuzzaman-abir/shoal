# Spec: the unattended backlog loop

`scripts/backlog-loop.mjs` (`npm run loop`) works through the low-risk
tasks in `BACKLOG.md` with no one watching, one task at a time, and leaves
the results on branches for a person to review the next morning. It never
touches `main` or the checkout you run it from.

## Which tasks

A task is eligible when its tag line says `tier: low` and `chapter: any`
and carries no `status:`. Tasks are taken in file order. `--backlog PATH`
reads another file (the checkpoint uses its own).

## One iteration

For a task `SH-0NN`:

1. Stop if a stop condition holds (below).
2. Make branch `loop/SH-0NN` from `HEAD`, in its own worktree at
   `loop/worktrees/SH-0NN`. A branch that already exists is skipped.
   The checkout's `node_modules` is linked into the worktree.
3. Run the agent command in the worktree. The token `{prompt}` in it is
   replaced by a prompt holding the task's id, title and full text, and
   the environment gains `SHOAL_LOOP_TASK=SH-0NN`.
4. Run the gate in the worktree: the typecheck, then the tests.
5. On success, commit everything on the branch (`SH-0NN: <title>`),
   then remove the worktree and keep the branch.
6. On failure (the agent exits non-zero or reports an error, nothing
   changed, or the gate fails), discard: remove the worktree with its
   changes and delete the branch. Record why.

## Stop conditions

Checked before every task. The loop stops when:

- `--max-iterations N` tasks have been tried (default 5);
- the cost so far has reached `--budget-usd X` (default 1.00). The cost of
  an agent run is the `total_cost_usd` in the result object it prints as
  JSON on stdout; a run that reports none counts as the per-task cap;
- two tasks in a row have failed;
- the file `loop/STOP` exists (create it to stop a running loop);
- no eligible task is left.

## The agent command

The default runs Claude Code headless with a turn cap and a per-task
budget cap, the model from `config/models.json` (key `loop`, or
`SHOAL_MODEL`), file tools only, and edits accepted without prompts.
`--agent-cmd '<JSON array>'` replaces it; the checkpoint uses a fake
agent. `--gate-cmd '<JSON array of arrays>'` replaces the gate.
`--print-config` prints the agent command, the gate and the caps as JSON,
and exits 0.

## Where it may run

Unattended work runs only inside Shoal's devcontainer, which sets
`SHOAL_DEVCONTAINER=1`. Outside it the loop refuses with a message naming
the devcontainer and exits 2, unless `--dry-run`, which lists the tasks it
would try and changes nothing.

Windows note: the devcontainer mounts this folder, so an `npm ci` in the
container replaces the host's `node_modules`. Run `npm ci` on the host
again afterwards.

## The report

Each run writes `loop/report.json` (ignored by git): `started_at`,
`finished_at`, `dry_run`, `stop_reason` (`max-iterations`, `budget`,
`failures`, `stop-file` or `no-tasks`), `spent_usd`, `iterations`, and
`tasks`, one entry per task tried: `id`, `title`, `branch`, `outcome`
(`committed`, `discarded` or `skipped`), `reason`, `cost_usd` and, when
committed, `commit`. Exit codes: 0 when the loop ran and stopped, 2 for a
refusal or a usage mistake, 1 when something else went wrong.

## The morning review

Read `loop/report.json`, then review each `loop/*` branch as you would a
colleague's pull request (`git diff main...loop/SH-0NN`). Merge, fix or
delete each one, and log the review in the Leverage Log as "loop review".
`fixtures/recorded/ch16/` holds a sample report to practise on.

## Done when

- [ ] Only eligible tasks are tried, each on its own branch.
- [ ] A failing task leaves no branch, no worktree and no change.
- [ ] Every stop condition works, and `main` is never touched.
- [ ] Outside the devcontainer only `--dry-run` runs.
