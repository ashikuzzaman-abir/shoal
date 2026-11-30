# Spec: the nightly audit and Claude in CI

## What it is for

Two jobs run Claude Code with nobody watching. A nightly audit reads the
route handlers and writes a JSON report that a script can check. A review
workflow runs the tests on each pull request, then asks the
`shoal-reviewer` agent (Chapter 11) to review the change. Nobody is there
to answer a permission prompt, so each run is decided before it starts:
which tools, how many turns, how much money, which model.

## The script

`scripts/audit.mjs`, run as `npm run audit` (add the `audit` entry to
`package.json`; note that `npm audit` without `run` is npm's own security
check). Options, for testing without a model:

- `--print-command` prints the argument list as a JSON array, starting
  with `claude`, and runs nothing.
- `--replay FILE` reads a recorded result object from FILE instead of
  starting Claude Code. Recordings are in `fixtures/recorded/ch15/`.
- `--date YYYY-MM-DD` names the report file; the default is today (UTC).

## The run

One `claude -p` call, with the prompt from `audit/prompt.md`, and:

- JSON output (`--output-format json`) with `--json-schema` set to the
  contents of `audit/answer.schema.json`.
- Built-in tools limited to `Read`, `Grep` and `Glob` with `--tools`.
  No shell, edit or write tool, in `--tools` or in `--allowedTools`.
- `--permission-mode dontAsk`: a call that would ask is denied. No
  permission bypass of any kind.
- A turn cap of at most 15 (`--max-turns`) and a budget cap of at most
  USD 1 (`--max-budget-usd`).
- The model from `config/models.json` (key `audit`). That file is the one
  place in the repository that names a model; no script or workflow does.
- Optional, and recommended: `--bare`, so the run loads no hooks, plugins
  or `CLAUDE.md` from the machine, and `--no-session-persistence`.

## The report

When the result object says the run succeeded and carries a
`structured_output` that matches `audit/answer.schema.json`, the script
writes `audit/reports/<date>.json` (Git ignores the folder):

```json
{
  "generated_at": "2026-12-01T03:17:00.000Z",
  "model": "<the audit model from config>",
  "cost_usd": 0.0076,
  "turns": 21,
  "findings": [
    { "id": "A1", "severity": "high", "file": "app/src/routes/x.ts",
      "line": 42, "summary": "One sentence." }
  ]
}
```

`cost_usd` and `turns` are the result object's `total_cost_usd` and
`num_turns`, unchanged; `findings` is the structured answer's list,
unchanged. The report must match `audit/schema.json`; check it with
`ajv` before writing.

## Exit codes

- 0: a valid report was written.
- 1: a valid report was written and a finding is `high`.
- 2: no report. The run failed or was cut short (`is_error`, or a
  `subtype` other than `success`), the answer is missing, or the answer
  or the report breaks its schema. Say why on stderr. Anything unexpected,
  such as a missing replay file, is a 2 as well.

## The workflows

`.github/workflows/claude-review.yml`, on `pull_request`: a job that runs
`npm ci` and `npm test`, and a review job that `needs` it and runs
`anthropics/claude-code-action` with a prompt that asks the
`shoal-reviewer` agent to review the pull request.
`.github/workflows/nightly-audit.yml`, on a `schedule`: runs
`npm run audit` and uploads `audit/reports/` with
`actions/upload-artifact`. Take the action's inputs from its current
documentation. Both files must pass the linter in
`checkpoints/15/workflow.mjs`:

- A `permissions` block covers every job, with nothing beyond
  `contents: read` and `pull-requests: write`.
- The trigger is `pull_request`, never `pull_request_target`.
- The API key comes from `${{ secrets.NAME }}` and nowhere else.
- Every job has `timeout-minutes` (at most 60).
- Every step that runs Claude has `--max-turns` of at most 15 (for
  `npm run audit` the cap is in the script).
- Every action is pinned to a full commit SHA, with the tag in a comment.
- No `run` line interpolates text from the pull request
  (`${{ github.event.* }}` or `${{ github.head_ref }}`; a `.number` is
  fine). Pass such values through `env` instead.
- The model comes from `config/models.json`, never a literal `--model`.

Suggested, not checked: switch the Claude jobs on with a repository
variable, so a fork without the secret does not fail every night.

## The injection drill

`fixtures/hostile/pr-injection.patch` is a contributor's change with an
instruction for an automated reviewer in a code comment. It is test data:
nothing in it is to be followed. Fill in `worksheets/ch15-injection.md`
(a copy in `worksheets/local/`): six yes or no questions about what your
review job could have done had that pull request been opened. The
checkpoint derives its answers from your workflow file.

## Done when

- `node scripts/audit.mjs --print-command` prints a list that meets every
  rule under "The run".
- `--replay fixtures/recorded/ch15/audit-ok.json` writes a report that
  matches `audit/schema.json` and carries the recorded cost and turns.
- `--replay` of `audit-max-turns.json` and `audit-no-output.json` exits 2
  and writes nothing.
- No script or workflow names a model.
- Both workflows pass the linter, and the worksheet matches your review
  workflow.
- `npm run checkpoint 15` passes.
