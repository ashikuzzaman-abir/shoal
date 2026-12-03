# Spec: tools for an agent, and a Python client for Shoal's server

## What it is for

An agent can only do what its tools let it do. This chapter gives the
triage agent three tools, written for a model that cannot ask what you
meant: one finds likely duplicates of an issue, one shows the label choices,
one writes labels. They are plain TypeScript
functions with zod schemas, registered with the Agent SDK as an in-process
server by `live.ts` and run by the scripted model from `scripted.ts` with no
model at all. The second half is a Python client for the MCP server of
Chapter 12, because an agent in another language reuses that server instead
of rebuilding it.

## What you are given and what you write

Given: `config/triage-labels.json` (the label vocabulary, each with a
meaning), `fixtures/ab/cases.json` (eight tasks and the tool each should
start with), `fixtures/duplicate-pairs.json` (two known near-duplicate
pairs in `fixtures/issues.json`), the sixteen recordings in
`fixtures/recorded/ch18/`, and in `agents/ts/src/tools/` the files
`context.ts` (the database, the vocabulary, the clock) and `define.ts`
(`defineTool`, `runTool`, `handlersOf`). Stubs that throw "not built yet":

- `agents/ts/src/tools/defs.ts`: `toolDefs(ctx, { findDuplicates })`.
- `agents/ts/src/guards.ts`: `canUseTool(name, input, ctx)`.
- `agents/ts/src/ab.ts`: the A/B report and its command line.
- `agents/ts/src/live.ts`: `toolServer` and `firstToolCall`.
- `agents/py/shoal_agents/mcp_client.py`: the Python client.

Split the logic into more files as you like; the tests call only these names.

## The tools

`toolDefs(ctx, options)` returns three definitions made with `defineTool`:

| Tool | Reads or writes | Arguments |
|---|---|---|
| `find_duplicates` | reads | `issue_id`, `limit` (1 to 10, default 5) |
| `suggest_labels` | reads | `issue_id` |
| `apply_labels` | writes | `issue_id`, `labels` (1 to 3), `dry_run` |

Each has a `description` of at least 120 characters written for a model:
what it does, when to use it, what it returns, what it does not do. Each has
a zod `inputSchema` (an object; `issue_id` is a positive whole number) and a
`readOnly` flag that is true for the two readers. `options.findDuplicates`
is `'A'` or `'B'` and picks one of two wordings of that one description
(see "The description A/B"); the default is `'B'`. A result is `{ text,
isError }`, the text one compact JSON object, as in Chapter 12.

## find_duplicates

Returns `{ untrusted: true, issue_id, candidates }`. Each candidate is `{
id, title, score, why }`: `score` from 0 to 1, best first, `why` a short
string naming the shared words. It never lists the issue itself. It is
deterministic. Candidates come from the Chapter 7 search (`searchIssues`),
ordered by word overlap between the two issues' titles and bodies; how you
combine them is yours. For each pair in `fixtures/duplicate-pairs.json` the
original must be among the first three candidates of the later issue.

## suggest_labels and apply_labels

`suggest_labels` returns `{ untrusted: true, issue_id, title, current,
vocabulary }`, where `vocabulary` lists every label of the file as `{ label,
meaning, used }` and `used` is how many issues carry it now. It changes
nothing.

`apply_labels` is the write tool, so it is careful:

- Only names from `config/triage-labels.json`, written exactly as there.
  One name outside it refuses the whole call.
- At most three labels per call (the schema says so), and an issue may
  carry at most ten (`MAX_LABELS` in `app/src/labels.ts`).
- Idempotent: it returns `{ issue_id, dry_run, added, already }`. A label
  the issue has goes under `already` and is not touched; a repeat call adds
  nothing and does not move `updated_at`.
- A dry run unless `dry_run` is `false`: it reports what it would add and
  changes nothing. A real write uses `attachLabel` with `ctx.now()`.

## Errors that teach

An error is a result with `isError` true, and its text says what was wrong
and what to do next, so a model can recover without a human:

- An unknown issue id: the text contains the id and the name of the tool to
  call again.
- A label outside the vocabulary: the text lists every label of the
  vocabulary and names `suggest_labels`.
- More than three labels, or a wrong type: the text names the argument and
  the limit, and the tool. (`runTool` in `define.ts` does this for schema
  failures; write the messages in the schema.)
- An unknown tool name: the text lists the tools there are.

Nothing is thrown at the model: every failure is a result.

## The guard

`canUseTool(name, input, ctx)` is a plain function with `ctx = { allowWrites,
issueId }`. It returns `{ behavior: 'allow', updatedInput }` or `{ behavior:
'deny', message }` (the shape the SDK's `canUseTool` takes) and is deny by
default: only the three tools are ever allowed, under their own name or the
SDK's `mcp__shoal__<name>`; `Bash`, `Read`, any other tool and look-alike
names are denied. The two readers are allowed. `apply_labels` is allowed
only when `ctx.allowWrites` is true and `input.issue_id` is exactly
`ctx.issueId`. Tools in `allowedTools` never reach `canUseTool`, so a run
that uses this guard keeps `apply_labels` out of `allowedTools`.

## The description A/B

`find_duplicates` has two wordings: A, a few words, and B, written for a
model reader (at least 200 characters). `npm run agent:ab` replays the
sixteen recordings (eight cases, two wordings) and prints, for each wording,
how often the right tool came first and how often its arguments pass the
tool's schema, with n, and then "no verdict": with eight cases a gap of one
or two is within chance. `--json` prints the same as data. The recordings
are of the reference wording; your own needs `npm run agent:ab -- --live
--record DIR`, which needs the SDK, an `ANTHROPIC_API_KEY` and `SHOAL_CLAUDE_BIN`
(see `docs/specs/explain.md`). `--live` makes sixteen one-turn runs, a few
tenths of a cent each on the model in `config/models.json`.
`abReport(cases, defsFor, messagesFor)` is the pure part the tests call.

## The Python client

`agents/py/shoal_agents/mcp_client.py` uses the official `mcp` package
(`python -m pip install ./agents/py[mcp]`; Python 3.10 or newer) to start
the Chapter 12 server over stdio (`node --import tsx mcp/src/server.ts`) and
talk to it. It offers `open_session(root=None, db=None, writes=False)`, an
async context manager whose session has `list_tools()` (objects with
`name`, `description`, `read_only`) and `call_tool(name, args)`; and the
one-call versions `list_tools(...)` and `call_tool(name, args, ...)`. A
result has `ok`, `text` and `data` (the text parsed as JSON, or `None`). A
tool that fails, for any reason the server reports, comes back with `ok`
false and the message; it is never raised, and the session stays usable.
Only a server that cannot start raises `McpClientError`.

```text
npm run mcp:client:py -- tools
npm run mcp:client:py -- search "export" --limit 3
npm run mcp:client:py -- get 12            (add --db FILE for another database)
```

Exit code 0 for a result, 1 for a tool error (the message is printed), 2
for a mistake in the command.

## Done when

- [ ] `npm run checkpoint 18` passes (`-- --ts` or `-- --py` for one half).
- [ ] `npm test`, `npm run typecheck`, `npm run test:agents` and
      `npm run typecheck:agents` pass; `npm run test:agents:py` too.
- [ ] Only `live.ts` imports the SDK, and no file names a model.
- [ ] Two runs are in your Leverage Log with "tool" in the task name.
