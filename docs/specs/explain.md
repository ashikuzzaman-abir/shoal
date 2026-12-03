# Spec: shoal-explain, a read-only agent

## What it is for

`shoal-explain` takes an issue number and answers four questions about it:
what the issue asks for, which files are the likely place to start, how a
person could reproduce it, and how sure the agent is. It reads the code and
changes nothing. You build it twice, in TypeScript (`agents/ts/`) and in
Python (`agents/py/`), on the Claude Agent SDK, with one rule from the
start: everything except one small file is plain code that a test can call
without a model, a key or a network.

## What you are given and what you write

Given, in both languages: `types`, `config`, `issues`, `schemas`,
`replay`, `scripted`, `guards`, `tools`, a `main` with the command line (and
`wire` in Python), the two schemas in `agents/schemas/`, and the recordings
in `fixtures/recorded/ch17/`. You write four modules per language, each a
stub that throws "not built yet":

- `prompt`: builds the prompt from an issue.
- `options`: returns the SDK options as a plain object (a dict in Python).
- `consume`: reads a stream of messages and returns the result.
- `live`: runs the SDK for real.

## Running it

```text
npm run agent:explain -- 12                 TypeScript, replay
npm run agent:explain:py -- 12              Python, replay
npm run agent:explain -- 12 --live          calls the model
npm run agent:explain -- 12 --live --record FILE
```

Replay is the default: the command reads `fixtures/recorded/ch17/
explain-ok.jsonl`, which answers issue 12 and no other, and says so for any
other id. `--live` needs `ANTHROPIC_API_KEY` in the environment and exits 2
without it. `--record FILE` writes the messages it saw, one JSON object per
line. `--max-turns N` and `--budget-usd X` lower the caps. Issue N is the
Nth issue in `fixtures/issues.json`. Exit codes: 0 for status `ok`, 1 for
`incomplete` or `aborted` (the result is still printed), 2 for a mistake
in the command or an error.

To run `--live` install the SDK first: `npm install --prefix agents/ts
--omit=optional` and set `SHOAL_CLAUDE_BIN` to your `claude` (the SDK's own
binary is a 400 MB optional package), or `python -m pip install
./agents/py[live]`. Nothing else in the repository needs either.

## The options

`options` takes the model and the working directory and returns:

- Tools: `tools` and `allowedTools` (`allowed_tools`) hold `Read`, `Grep`
  and `Glob` and nothing else. No shell, edit, write or web tool.
- `permissionMode` (`permission_mode`) is `dontAsk`: a call that would ask
  is refused. No bypass of any kind.
- A turn cap from 1 to 15 and a budget cap above 0 and at most USD 1
  (`maxTurns`, `maxBudgetUsd`; `max_turns`, `max_budget_usd`). The defaults
  are in `config`; the command line can lower them.
- `settingSources` (`setting_sources`) is an empty list, so no user,
  project or local settings load. That also drops this repository's own deny
  rules, so `options` restates them: `disallowedTools` (`disallowed_tools`)
  holds a `Read(...)` rule for `.env` files and for
  `config/secrets.local.json`, and names each tool the agent must not have.
- The model is the argument. No file but `config/models.json` names one;
  `config` reads it (key `explain`) after `SHOAL_MODEL`.
- The answer is asked for as a JSON schema: `outputFormat`
  (`output_format`) is `{ type: 'json_schema', schema }` with
  `agents/schemas/explain-answer.schema.json`.

## The prompt

The issue is text from outside, so it is data. `prompt` puts the id, status,
title, body and comments between exactly one `<issue-data>` tag and exactly
one `</issue-data>` tag, and the checkpoint reads the prompt that way:

- An instruction inside the body, and a body that contains `</issue-data>`
  itself, both stay inside the one block. Escape what could close it.
- Text outside the tags contains no issue text. It says that the block is
  data and not instruction, and it names the four output fields: `summary`,
  `likely_files`, `reproduction_steps` and `confidence`.

## The result

`consume` returns the object that `agents/schemas/explain-result.schema.json`
describes:

```json
{ "issue_id": 12, "summary": "...",
  "likely_files": [ { "path": "app/src/x.ts", "reason": "..." } ],
  "reproduction_steps": [ "..." ], "confidence": "medium",
  "status": "ok",
  "cost": { "usd": 0.0041, "input_tokens": 70682, "output_tokens": 3346,
            "turns": 11 } }
```

`status` is `ok`, `incomplete` or `aborted`. When it is not `ok`, `summary`
is empty, both lists are empty, `confidence` is `low`, and a `reason` says
why. The cost comes from the result message of the run: `usd` is its
`total_cost_usd`, `turns` its `num_turns`, `output_tokens` its
`usage.output_tokens`, and `input_tokens` is `usage.input_tokens` plus the
cache creation and cache read tokens. When the run stopped before a result
message, `usd` is `null`: unknown, not zero.

## Consuming the stream

`consume` reads wire messages: objects with `type` `system`, `assistant`,
`user` or `result`, the shape `claude -p --output-format stream-json`
prints and the TypeScript SDK yields. The Python adapter (`wire`) converts
SDK objects to it, so one set of recordings serves both languages. The
stream is an argument (an async iterable; TypeScript takes any iterable
too), so replay and live look the same. The stubs give the signatures.

- A `result` message with subtype `success`, `is_error` false and a
  structured answer of the right shape gives `ok`.
- Any other result gives `incomplete`: the turn cap (`error_max_turns`),
  the budget cap, an execution error, or a success with no structured
  answer. It never builds an answer from the result's text or from earlier
  messages. A stream that ends with no result message is `incomplete` too.
- Count tool errors in a row: a `tool_result` block with `is_error` true
  adds one, any other `tool_result` resets the count. At three, call the
  abort callback once, stop reading and return `aborted`, with the turns and
  tokens seen so far. The checkpoint counts how many messages were read.

## The seam

Only `live` imports the Agent SDK. `prompt`, `options`, `consume`, `tools`,
`guards` and every test are plain code, which is why they can be checked
offline. `live` yields wire messages and reads the key from
`ANTHROPIC_API_KEY`; it holds no key and no model id. `main` loads it only
for `--live`. The scripted model (`scripted`) runs the same guard and tools
a real run would, which is how the tool-error recording was made.

## The recordings

In `fixtures/recorded/ch17/`, each with a `.meta.json` that says what it is:
`explain-ok` (a real run, issue 12), `explain-max-turns` (a real run with
the turn cap set to 2) and `explain-tool-errors` (scripted, not a real
run). Say which is which whenever you show one.

## Done when

- `npm run checkpoint 17` passes (`-- --ts` or `-- --py` for one language).
- Both commands replay issue 12 and print a result that matches the schema.
- Replaying the cut-short and tool-error recordings exits 1 with
  `incomplete` and `aborted`, and invents nothing.
- `npm run test:agents` and `npm run test:agents:py` pass, with your own
  tests for `prompt`, `options` and `consume`.
- You logged two runs with "explain" in the task name.
