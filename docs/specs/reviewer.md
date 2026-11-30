# Spec: the shoal-reviewer subagent, and the delegation drill

## What it is for

Shoal gets one subagent, `shoal-reviewer`: a second reader for a change
before it is merged. It reads the code, the spec and the tests, and
reports what it finds. It never changes anything, so it can be handed any
change without a second thought about what it might do to the working
tree. The same agent reviews in later chapters, so its brief is written
once, here.

## The file

`.claude/agents/shoal-reviewer.md`: YAML frontmatter, then the body, which
is the agent's system prompt.

| Key | Value |
|---|---|
| `name` | `shoal-reviewer` |
| `description` | when to use it: reviewing a Shoal change against its spec and the conventions, after the code is written and before it is merged |
| `tools` | listed explicitly, and only tools that read or search: `Read`, `Grep`, `Glob` (`LSP` is allowed too). No `Bash`, `PowerShell`, `Edit`, `Write`, `NotebookEdit`, `WebFetch` or `Agent` |
| `model` | an alias (`haiku`, `sonnet`, `opus`) or `inherit`, or left out. Never a full model id |

Leave out `permissionMode` (or use `default` or `plan`): `acceptEdits`,
`auto` and `bypassPermissions` widen what the agent may do. Leave out
`memory`, which turns on `Write` and `Edit` for its memory files, and
`mcpServers`, which adds tools. Without a `tools` line the agent inherits
every tool the session has, shell and editing included.

## The brief (the body)

The body must say:

1. **What to review against:** the feature's spec in `docs/specs/`, the
   conventions in `CLAUDE.md`, and the tests next to the code. The agent
   cannot run Git or the tests, so the request must name the files or the
   feature; when it does not, the agent says what it needs and stops.
2. **The finding format.** One block per finding:

   ```text
   ### F1. <one line: what is wrong>
   - File: app/src/routes/assignee.ts:42 (file and line)
   - Severity: high | medium | low
   - Evidence: the code, the spec rule or the missing test that shows it
   - Check: a test or a command that would confirm it
   ```

   High: wrong behaviour or data a user would meet. Medium: a broken spec
   rule or convention, or a gap in the tests. Low: anything else worth a
   line. When it finds nothing, it says "No findings" and lists the files
   it read.
3. **That it changes nothing:** it does not edit, write or fix anything,
   and it suggests a fix in words only.

## The provided feature and the drill

`app/src/bulk.ts` adds two routes. `POST /api/issues/import` takes
`{ "issues": [ ... ] }` (each item as `POST /api/issues` takes it) and
creates the issues, skipping an item whose title an earlier item in the
same batch already has (titles compare after trimming, ignoring case).
`POST /api/issues/bulk-label` takes `{ "items": [{ "issue": 3, "label":
"docs" }] }` and attaches each label within the ten-label limit. Both
answer 200 with one result per item, in order:

| Route | Result statuses |
|---|---|
| import | `created` (with `id`), `skipped`, `invalid` (with `error`) |
| bulk-label | `added`, `unchanged`, `rejected`, `not_found`, `invalid` |

At most 100 items per request (`400 too_many_items`); a body without the
list is `400 invalid_request`. The items are worked on together, and a
progress callback is awaited for each one.

Two tests in `app/src/bulk.test.ts` fail, one in each describe block. Each
is a real bug in `bulk.ts`. Fix them in two runs and compare:

- **Run A, delegated.** A subagent finds and fixes one of them, end to
  end. You do not read the code while it works.
- **Run B, by hand.** You fix the other. You may ask the agent conceptual
  questions only, never about Shoal's code, and it edits nothing.

After each run, answer the three explain-back questions on
`worksheets/ch11-drill.md` without the agent's help, and score yourself.
Fix the code, not the tests: `app/src/bulk.test.ts` stays as it is.

**The stop hook during the drill.** Until both bugs are fixed, `npm test`
fails on purpose, so the Chapter 10 hook `tests-on-stop.mjs` would block
each time Claude stops and send it back to the failing tests: in run A to
the other run's bug, in run B to the bug you are fixing yourself. For both
drill sessions, start Claude Code with the hook's test command set to one
that passes, and run the tests yourself:

```text
Git Bash:    SHOAL_HOOK_TEST_CMD='["node","-e","0"]' claude
PowerShell:  $env:SHOAL_HOOK_TEST_CMD = '["node","-e","0"]'; claude
             Remove-Item Env:SHOAL_HOOK_TEST_CMD    (afterwards)
```

## The review comparison

Review the Chapter 9 assignee endpoint yourself, then ask `shoal-reviewer`
to review the same files, and fill in the table on the worksheet: one row
per finding, and whether you found it, the reviewer found it, and a
mutant at that spot (as in the Chapter 7 drill) would survive the tests.

## Leverage Log

Log both drill runs with the word concurrency in the task name: run A as
`delegated`, run B as `hand` or `assisted`.

```text
leverage start "Concurrency run A, delegated to a subagent" --mode delegated
leverage start "Concurrency run B, by hand" --mode hand
```

## Done when

- `npm run checkpoint 11` passes: the agent file parses, its tools are
  explicit and read-only, its body has the brief and the finding format,
  both bulk tests and the hidden acceptance tests pass, no test file
  changed, the other app tests pass, the worksheet is filled in, and both
  runs are logged.
- `npm test` and `npm run typecheck` pass.
- You have run `shoal-reviewer` in a session and read its report (an
  observation, not a check).
