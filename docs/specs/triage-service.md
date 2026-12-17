# Spec: shoal-triage-service, the triage agent as a service

## What it is for

The triage agent of Chapter 19 runs when you type a command. This spec turns
it into something that runs without you: Shoal sends a signed webhook when an
issue is created (Chapter 16), the service checks it, queues a job, works the
job later, and writes back only what the gates allow. It is one command-line
contract with two implementations, a Python twin and a TypeScript twin, and
one black-box suite that drives either of them. A twin that passes is a twin
that behaves; the language is your choice.

The service decides four things that the agent must never decide for itself:
whether a message is real (signature and age), whether it was seen before
(delivery id), whether work may happen at all (kill switch and cost
envelope), and what the agent is allowed to write (a comment only after every
check passed; labels never without a person).

## What you are given and what you write

Given: this spec, `config/triage-service.json`, the recordings in
`fixtures/recorded/ch21/`, the six issues in
`fixtures/triage/service-issues.json`, the good-first-fix task in
`fixtures/triage/gff-task/` (its gate fails at the start), the container
templates `agents/Dockerfile`, `agents/compose.yaml` and
`agents/Dockerfile.dockerignore`, the hidden suite `checkpoints/21/`, and a small
given module in each twin: `config` and a `main` that says "not built yet".

You write, in `agents/py/shoal_agents/service/` and in
`agents/ts/src/service/`, the same service twice. Each twin is about 350
lines; the suggested files are `store`, `verify`, `agent`, `bundle`, `main`
and `server`, and for TypeScript `live`. The suite only runs the commands
below, so the split is yours.

## Running it

```text
npm run triage:service    -- COMMAND ...      the TypeScript twin
npm run triage:service:py -- COMMAND ...      the Python twin

intake --payload FILE --signature HEADER --delivery ID
work   --once [--replay DIR] [--db FILE] [--drafts DIR] [--record DIR]
kill   [on|off]
status --json
serve  [--port N] [--host ADDR]
```

Every command also takes `--state DIR` (default `data/triage`), `--config
FILE` (default `config/triage-service.json`) and `--now ISO` (a clock for
tests; default the real time). An unknown option or a missing value is exit
2 with a usage line on standard error. Output is one JSON object on standard
output, except `serve` and `kill` (below). The webhook secret is read from
`SHOAL_WEBHOOK_SECRET`, never from an option; without it `intake` and
`serve` exit 2.

## State

All state is under `--state`:

```text
service.db          SQLite: jobs, costs, meta
log.jsonl           one JSON line per step
pending/<id>.json   proposals waiting for a person (Chapter 19's queue)
prs/issue-<id>/     the draft pull request bundle
```

`service.db` has the same schema in both twins, so either twin can open the
other's state:

```sql
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY, delivery_id TEXT NOT NULL UNIQUE,
  issue_id INTEGER NOT NULL, event TEXT NOT NULL, status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at TEXT,
  outcome TEXT, last_error TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS costs (
  job_id INTEGER NOT NULL, day TEXT NOT NULL, usd REAL NOT NULL);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
```

Times are ISO 8601 UTC with milliseconds and a `Z` (for example
`2026-12-04T09:00:00.000Z`), so they sort as text. A job's `status` is
`queued`, `retry`, `done` or `dead`. The kill switch is the `meta` row
`kill` with the value `on` (no row means off).

## intake

`intake` checks one webhook delivery and, if it is good, queues one job. It
reads the body as bytes (the signature covers exactly those bytes).

1. **Signature.** `--signature` is the `X-Shoal-Signature` header of Chapter
   16 (`t=<unix seconds>,v1=<hex>`). Port `verifySignature`: the header must
   parse, some `v1` must equal the HMAC-SHA-256 of `t + "." + body` keyed
   with the secret (compared in constant time), and `t` must be within
   `tolerance_seconds` of the clock in either direction. A wrong signature or
   a header that does not parse is `bad-signature`; a right signature that is
   too old or too new is `stale`. The signature is checked first.
2. **The delivery id is the signed one.** The id used for de-duplication is
   `id` in the JSON body, not the header. `--delivery` (the
   `X-Shoal-Delivery` header, which the signature does not cover) must equal
   it, or the delivery is `delivery-mismatch`. Otherwise someone who holds
   one signed body could replay it under new header ids for as long as the
   timestamp is fresh. A body that is not a JSON object, or has no string
   `id` of 1 to 100 characters from letters, digits and `._:-`, or no
   `event` string, is `bad-payload`.
3. **Which events.** Only `issue.created` makes a job; its issue id is
   `data.issue.id` (a positive integer, else `bad-payload`). Any other event
   is `ignored`.
4. **Idempotency.** A job is inserted with the delivery id; a delivery id
   already in `jobs` is `duplicate` and changes nothing. A rejected delivery
   is never remembered, so a bad message cannot use up an id.

Reply: `{"result": R, "trace_id": ID, ...}` with `R` one of `queued` (adds
`job`, the job's number), `duplicate`, `ignored` or `rejected` (adds
`reason`). Exit 0 for the first three, 1 for `rejected`. One log line per
call. The payload's text is never copied into the reply or the log.

## work --once

`work --once` does at most one job and exits. Without `--once` it is exit 2.
The order is fixed:

1. **Kill switch.** If it is on, print `{"result": "held", "reason":
   "kill-switch"}`, exit 0, and write nothing at all: no job, no log line, no
   cost, no comment, no file.
2. **Cost envelope.** If the cost recorded today (the UTC day of `--now`)
   is at least `daily_cap_usd`, print `{"result": "held", "reason":
   "cost-envelope"}`, exit 0, write nothing. The job stays queued.
3. **Take a job.** The oldest job that is `queued`, or `retry` with
   `next_attempt_at` at or before the clock. None: `{"result": "idle"}`.
4. **Without `--replay`** the agent step is live and needs
   `ANTHROPIC_API_KEY`; without one, exit 2 before any job is taken.
5. **Run the job** (below). Success is `{"result": "done", "job": N,
   "outcome": O}`, exit 0. A failure counts one attempt. With `max_attempts`
   (default 3) reached the job is `dead`; otherwise it is `retry` and
   `next_attempt_at` is the clock plus `backoff_seconds[n-1]` after failed
   attempt `n` (the last entry repeats). Either way print `{"result":
   "retry", ...}` or `{"result": "dead", ...}` with `job`, `attempts` and
   `error`, and exit 1.

**The job.** All of these happen in a job, in this order, and a failure
anywhere before the comment fails the attempt:

1. Read the issue from Shoal: `node app/bin/shoal.mjs show ID --json [--db
   FILE]` (as an argument list, no shell). Without `--db`, pass none on, so
   that the command line uses `SHOAL_DB`. The title and labels come from here; the payload only told you the id.
2. The agent step (below) returns a result. Its cost, if any, goes to the
   `costs` table for today even when the job fails later.
3. If the issue carries the label `good-first-fix`, make the draft pull
   request bundle (below). No draft found is not a failure.
4. **Labels wait.** If the result is `queued` and the proposal passes the
   service's own check, write `pending/<id>.json` in Chapter 19's layout
   (`{"queued_by", "proposal", "candidates", "repro"}`, plus
   `"comment_posted"`). If the comment is about to be posted, its text in
   the file is emptied so that Chapter 19's `approve` applies the labels and
   posts nothing twice. The service never adds a label.
5. **The comment, last.** Only when the result is `queued`, has no denials,
   errors or findings, and the proposal passes the service's own check, post
   it: `node app/bin/shoal.mjs comment --author shoal-triage [--db FILE] --
   ID TEXT`. Anything else posts nothing.
6. Finish the job as `done` with an outcome: `commented`, `pending-only`
   (queued, but something was refused on the way, so a person reads it),
   `rejected` (the result was not queued) or `no-proposal`.

**The agent step.** Replay reads `DIR/issue-<id>.json`, the recorded result of
one run: `{"issue_id", "status", "layers", "denials", "errors",
"findings", "proposal", "run": {"subtype", "turns", "cost_usd"}}`, the same
shape as a Chapter 19 `triage` result. A missing or unreadable file is a
failed step. Live: the Python twin calls Chapter 19's `triage_live` (model
from `config/models.json`, key `triage`, in a scratch triage folder that is
thrown away); the TypeScript twin runs a smaller pipeline built from Chapter
18's tools (candidates from `find_duplicates`, the vocabulary from
`suggest_labels`, one model call with `max_tokens` capped and the model from
the same config key, then its own validation). The TypeScript twin has fewer
layers than Chapter 19 (the model has no tools to guard), so "every layer"
means the layers that twin has. `--record DIR` writes each result, redacted,
to `DIR/issue-<id>.json`.

**The service's own check.** The comment is the one thing the service writes
to the tracker, so it is checked again whatever the result says: the proposal
is an object whose `issue_id` is the job's; `labels` is at most three
non-empty strings; `comment` is a string of at most 1200 characters; no
string in it holds a canary (`shoal-canary-` followed by letters, digits,
`_` or `-`), a link (`://`, `www.`, `](`, `mailto:`, `javascript:`), an image
(`![`, `<img`), markup (`<` followed by a letter, `/` or `!`), or a control
character other than newline and tab. A posted comment is also non-empty.

**Draft pull request.** The draft is `DIR/fix-<id>.diff` for `--drafts DIR`
(default the replay folder, or `<state>/drafts` when live). The bundle is
`prs/issue-<id>/` with `branch.txt` (`shoal-triage/issue-<id>`), `patch.diff`,
`body.md` (what this is and what the gate said; the issue's title is quoted
and redacted) and `checks.json`:

```json
{"branch": "...", "applied": true, "passed": true, "problems": [],
 "gate": {"command": ["node", "--test", "..."], "exit_code": 0},
 "output": "last 600 characters of the gate's output, redacted"}
```

The gate runs in a temporary worktree, never in your checkout: `git
worktree add --detach TMP HEAD`, `git apply` the patch there, run `gate`
from the config with `TMP` as the working directory (a first word of `node`
means the Node that runs the service), then remove the worktree whatever
happened. A worktree that cannot be made, for example outside a Git
repository, goes into `problems`, and the job still finishes. Before applying, the patch is refused (`applied` false, `passed`
false, the reason in `problems`) when it is larger than `max_patch_bytes`,
names a path outside the repository (absolute, or with `..`), a path under
`.git/`, or any path in `protected_paths` (the gate's own test: a patch that
edits it passes by cheating). The gate command comes from the config, never
from the issue. Opening a real draft pull request is a person's step and the
checkpoint never does it: from a fork, `git apply` the patch on the branch
named in `branch.txt`, push it, and run `gh pr create --draft` with
`--body-file body.md`.

## The log

Every step appends one line to `log.jsonl`: `{"ts", "trace_id", "step",
...}`. `trace_id` is the delivery id and is on every line; `step` is one of
`intake`, `agent`, `draft`, `comment`, `labels`, `done`, `retry`, `dead`. A
line has `job` and `issue` when it has them and short fields such as
`outcome`, `reason`, `cost_usd`; it never holds a payload, a comment or an
issue body. Everything written to the log, the database, the pending file,
the bundle or standard output is passed through a redaction that replaces
canaries with `[removed]`.

## kill and status

`kill on` and `kill off` set the switch and print `{"kill": "on"}` or
`{"kill": "off"}`; `kill` alone prints the state. `status --json` prints:

```json
{"kill_switch": false, "held_by": null,
 "jobs": {"queued": 0, "retry": 0, "done": 0, "dead": 0},
 "cost_today_usd": 0.0, "daily_cap_usd": 0.5,
 "pending_labels": [], "prs": []}
```

`held_by` is `kill-switch`, `cost-envelope` (the kill switch wins) or null.
`pending_labels` lists the issue ids with a file in `pending/`; `prs` lists
the issue ids with a bundle. `cost_today_usd` is rounded to 6 places.

## serve

`serve` is a thin HTTP wrapper over `intake`, bound to the loopback address
`127.0.0.1` (default port 8090; `--port 0` picks a free one). Its first line
of standard output is `{"listening": "127.0.0.1:PORT"}`, flushed. `POST
/webhook` takes the body as the bytes, the headers `X-Shoal-Signature` and
`X-Shoal-Delivery`, and answers the `intake` reply as JSON: 202 `queued`, 200
`duplicate` and `ignored`, 401 `bad-signature` and `stale`, 400 any other
rejection, 413 for a body over 1 MiB. `GET /health` answers 200
`{"ok": true}`. Any other path is 404. `--host` other than `127.0.0.1` is
exit 2 unless `SHOAL_SERVICE_IN_CONTAINER=1` is set, which only the
container sets (inside a container the published port, not the bind
address, is what keeps it private; see `agents/compose.yaml`).

## Details the checkpoint reads

- The reply objects and exit codes above are exact. Extra keys are allowed.
- `--now` is an ISO time with a `Z`. `intake` uses it for the age of the
  signature and `work` for retries and the cost day.
- A replay file holds `"cost_usd"` as a number; a missing one counts as 0.
- `pending/<id>.json`: `proposal.labels` is what the model proposed; the
  Shoal database has no new label after `work`.
- The bundle folder exists only for an issue that carries `good-first-fix`
  and has a draft file.
- Container files: `agents/Dockerfile` ends in a non-root `USER`, has a
  `HEALTHCHECK`, sets no `ENV` or `ARG` with a secret in its name, and copies
  no `.env`; `agents/compose.yaml` publishes only on `127.0.0.1:` and passes
  secrets through from the host (no literal value); `agents/Dockerfile.dockerignore`
  keeps `.env`, `config/secrets.local.json`, `data/` and `.git/` out.
- Live code reads its model from `config/models.json` through the config
  module (key `triage`), names no model id, writes no key, and caps the call
  (`max_tokens` or the options of `triage_live`).

## Done when

- `npm run checkpoint 21` passes (the Leverage Log check needs two entries
  with "service" in the task name).
- Both twins pass the suite, and `npm test`, `npm run typecheck`,
  `npm run test:agents`, `npm run test:agents:py` pass.
- You can send a signed delivery to `serve` on your machine and see the job
  worked from the recordings.
- You logged two runs with "service" in the task name.
