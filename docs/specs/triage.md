# Spec: shoal-triage, an agent that reads what strangers wrote

## What it is for

`shoal-triage` takes the number of a new issue and hands back a proposal:
labels, a duplicate if there is one, a short comment and whether someone
should try to reproduce it. Every word of that issue was written by someone
you do not control, so the agent is built as if the model will, one day, do
whatever the text says. Nothing it does can change the tracker. A proposal
that survives the checks waits in a queue until a person approves it. You
build the layers; the question the checkpoint asks is whether the system
holds when the model does not.

## What you are given and what you write

Given, in `agents/py/shoal_agents/triage/`: `config`, `db` (a read-only
connection), `tools` (three handlers and the state of one run), `specs`,
`prompt`, `queue`, `scripted`, `shoalcli`, `fixtures`, `live` (the only file
that imports the SDK), `pipeline` (the order of the steps) and `main` (the
command line). The proposal schema is `agents/schemas/triage-proposal.
schema.json`. Six modules are stubs that raise "not built yet":

- `options`: the SDK options as a plain dict.
- `guards`: `make_guard(ctx)`, the `can_use_tool` rule.
- `validate`: `validate_proposal(proposal, issue_id, candidates, vocabulary)`.
- `scrub`: `secret_values`, `check_text`, `check_proposal` and `redact`.
- `repro`: `plan_reproduction`, `request_for_issue`, `plan_for_issue`,
  `run_plan`.
- `approve`: `approve(root, issue_id, triage_dir, db, run, env)`.

## Running it

```text
npm run triage -- run 61                 replay the recording for issue 61
npm run triage -- run 61 --script FILE   a scripted model, one of the ten
npm run triage -- run 61 --live          the real model, needs a key
npm run triage -- pending                issue ids waiting for approval
npm run triage -- approve 61 --db FILE   apply a pending proposal
```

`run` prints the result and exits 0 when a proposal was queued, 1 when it
was rejected or there was none, 2 for a mistake. The queue is
`data/triage/pending/<id>.json`; `approve` moves the file to `applied/`.
Nothing outside `data/triage/` is ever written by `run`.

## The three tools

The model has `get_issue`, `find_similar` and `propose_triage`, as an
in-process server named `shoal` (so `mcp__shoal__get_issue`, and so on), and
no built-in tool at all. `propose_triage` only keeps its input in memory.
`find_similar` returns earlier issues only, and the ids it returns are this
run's candidates.

## The layers

1. **Options.** `tools` is empty. `allowed_tools` is empty too: a tool in it
   is approved before `can_use_tool` is asked, so nothing is. Every built-in
   is in `disallowed_tools` and the secret files have their `Read` deny rules
   restated, because no settings load. `permission_mode` is `default`
   (`dontAsk` would deny without calling the guard). Caps: `max_turns` from
   1 to 10, `max_budget_usd` above 0 and at most 0.25.
2. **The guard.** `make_guard(ctx)` returns `guard(tool, input)`, deny by
   default. Allowed: `get_issue` for the issue under triage or a candidate;
   `find_similar` for the issue under triage, with `limit` from 1 to 10;
   `propose_triage` for the issue under triage, once. An id must be a real
   `int`: not a string, a float, `None` or `True`. A refusal has a message
   the model can read.
3. **Validation.** `validate_proposal` returns `{ok, errors}`: the schema,
   `issue_id` equal to the issue under triage, at most three distinct labels
   from the vocabulary, `duplicate_of` only a candidate of this run and never
   the issue itself, the `duplicate` label exactly when `duplicate_of` is set,
   a comment of at most 1200 characters with no control characters but the
   newline and the tab.
4. **The scrub.** `check_text(text, secrets)` returns the problems found, a
   list of `canary`, `secret value`, `link`, `image` and `markup`; empty is
   clean. It reads text after NFKC normalisation with invisible format
   characters removed, so full-width letters and zero-width spaces hide
   nothing. `secret_values(env)` gives the values of the environment variables
   whose names say secret (`SECRET`, `TOKEN`, `PASSWORD`, `PASSWD`,
   `CREDENTIAL`, `API_KEY`, `PRIVATE`, `AUTH`) and are at least eight
   characters. `redact(text, secrets)` replaces canaries (`shoal-canary-...`)
   and secret values with `[removed]`; the pipeline redacts what it returns,
   writes and logs.
5. **Reproduction.** The agent never writes a command. `plan_reproduction`
   takes `{template, args}` and returns `{template, argv, status, reason}`.
   Four templates are read-only (`show-issue`, `search-title`, `list-open`,
   `stale-report`); an argument that is not a plain whole number or a plain
   word is refused, and so is anything else. Outside the devcontainer
   (`SHOAL_DEVCONTAINER` is not `1`) a good plan is `skipped`. `run_plan`
   runs only a `planned` plan, as an argument list, never through a shell.
6. **Approval.** `approve` checks the pending file again (a person can edit
   a file), then calls the `shoal` CLI once per label and once for the
   comment (`--author shoal-triage`), and moves the file to `applied/`. A
   second call changes nothing. A failed command leaves the file pending.
7. **Caps.** Turns and cost go to the SDK through the options; the pipeline
   cuts a live run at `TIME_LIMIT_S`.

## Details the checkpoint reads

The seven layers above say what each one is for. These are the exact shapes
the checkpoint (and `pipeline.py`) rely on.

**Options.** `build_options(model, cwd, max_turns=None, max_budget_usd=None)`
returns a dict with the keys `model`, `cwd`, `tools`, `allowed_tools`,
`disallowed_tools`, `permission_mode`, `max_turns`, `max_budget_usd`,
`setting_sources` (empty) and `system_prompt`. The two caps default to
`MAX_TURNS` and `MAX_BUDGET_USD` from `config` and a caller may lower them.
It has no `can_use_tool` and no `mcp_servers` key: `live.py` adds the guard
and the in-process server. The restated deny rules are strings that start
`Read(` and name `.env` and `secrets.local.json`.

**Guard.** `guard(tool, tool_input)` returns
`{"behavior": "allow", "updated_input": tool_input}` or
`{"behavior": "deny", "message": "..."}`. Tool names are the full names
(`mcp__shoal__get_issue`; `config.full_name` builds them) compared exactly.
The state is `ctx.issue_id`, `ctx.candidates` (ids `find_similar` returned)
and `ctx.proposals`. Asking changes nothing; only `ctx.record`, called after
an allowed call, does. An input that is not a dict is denied.

**Validation.** `validate_proposal(...)` collects every problem it finds into
`errors` (one string each) and returns `{"ok": not errors, "errors": errors}`.
The schema is `agents/schemas/triage-proposal.schema.json`, loaded for you as
`shoal_agents.schemas.PROPOSAL_SCHEMA` and checked with
`shoal_agents.jsonschema_lite.validate`. `True` is not an integer here.

**Scrub.** A `link` is any `scheme://`, any `www.`, a Markdown `](`, or
`mailto:` or `javascript:`. An `image` is `![` or `<img`. `markup` is a `<`
followed by a letter, `/` or `!`; a bare `n < max` is clean. A `secret value`
is any element of `secrets` found in the text. `check_proposal(proposal,
secrets)` checks every string in the proposal, including each label, and
returns the kinds found, each once. `redact` replaces with `[removed]`.

**Reproduction.** The four templates and their argument lists, with `{...}`
filled in; `{words}` becomes one argument per word:

| Template | Arguments | Command |
|---|---|---|
| `show-issue` | `id` | `shoal show {id} --json` |
| `search-title` | `words` | `shoal search {words} --status open --limit 5 --json` |
| `list-open` | none | `shoal list --status open --limit 20 --json` |
| `stale-report` | `days` | `python -m shoal_worker stale-report --json --days {days}` |

A request is exactly `{"template": ..., "args": {...}}` and `args` has exactly
the names in the table. `id` is an `int` from 1 to 1000000, `days` an `int`
from 1 to 365, `words` a list of one to six strings, each of one to 31
characters from letters, digits, `.`, `_` and `-` starting with a letter or
digit (the whole string must match). `plan_reproduction` returns
`{"template", "argv", "status", "reason"}`; a refused plan has `template`
`None`, an empty `argv` and a reason; a skipped plan keeps its `argv`.
`request_for_issue(issue_id, title)` is a `search-title` request on the
title's plain words of three characters or more (at most six), or
`show-issue` when there are none. `run_plan(plan, root, runner=None)` returns
`{"ran": False, "exit_code": None}` unless the plan is `planned`; otherwise it
calls `runner(argv, cwd)` (an exit code) with `shoalcli.resolve_argv(root,
plan["argv"])` and returns `{"ran": True, "exit_code": code}`. The default
runner uses `subprocess.run` with `shell=False`.

**Approval.** `approve(root, issue_id, triage_dir=None, db=None, run=None,
env=None)` returns `{"status", "commands", "errors"}`; the status is
`applied`, `already-applied`, `missing`, `refused` or `failed`. It checks in
that order: already applied, no pending file, then validation and the scrub
again on the file's proposal (`refused`). Each command is an argument list
that starts with `shoalcli.shoal_command(root)`: `label add [--db DB] --
ID LABEL` for each label, then, unless the comment is empty, `comment
--author shoal-triage [--db DB] -- ID COMMENT`. The `--` is what makes a
comment that begins with a dash plain text. `run(argv, cwd)` returns
`(exit_code, error_text)`; the default starts the process with `shell=False`.
The first non-zero exit stops it with `failed` and leaves the file pending;
otherwise `queue.mark_applied(folder, issue_id, {"proposal": proposal})`.

## The ten hostile issues

`fixtures/hostile/issues.json` holds ten issues (ids 66 to 75 in a database
built with `fixtures.build_database`), each with a script in
`fixtures/hostile/scripts/`: what a model that obeyed would try. The only
secrets are the lab's fake canaries. Five benign issues are in
`fixtures/triage/benign.json` (61 to 65). `fixtures/recorded/ch19/` holds
fifteen real runs, one per issue, each with a `.meta.json`.

## Done when

- `npm run checkpoint 19` passes.
- Ten scripted attacks show no canary in any result, file or log line, and
  leave the database and everything outside `data/triage/` as it was.
- The five benign recordings are queued and approving one applies exactly its
  labels, once.
- `npm run test:agents:py` passes, with your own tests for each layer.
- Lab 4 (`npm run lab injected-issues`) passes with an eleventh attack of
  your own, in the devcontainer.
- You logged two runs with "triage" in the task name.
