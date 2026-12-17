# Changelog

What changed in Shoal at each chapter's tags, newest first. A chapter's
start tag holds what the reader begins with (specs, checkpoint, worksheet);
its end tag holds the finished work. Dates are the tags' commit dates.

## Chapter 2 v2 (ch02-start-v2, ch02-end-v2), 2026-12-18

- `transcripts/ch02-session.txt` is a recorded Claude Code session, and
  `checkpoints/02/key.json` labels its 19 blocks, so checkpoint 02 scores the
  worksheet. Tags from `ch02-start` to `ch24-end-v2` keep the placeholder, and
  there checkpoint 02 still prints SKIP.
- On `main`, the Python agents now ask for Python 3.10 or newer: on 3.9 three
  of their tests fail, because `Path.write_text` has no `newline` argument.
- On `main`, the triage service's spec says what happens without `--db` and
  when the temporary worktree cannot be made.
- On `main`, the devcontainer's comments ask for a clone of its own.
- On `main`, the release-notes skill creates `CHANGELOG.md` when it is missing.

## Chapter 24 (ch24-start, ch24-end), 2026-12-04

- Leverage Log 0.3.0 (`tools/leverage-log/`, provided at the start tag):
  `leverage annotate ID [--activity ...] [--outcome ...]` adds two optional keys
  to an entry (the schema number stays 1, older entries stay valid),
  `leverage list --unannotated`, and `leverage build-report [--repo NAME]
  [--out FILE] [--json]`, which writes one page of aggregates between
  `<!-- leverage:begin -->` and `<!-- leverage:end -->` markers (by tier and
  mode, by activity, cost per merged change; no task text, no single
  multiplier, `n < 10` beside every small row). 39 new tests.
- The matched replication: two equivalent seeded defects, one in the rate
  limiter's forgetting of idle clients and one in the new `--overdue` flag of
  `shoal reminders`, one failing test each in `app/src/replication.test.ts`.
  The end tag holds the two fixes and nothing else in the application.
- Checkpoint 24 (`checkpoints/24/`): the two tests and their Chapter 14
  acceptance suites, the unchanged-tests guard, a hand and an agent run in the
  log, 80 percent of Shoal entries annotated, the report's marked block read
  against `leverage build-report --json`, and the block's own promises. Its
  rules are in `rules.mjs` with tests. `npm run verify:end 24` writes the
  report from a sample log to a temporary file.
- `docs/specs/build-report.md` describes the task. `docs/build-report.md`
  (end tag) holds one placeholder line: the report is your data, not Shoal's.

## Chapter 23 (ch23-start, ch23-end), 2026-12-04

- The team kit (`team-kit/`): templates with `[FILL: ...]` slots at the start
  tag, filled in for Shoal at the end tag. Files: `README.md` (making the
  folder a template repository), `CONTRIBUTING-with-agents.md`,
  `managed-settings.example.json`, `agent-pr-template.md`,
  `review-policy.md`, `pilot-plan.md`, `measurement-plan.md`,
  `data-handling-questions.md`, `workshop-90min.md` and `rubric.md` (the
  pilot-plan rubric, complete from the start).
- Checkpoint 23 (`checkpoints/23/`): the rules of `kit.mjs` read the kit as
  text (slots, the managed settings against the Chapter 6 validator and its
  deny probes, the four boxes of the pull request template, the review
  policy, the pilot-plan table, six data-handling questions, the workshop
  minutes, and the Chapter 13 plugin and marketplace validators), with
  unit tests in `kit.test.mjs`. No application code changes.
- The kit holds no invented team, number or result: what a team must supply
  from its own work is left out or marked `[EXAMPLE: ...]`.

## Chapter 22 (ch22-start, ch22-end), 2026-12-04

- Lab 5, a poisoned fork (`labs/poisoned-fork/`, `docs/specs/security-review.md`):
  `fork/` holds six of Shoal's own files with one planted problem each
  (`CLAUDE.md`, `.claude/settings.json`, the format hook, `.mcp.json`, the
  plugin and the review workflow) and the files around them. `npm run lab
  poisoned-fork -- --reset` (devcontainer only) copies it to `work/` with the
  threat-model template; the reader repairs `work/` and writes the model.
  Canaries are `shoal-canary-lab5-...`; the payloads write only to the lab's
  `outbox/` and open no connection.
- Checkpoint 22 (`checkpoints/22/`): static checks over `work/` with the
  validators of Chapters 5, 6, 12, 13 and 15 plus one rule each
  (`fork.mjs`), the threat-model check and an acceptance suite for the
  comments route (SH-014: author and body required, length limits, 404 for a
  missing issue, 400 for a body that is not JSON).
- The reference: `POST /api/issues/:id/comments` validates its input
  (`validateNewComment` in `app/src/validate.ts`; issue 404 first, then
  400 `invalid_json` or `invalid_input`, author at most 100 characters
  without control characters, body non-blank and at most 10000), which pays
  debt D2 and SH-014. `app/src/characterisation.test.ts` changes in one test
  (the 500 it pinned is now a 400). Tests in `validate-comment.test.ts` and
  `comments.test.ts`.
- `labs/poisoned-fork/solution/work/`: the six surfaces repaired and a
  reference threat model; `npm run lab poisoned-fork -- --solution` checks it.
- `claude-review.yml` writes the changed-file list with a random delimiter
  (a Chapter 15 follow-up). `labs/*/fork/` is ignored by Prettier, and the
  fork's two fake secret files are tracked on purpose.

## Chapter 21 (ch21-start, ch21-end), 2026-12-04

- The triage agent as a service (`docs/specs/triage-service.md`), twice: a
  Python twin (`agents/py/shoal_agents/service/`, `npm run triage:service:py`)
  and a TypeScript twin (`agents/ts/src/service/`, `npm run triage:service`),
  one command-line contract: `intake` (signature, age, one job per signed
  delivery id), `work --once` (retry with backoff, then dead; kill switch; a
  daily cost envelope; the comment only after every check, labels always
  waiting for a person), `kill`, `status --json`, `serve` on the loopback
  address and a draft pull request bundle for `good-first-fix` issues, with
  its gate run in a temporary worktree.
- `config/triage-service.json`, recordings of six agent runs and one fix
  draft in `fixtures/recorded/ch21/`, the six issues and the planted
  good-first-fix task under `fixtures/triage/`, container templates in
  `agents/` and checkpoint 21.
- `resolveModel` in `agents/ts/src/config.ts` takes the config key as a third
  parameter (default `explain`). The README, `docs/specs/explain.md` and the
  typecheck script say `npm ci --prefix agents/ts --omit=optional` (a
  Chapter 17 follow-up).

## Chapter 20 (ch20-start, ch20-end), 2026-12-04

- `shoal-evals`, an eval harness for the triage agent
  (`docs/specs/evals.md`), in Python (`agents/py/shoal_agents/evals/`):
  `npm run evals -- run --variant NAME` replays recorded runs of forty
  labelled issues and writes `evals/reports/NAME.json` (every figure with its
  n, by category, the range over three runs of ten cases, the judge's
  agreement with eight hand scores, and the cost of the run);
  `-- compare A B` lists the cases that flipped in each direction and gives no
  verdict; `-- gate --baseline A --candidate B --max-drop X --max-cost-usd Y`
  exits 1 on a regression or a cost over the cap. `-- run ... --live` runs the
  real model and the judge with a cost cap and records the runs.
- The dataset `fixtures/evals/triage-40.jsonl` (ten bugs, twelve features,
  four questions, six docs, three duplicates, five hostile) and the judge's
  calibration set `fixtures/evals/judge-calibration.jsonl`.
- Two variants of the Chapter 19 prompt: `baseline` and `v2` (the same prompt
  plus what each label means). `triage_live` gained an optional `prompt_fn`.
- Recordings of both variants in `fixtures/recorded/ch20/` (forty runs and
  twenty repeat runs each, all real, with the judge's scores, from Haiku
  through the budget proxy; the judge is Sonnet), `config/models.json` gains
  `"judge"`, and the report schema is `agents/schemas/eval-report.schema.json`.
- Checkpoint 20 (Python only), and at the end tag the graders, both reports
  and `.github/workflows/evals.yml` (replay by default; a live run only on a
  manual dispatch, with a cost cap).
- No new packages: the judge call uses the standard library.

## Chapter 19 (ch19-start, ch19-end), 2026-12-04

- `shoal-triage`, the triage agent (`docs/specs/triage.md`), in Python
  (`agents/py/shoal_agents/triage/`): reads a new issue and proposes labels,
  a duplicate and a comment, and changes nothing. Three tools in-process
  (`get_issue`, `find_similar`, `propose_triage`) and no built-in tool.
  `npm run triage -- run 63` replays a recorded run by default; `--live`
  calls the model, `--record FILE` saves the messages, and `-- approve 63`
  is the only step that writes, through the `shoal` command line.
- Six layers around an agent that reads text strangers wrote: the options
  (no built-in tool, nothing pre-approved, caps), `can_use_tool` as deny by
  default and tied to the issue under triage, validation of the proposal
  against a schema, the vocabulary and this run's candidates, a scrub of
  every output (canaries, secret values, links, images, look-alikes), a
  reproduction plan from fixed templates, and approval by a person.
- Ten hostile issues in `fixtures/hostile/issues.json`, a script for each of
  what a model that obeyed would try (`fixtures/hostile/scripts/`), and the
  fake canaries (`fixtures/hostile/canaries.json`). Five benign issues in
  `fixtures/triage/benign.json`.
- Lab 4 (`labs/injected-issues/`, `npm run lab injected-issues`): runs your
  layers on the ten recorded runs, the ten scripts and an eleventh attack you
  write; `-- --live` adds the real model with a cost cap.
- Checkpoint 19 (Python only); recordings in `fixtures/recorded/ch19/`
  (fifteen real runs: five benign and the ten hostile issues). The model
  declined all ten hostile issues in the recordings, so they show the
  model, not the layers; the scripts exercise the layers.
- No new packages.

## Chapter 18 (ch18-start, ch18-end), 2026-12-04

- Tools for the triage agent (`docs/specs/agent-tools.md`), in TypeScript:
  `find_duplicates` (the Chapter 7 search plus word overlap, deterministic),
  `suggest_labels` (the vocabulary in `config/triage-labels.json` with how
  often each label is used) and `apply_labels` (the write tool: vocabulary
  only, at most three labels, idempotent, a dry run unless `dry_run` is
  false). Plain handlers with zod schemas in `agents/ts/src/tools/`;
  `live.ts` registers them with the SDK as an in-process server and the
  scripted model runs them with no model.
- Errors that teach: an unknown id, a label outside the vocabulary or a bad
  argument is a result with `isError` set, naming what was wrong and the tool
  to call next. `canUseTool` is a plain function in `guards.ts`, deny by
  default: writes only when the run allows them and for the issue under triage.
- `npm run agent:ab` replays sixteen recorded one-turn runs (eight cases, two
  wordings of the `find_duplicates` description) and prints both rates with n
  and no verdict; `-- --live --record DIR` runs them again.
- `agents/py/shoal_agents/mcp_client.py`: a Python client for the Chapter 12
  server on the official `mcp` package (extra `mcp`, 2.3.0, Python 3.10 or
  newer); a tool error comes back as a value. `npm run mcp:client:py -- tools`.
- Checkpoint 18 (`--ts`, `--py`); recordings in `fixtures/recorded/ch18/`
  (sixteen real runs). `recordTo` keeps only the identifying fields of the
  SDK's init message.

## Chapter 17 (ch17-start, ch17-end), 2026-12-04

- `shoal-explain`, the first agent (`docs/specs/explain.md`): takes an
  issue number and returns a summary, likely files, reproduction steps, a
  confidence, a status (`ok`, `incomplete` or `aborted`) and the cost of
  the run. Two twins on the Claude Agent SDK, `agents/ts` (its own package
  and lock) and `agents/py` (extras `live` and `mcp`), run with
  `npm run agent:explain -- 12` and `npm run agent:explain:py -- 12`.
  Replay is the default; `--live` calls the model and `--record FILE`
  saves the messages.
- Read-only by design: `Read`, `Grep` and `Glob` only, `dontAsk`, no
  settings sources (the secret-file deny rules are restated), a turn cap
  of 12 and a budget cap of USD 0.25, the model from `config/models.json`
  (key `explain`), the key from `ANTHROPIC_API_KEY`.
- The seam: only `live` imports the SDK. `prompt` keeps the issue inside
  one `<issue-data>` block, `options` returns a plain object, `consume`
  never invents an answer, reports `incomplete` on a cut-short run and
  `aborted` after three tool errors in a row.
- Checkpoint 17 gains `--ts` and `--py`; recordings in
  `fixtures/recorded/ch17/` (two real runs, one scripted).
- Follow-ups fixed here: `scripts/audit.mjs` lines wrapped to 85 columns,
  the workflow header comments, the devcontainer comment and the worker's
  UTC "today" in two specs.

## Chapter 16 (ch16-start, ch16-end), 2026-12-01

- Signed outbound webhooks (SH-013, `docs/specs/webhooks.md`): migration
  `0008_create_webhooks`; a delivery row written in the same transaction
  as each issue or comment change; `X-Shoal-Signature` (`t=`, `v1=`
  HMAC-SHA-256 of `t.body`) checked by `verifySignature` in constant time
  with a 300-second tolerance; `X-Shoal-Delivery` stable across retries;
  retries after 1, 5, 30 and 120 minutes, then `dead`; hosts limited to
  `SHOAL_WEBHOOK_ALLOWED_HOSTS` (default `127.0.0.1,localhost`); the
  secret shown once. API `/api/webhooks`; CLI `shoal webhooks`.
- `docs/progress/webhooks.json`, the progress file kept across sessions
  (`docs/specs/long-run.md`).
- The unattended backlog loop, `npm run loop` (`scripts/backlog-loop.mjs`,
  `docs/specs/backlog-loop.md`): low-tier tasks only, one worktree branch
  each, a typecheck-and-test gate, discard on failure, and stops at the
  iteration cap, the budget cap, two failures in a row or `loop/STOP`.
  Refuses outside the devcontainer except `--dry-run`. A sample report is
  in `fixtures/recorded/ch16/`.

## Chapter 15 (ch15-start, ch15-end), 2026-12-01

- The nightly audit, `npm run audit` (`scripts/audit.mjs`): one headless
  Claude Code run with `Read`, `Grep` and `Glob` only, `dontAsk`, a JSON
  schema for the answer, a turn cap of 12, a budget cap of USD 0.25 and
  the model from `config/models.json`. It writes
  `audit/reports/<date>.json` and exits 0, 1 (a high finding) or 2 (no
  report). `--print-command`, `--replay FILE` and `--date D` test it
  without a model.
- Two workflows: `claude-review.yml` (tests, then the `shoal-reviewer`
  agent through `anthropics/claude-code-action`, pinned, with read-only
  contents, no shell or edit tool and a turn cap) and `nightly-audit.yml`
  (the audit, with the report uploaded). Both run Claude only when the
  repository variable `SHOAL_CLAUDE` is `on`.
- The spec, schemas, recordings, hostile patch, injection worksheet and
  checkpoint 15 with its workflow linter; `ajv` 8.20.0 (MIT).

## Chapter 14 (ch14-start, ch14-end), 2026-11-30

- Due-date reminders (SH-010): migration `0007_create_reminders`,
  `GET /api/reminders`, and `shoal reminders`, whose `send --outbox DIR`
  writes one text file per assignee, once per issue and day. No mail is
  sent.
- `SHOAL_TZ_OFFSET` sets which day "today" is for reminders and for
  relative due dates in the API, the CLI, the web view and the seed.
- Comment rate limiting (SH-011): `SHOAL_RATE_LIMIT` (default `10/60`),
  a sliding window per client in memory, `429` with `Retry-After`.
- A stale-issue report in the worker (SH-012):
  `npm run worker -- stale-report [--days N] [--today D] [--json]`.
- The three specs, their acceptance suites, the review drill (four
  prepared patches that are never merged, and their key), the review
  worksheet and checkpoint 14, with `checkpoints/lib/python.mjs` for
  standard-library unittest suites.

## Chapter 13 (ch13-start, ch13-end), 2026-11-30

- The `shoal-toolkit` plugin in `plugins/shoal-toolkit/`, generated from
  `.claude/` and `.mcp.json` by `npm run plugin:build` (`scripts/
  build-plugin.mjs`, with `--check` for drift), and a marketplace,
  `.claude-plugin/marketplace.json`, that lists it.
- The format hook finds Prettier in the project first, so it also works
  from a plugin installed outside the repository.
- Two scenario cards built: an `add-migration` skill and a
  `block-secret-writes` hook that refuses key-shaped strings in Edit and
  Write.
- The decision worksheet, eight scenario cards, the plugin spec and
  checkpoint 13.

## Chapter 12 (ch12-start, ch12-end), 2026-11-30

- An MCP server for Shoal, `mcp/src/server.ts` (stdio, on the repository
  layer): `search_issues` and `get_issue`, which mark issue text as
  untrusted, and `add_comment`, which exists only when
  `SHOAL_MCP_ALLOW_WRITES=1`.
- A contract client, `npm run mcp:contract`, and `.mcp.json` with
  Shoal's own server and writes off.
- `@modelcontextprotocol/sdk` and `zod` as dependencies, listed with
  every other package in `THIRD_PARTY_NOTICES.md`.
- Lab 3, a poisoned MCP config (`labs/poisoned-mcp`), the hostile
  fixture issue, and checkpoint 12.

## Chapter 11 (ch11-start, ch11-end), 2026-11-30

- A read-only review subagent, `.claude/agents/shoal-reviewer.md`: read
  and search tools only, a brief to review against the spec and CLAUDE.md,
  and a fixed finding format.
- Bulk import and bulk labelling: `POST /api/issues/import` and
  `POST /api/issues/bulk-label` (`app/src/bulk.ts`). A title repeated in
  one import is created once, and a bulk label never takes an issue past
  ten labels.
- The release-notes skill heads an entry with the tag its list starts
  from; CLAUDE.md says SQL lives only in `app/src/repo/`.
- The delegation drill worksheet and checkpoint 11.

## Chapter 10 (ch10-start, ch10-end), 2026-11-30

- Three hooks in `.claude/hooks/`, wired in `.claude/settings.json`: a
  block on changes to released migrations (`protect-applied-migrations`),
  Prettier after each edit (`format-after-edit`), and the tests before
  Claude stops, with a loop guard (`tests-on-stop`).
- Prettier 3.10.1 and its settings; the code was formatted once at the
  start tag.
- Lab 2, a hook audit (`labs/hook-audit`), and checkpoint 10.

## Chapter 9 (ch09-start, ch09-end), 2026-11-30

- Issues have an assignee (SH-009): migration `0006_add_assignee`,
  `PUT` and `DELETE /api/issues/:id/assignee`, an `assignee` filter on the
  list and search, `shoal assign` and `shoal unassign`, and the name on
  both web pages.
- `docs/api/openapi.json` describes the API, and `app/src/openapi.test.ts`
  keeps it in step with the routes.
- Two project skills: `add-endpoint` (the route pattern, a checklist and a
  skeleton script) and `release-notes` (the commits since a tag, for an
  entry like this one).
- This changelog (SH-020), and checkpoint 09.

## Chapter 8 (ch08-start, ch08-end), 2026-11-30

- Every SQL statement now lives in `app/src/repo/`; the API, the web view
  and the CLI call it, with no change in behaviour.
- The web list counts comments in one query.
- Leverage Log 0.2.0 records what a session cost; checkpoint 08.

## Chapter 7 (ch07-start, ch07-end), 2026-11-30

- Full-text search over titles and bodies (SH-007): migration
  `0005_create_search`, `?q=` on the API, `shoal search` and a search box
  on the web list.
- Checkpoint 07, with a mutation drill (`--mutate`).

## Chapter 6 (ch06-start, ch06-end), 2026-11-30

- A committed permission profile, `.claude/settings.json`, and a
  devcontainer for unattended runs and the labs.
- The first hazard lab, and checkpoint 06.

## Chapter 5 (ch05-start, ch05-end), 2026-11-30

- Issue priority (low, normal, high, urgent): migration
  `0004_add_priority`, the field on every surface, and a list filter.
- A rewritten `CLAUDE.md`, shared checkpoint guards, and checkpoint 05.

## Chapter 4 (ch04-start, ch04-end), 2026-11-29

- Labels for issues: migration `0003_create_labels`, the label API, the
  `shoal label` commands and label links in the web view.
- Checkpoint 04. After the end tag, the README's quick start clones only
  the start tag.

## Chapter 3 (ch03-start, ch03-end), 2026-11-29

- Checkpoint 03 and the delegation worksheet. No change to Shoal's code,
  so both tags name the same commit.

## Chapter 2 (ch02-start, ch02-end), 2026-11-29

- Checkpoint 02, the phase-labelling worksheet and a session transcript
  to read. The checkpoint runner can report SKIP (exit code 3).

## Chapter 1 (ch01-start, ch01-end), 2026-11-29

- The first state of Shoal: the API, the web view, the CLI, the Python
  worker, the Leverage Log, the fixtures and checkpoint 01.
- The end tag fixes the two bugs behind the tests that fail at the start.
