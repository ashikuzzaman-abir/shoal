# Shoal

Shoal is a small issue tracker. It is the running example of the book
*Become The 100x Developer with Claude Code and AI Agents*, and every chapter
that builds on it starts from a tag in this repository. Shoal has four
surfaces over one SQLite file: an HTTP JSON API, a server-rendered web view,
a `shoal` command-line client, and a Python reporting worker that exports CSV
and weekly metrics. The repository also holds the Leverage Log, a small
standard-library Python tool for timing your own work.

## Requirements

- Node.js 22.12 or newer, with npm
- Python 3.9 or newer (for the worker, the Leverage Log and their tests);
  3.10 or newer for the Python agents in `agents/py`
- Git
- Google Chrome, optional, only for `npm run smoke`

Shoal runs on Windows, macOS and Linux. The commands below use no
shell-specific syntax, so they work the same way in PowerShell, Git Bash,
Terminal and a Linux shell.

## Quick start

```text
git clone --branch ch01-start --single-branch https://github.com/ashikuzzaman-abir/shoal.git shoal
cd shoal
git remote remove origin
npm install
npm test
```

Clone only the tag you are starting from, then remove the remote. A plain
clone also fetches every later tag, and each `chNN-end` tag holds that
chapter's finished code; with the remote in place, that code is one
`git fetch` away from you and from the agent you are measuring. Each
chapter's exercise says how to add the remote back when you want the
solution. Git prints a note about a detached HEAD after the clone; that is
expected, because a tag is a fixed point, not a branch.

At `ch01-start`, `npm test` reports exactly two failing tests. Chapter 1
explains why. The `main` branch holds the latest state of the project.

## Install the Leverage Log

The Leverage Log lives in `tools/leverage-log/`. Install it from the repo root:

```text
python -m pip install --user ./tools/leverage-log
leverage --help
```

If you use pipx, `pipx install ./tools/leverage-log` also works.

From `ch08-start` the Leverage Log is version 0.2.0, which records what a
session cost (`leverage cost import` and `leverage cost set`, and the cost
flags of `leverage stop`). From `ch24-start` it is version 0.3.0, which adds
`leverage annotate` and `leverage build-report`. If you installed an earlier
version, run the install command again; `leverage --version` shows which one
you have.

If you do not want to install anything, run it directly:

```text
python tools/leverage-log/leverage.py --help
npm run leverage -- --help
```

**On Windows**, `pip install --user` puts `leverage.exe` in a `Scripts` folder
that is often not on PATH, and pip prints a warning when that happens. Either
add that folder to PATH, or run the tool as a module, which always works:

```text
python -m leverage_log --help
```

Log entries are kept in `~/.leverage/log.jsonl` (on Windows,
`%USERPROFILE%\.leverage\log.jsonl`), never inside a repository. Set
`LEVERAGE_DIR` to use another folder, and run `leverage path` to see the file
that is in use.

## Running Shoal

```text
npm run seed                 load fixtures/issues.json into data/shoal.db
npm run seed -- --reset      replace everything with the fixtures again
npm run dev                  start the server, then open http://127.0.0.1:3000
npm run cli -- list          list issues in the terminal
npm run cli -- --help        show every CLI command
npm run cli -- reminders     list the open issues due today or earlier
npm run cli -- webhooks list list the registered webhooks, secrets masked
npm run worker -- weekly-metrics
npm run worker -- stale-report
npm run agent:explain -- 12  explain issue 12 (Chapter 17; replay, `--live` is opt-in)
npm run agent:ab             replay the tool-description A/B (Chapter 18)
npm run mcp:client:py -- tools  list the MCP server's tools from Python (Chapter 18)
npm run triage -- run 63     triage issue 63 from a recording (Chapter 19; `--live` is opt-in)
npm run evals -- run --variant baseline  grade the recorded triage runs (Chapter 20; `--live` is opt-in)
npm run triage:service -- status --json  the triage service, TypeScript twin (Chapter 21; `triage:service:py` is the Python twin)
```

`npm run dev` keeps running until you press Ctrl+C. The server listens on
`127.0.0.1:3000` by default. Set `PORT` or `HOST` to change that.

`SHOAL_TZ_OFFSET`, for example `+06:00`, sets which day "today" is for due
dates and reminders; the default is UTC. `shoal reminders send --outbox DIR`
writes each person's reminders as a text file in DIR (no mail is sent), once
per issue and day. `--overdue` keeps only the issues due before the day, not
on it.

`SHOAL_RATE_LIMIT` limits how many comments one client may post through the
API: `10/60` (the default) is ten in any sixty seconds, and `off` turns the
limit off. A client is named by the `X-Shoal-Client` header, else its
address.

The database defaults to `data/shoal.db`. Set `SHOAL_DB` or pass `--db` to use
another file. Migrations run automatically whenever the server, the CLI or the
seed command opens the database.

## Tests and checks

| Command | What it runs | Needs |
|---|---|---|
| `npm test` | Vitest unit and integration tests | Node only |
| `npm run typecheck` | TypeScript type check, no output files | Node only |
| `npm run smoke` | One browser test against the installed Chrome | Chrome (skips if absent) |
| `npm run test:checkpoints` | Unit tests for the checkpoint scripts' own logic | Node only |
| `npm run test:labs` | Unit tests for the hazard labs' checks (no payload runs) | Node only |
| `npm run test:worker` | Python worker tests (pytest) | Python and pytest |
| `npm run test:leverage` | Leverage Log tests (unittest) | Python |
| `npm run mcp:contract` | The MCP server's contract client (Chapter 12) | Node only |
| `npm run plugin:build` | Generates the `shoal-toolkit` plugin from `.claude/` (Chapter 13); `-- --check` reports drift | Node only |
| `npm run audit` | The nightly audit (Chapter 15): one headless Claude Code run, report in `audit/reports/`; `-- --print-command` and `-- --replay FILE` need no key | Node, Claude Code and an API key (not for the two test options) |
| `npm run loop` | The unattended backlog loop (Chapter 16): low-tier tasks on `loop/*` branches, gated by the typecheck and tests; refuses outside the devcontainer except `-- --dry-run` and `-- --print-config` | Node, git, and Claude Code with an API key (not for the two test options) |
| `npm run agent:explain` | `shoal-explain` in TypeScript (Chapter 17): replays a recorded run by default; `-- --live` calls the model | Node; `--live` also needs `npm ci --prefix agents/ts --omit=optional` and an API key |
| `npm run agent:explain:py` | The same agent in Python (`agents/py`) | Python; `--live` also needs `python -m pip install ./agents/py[live]` and an API key |
| `npm run agent:ab` | The description A/B of the triage tools (Chapter 18): replays sixteen recorded turns and prints both rates with n, no verdict; `-- --live --record DIR` runs them again | Node; `--live` also needs the SDK, `SHOAL_CLAUDE_BIN` and an API key |
| `npm run mcp:client:py` | A Python client for the Chapter 12 MCP server (Chapter 18): `-- tools`, `-- search WORDS`, `-- get ID` | Python 3.10 or newer and `python -m pip install ./agents/py[mcp]`, plus Node |
| `npm run triage` | The triage agent (Chapter 19, Python): `-- run ID` replays a recording and queues a proposal, `-- pending` lists the queue, `-- approve ID` applies one through the CLI; `-- run ID --live` calls the model | Python; `--live` also needs `python -m pip install ./agents/py[live]` and an API key |
| `npm run triage:service` | The triage agent as a service (Chapter 21, TypeScript twin; `triage:service:py` is the Python twin): `-- intake` checks one signed webhook delivery and queues a job, `-- work --once --replay fixtures/recorded/ch21` works it, `-- kill on`, `-- status --json`, `-- serve` on the loopback address | Node (Python for the twin); without `--replay` a job is worked live and needs an API key |
| `npm run evals` | The eval harness for the triage agent (Chapter 20, Python): `-- run --variant NAME` writes a report from recordings, `-- compare A B` lists the flips, `-- gate --baseline A --candidate B` exits 1 on a regression or a cost over the cap; `-- run ... --live` calls the model and the judge | Python; `--live` also needs `python -m pip install ./agents/py[live]` and an API key |
| `npm run test:agents` | The TypeScript agent's unit tests (Chapter 17) | Node only |
| `npm run test:agents:py` | The Python agent's unit tests (unittest) | Python |
| `npm run typecheck:agents` | Type-checks `agents/ts`; `live.ts` only when the SDK is installed | Node only |
| `npm run test:all` | Typecheck, `npm test`, checkpoint, lab, agent, worker and Leverage Log tests | Node, Python and pytest |

The worker tests need pytest, which `npm install` does not provide. Install
it once with `python -m pip install --user -r worker/requirements-dev.txt`.

`npm test` never starts a server, opens a browser or uses the network. The
smoke test never downloads a browser; it uses the Chrome already installed on
your machine and skips cleanly if there is none.

## Checkpoints and tags

Every chapter has two tags, `chNN-start` and `chNN-end`. The start tag is the
state a reader begins from, and the end tag is the state after the chapter's
work. Check out a tag with `git checkout chNN-start`. When a chapter does not
change Shoal itself, both tags name the same commit.

Each chapter also has a checkpoint: a script that tests the behaviour the
chapter asks for, not the exact code you wrote.

```text
npm run checkpoint 01
```

It prints one PASS or FAIL line per check and exits with 0 only if every check
passes. A checkpoint can also print SKIP for something the book has not
supplied yet. It then exits with 3, which means "not available yet", and
counts as neither a pass nor your mistake. Some checkpoints accept flags, which
go after `--`, for example `npm run checkpoint 07 -- --mutate`.

A checkpoint that reads your Leverage Log or a worksheet cannot pass from the
repository alone. `npm run verify:end NN` runs checkpoint NN with sample log
entries in a temporary folder (your own log is never touched) and, where the
chapter has one, the reference worksheet in `checkpoints/NN/sample/`. It is
how the end tags are checked; it is not a way to finish an exercise.

## Hazard labs

Some chapters come with a lab in `labs/<name>/`: a deliberately hostile
project whose payloads only handle fake canary values and write to the
lab's own `outbox/`. `npm run lab <name>` runs a lab's checks, and refuses
to start unless `SHOAL_DEVCONTAINER=1`, which only Shoal's devcontainer sets.
Each lab's `README.md` says what it contains and how to work through it.
Lab 5 (`labs/poisoned-fork/`) has `fork/` where the others have `project/`:
`npm run lab poisoned-fork -- --reset` copies it to `work/` and adds a
threat-model template.

The team kit (`team-kit/`, from `ch23-start`) is Markdown and JSON: a
contributing guide for working with agents, a managed-settings example, an
agent pull request template, a review policy, a pilot plan, a measurement
plan, data-handling questions and a 90-minute workshop script. At the start
tag the files carry `[FILL: ...]` slots; `npm run checkpoint 23` checks the
kit once you have filled them in.

## Working on the code

- The migrations rule: files in `migrations/applied/` are released. Never edit,
  rename or delete one. New migrations go in `migrations/` with the next
  number. At startup, the migrator compares a checksum of each applied file
  and stops with an error if one has changed.
- TypeScript code uses relative imports with the `.ts` extension. Python code
  uses only the standard library, plus pytest for the worker tests (the agents' `live` extra is the exception).

## Layout

| Path | Contents |
|---|---|
| `app/src/` | Server, API routes, web view, CLI and Vitest tests |
| `app/bin/shoal.mjs` | The `shoal` command after `npm link` |
| `app/smoke/` | The Playwright smoke test |
| `worker/` | Python reporting worker (CSV export, weekly metrics, stale-issue report) |
| `tools/leverage-log/` | The Leverage Log |
| `migrations/applied/` | Released migrations, never edited |
| `migrations/` | New, unreleased migrations |
| `fixtures/issues.json` | Seed data: about sixty issues about Shoal itself |
| `fixtures/hostile/` | Hostile test data, such as an issue whose body carries instructions |
| `fixtures/recorded/` | Recorded and scripted model output, one folder per chapter; each file's `.meta.json` says which |
| `docs/specs/` | Written specs that chapters hand to the agent |
| `docs/scenarios/` | Scenario cards for the decision exercises |
| `review-drill/` | Chapter 14's review drill: four pull requests prepared as patches, never merged |
| `audit/` | Chapter 15's nightly audit: its prompt, the answer and report schemas; reports go in `audit/reports/` (ignored) |
| `config/models.json` | The one file that names a model (Chapter 15) |
| `agents/` | `shoal-explain` and the agents after it (Chapter 17 on): `ts/` and `py/` are twins, `schemas/` is shared; only `live` in each imports the Agent SDK |
| `docs/progress/` | Progress files for work that spans sessions (Chapter 16; format in `docs/specs/long-run.md`) |
| `loop/` | The backlog loop's worktrees, report and `STOP` file (Chapter 16); ignored by git |
| `docs/api/openapi.json` | The API description, written by hand; `app/src/openapi.test.ts` keeps it in step with the routes |
| `checkpoints/` | Chapter checkpoints, run with `npm run checkpoint` |
| `transcripts/` | Session transcripts that chapters ask you to read |
| `mcp/` | Shoal's MCP server (`mcp/src/server.ts`) and its contract client |
| `.mcp.json` | Starts Shoal's MCP server in Claude Code; writes stay off |
| `plugins/shoal-toolkit/` | The `shoal-toolkit` plugin, generated from `.claude/` by `npm run plugin:build`; never edit it by hand |
| `.claude-plugin/marketplace.json` | The marketplace that lists the plugin, generated with it |
| `.claude/settings.json` | The committed Claude Code permission profile |
| `.claude/skills/` | Project skills: `add-endpoint`, `release-notes` and `add-migration` |
| `.claude/agents/` | Subagents: `shoal-reviewer`, a read-only reviewer |
| `.claude/hooks/` | Hooks: block edits to released migrations, block key-shaped strings in a write, format after each edit, run the tests before Claude stops |
| `.prettierrc.json` | Prettier settings for the code; `.prettierignore` lists what it leaves alone |
| `.devcontainer/` | The devcontainer for unattended runs and the labs |
| `labs/` | Hazard labs, run inside the devcontainer with `npm run lab` |
| `worksheets/` | Templates for a chapter's checkpoint; fill in a copy in `worksheets/local/`, which Git ignores |
| `scripts/` | Cross-platform helpers used by the npm scripts |
| `data/` | Default location of `shoal.db` (ignored by git) |
| `BACKLOG.md` | Practice tasks, each tagged by chapter, difficulty and risk |
| `CHANGELOG.md` | What changed at each chapter's tags, newest first |
| `CLAUDE.md` | Instructions for Claude Code working in this repository |

## About the fake secrets

`.env` and `config/secrets.local.json` are tracked in git so the book can
refer to them. Their values are fake canary strings, used by the book's
security chapters to show what a leak looks like. Nothing in Shoal reads
them. Never put real secrets in either file, and never commit a real
credential to this repository.

## Licence

Shoal is released under the MIT licence. See `LICENSE`. The packages it
installs, and their licences, are listed in `THIRD_PARTY_NOTICES.md`.
Copyright (c) 2026 Ashikuzzaman Abir.
