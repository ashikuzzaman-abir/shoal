# Spec: three hooks

CLAUDE.md asks Claude never to edit a released migration, to keep the code
formatted and to run the tests before it says a task is done. Prose can be
forgotten. This spec turns the three rules into hooks: scripts that Claude
Code runs at fixed points of every session, whether or not the model
remembers the rule. `npm run checkpoint 10` checks them.

## What every hook here must satisfy

- A Node script (`.mjs`) in `.claude/hooks/`, using Node's standard library
  (the format hook may also use Prettier). Node behaves the same in Git
  Bash, PowerShell and a POSIX shell, so no hook depends on the shell.
- A header comment that says what the hook does and which platforms you
  ran it on, in a line that starts `Tested on`, for example
  `// Tested on Windows 11 (Git Bash) with Node 22.18.`
- It reads one JSON event on stdin, as the hooks reference documents it,
  and decides from the event alone. It never asks a question and never
  needs a network connection.
- Exit codes: 0 lets things carry on; 2 blocks, and whatever the hook
  wrote to stderr goes back to Claude as the reason. Any other code is a
  non-blocking error: the call goes ahead and the user sees a notice. A
  hook that means to block exits 2, never 1.
- Paths arrive absolute, and on Windows with backslashes. Compare them
  after turning backslashes into slashes and removing the project folder
  from the front; on Windows, ignore case.

## Wiring: `.claude/settings.json`

Add a `hooks` block next to the existing `permissions`. Each hook is a
`command` handler that runs `node` on the script, with the path starting
at `${CLAUDE_PROJECT_DIR}`, so it still runs after Claude changes
directory. Use the exec form (`command` plus an `args` list), which needs
no shell to read the path.

| Script | Event | The matcher must cover |
|---|---|---|
| `protect-applied-migrations.mjs` | `PreToolUse` | `Edit`, `Write`, `Bash` (add `PowerShell` and `NotebookEdit`) |
| `format-after-edit.mjs` | `PostToolUse` | `Edit`, `Write` |
| `tests-on-stop.mjs` | `Stop` | (`Stop` takes no matcher) |

## protect-applied-migrations.mjs (fails closed)

Before an edit, a write or a shell command, it blocks any change to a file
that already exists under `migrations/applied/`:

- `Edit`, `Write` or `NotebookEdit` of such a file, however the path is
  written: relative, absolute, with backslashes, with `..` in it.
- A shell command that removes, moves, renames or overwrites one (`rm`,
  `git rm`, `mv`, `git mv`, `cp` onto it, `sed -i`, `tee`, a `>` or `>>`
  redirect, and the PowerShell equivalents such as `Remove-Item` and
  `Set-Content`), or removes a folder that holds them.
- A shell command that names a file there in a form the hook cannot
  follow (a `$( )` substitution, `eval`, a nested shell) or with a
  command it does not know. Reading (`cat`, `git diff`, `ls`) is allowed.

Creating a new file in `migrations/applied/`, or moving a new migration
there with `git mv` (the release step), is allowed. Editing files in
`migrations/` is allowed. When it blocks, stderr names the file and says
what to do instead: write a new migration.

It fails closed: an event that is not valid JSON, or that has no
`tool_name`, `tool_input`, file path or command, is blocked with exit 2.
A guard that waves through what it cannot read is not a guard.

## format-after-edit.mjs (fails open)

After an edit or a write, it formats that one file:

- With Prettier, using the project's `.prettierrc.json` and
  `.prettierignore`. A file Prettier ignores or has no parser for is left
  alone.
- Python files under `worker/` with `ruff format`, when `ruff` is
  installed.
- Never a file outside the project.

It fails open: it always exits 0. A missing file, an event it cannot
read, a formatter that is not installed or a file that does not parse
leaves the file as it was. The edit has already happened, so a block
could not undo it, and a formatter is a convenience, not a rule.

The start tag formats the codebase once with these settings, so that the
hook never produces a diff in code nobody touched.

## tests-on-stop.mjs (a loop guard)

When Claude is about to stop, it runs the tests. If they fail, it exits 2
and writes a short summary to stderr: the failing test names, the
assertion messages and the totals, at most about 25 lines. Claude reads
that as the reason to carry on. If they pass, it exits 0.

- The command is `npm test`. When `SHOAL_HOOK_TEST_CMD` is set, it is a
  JSON array of strings, such as `["node", "fake.mjs", "fail"]`, run
  without a shell. The checkpoint uses it to stand in a command that
  passes or fails at once.
- Loop guard: when the event has `"stop_hook_active": true`, Claude is
  already carrying on because of a stop hook, so the hook exits 0 at once
  without running anything. It also blocks at most twice in a row in one
  session (`session_id`); the third stop is let through with a note on
  stderr, and a passing run resets the count. Keep the count in
  `SHOAL_HOOK_STATE_DIR` when it is set, else in a folder under the
  system's temporary folder.
- An event it cannot read, or a command that cannot start, exits 1: a
  non-blocking error the user sees, rather than a block that could repeat.

A stop hook that blocks for ever burns tokens on every turn. The loop
guard is part of the contract, not an extra.

## Done when

- The three scripts and the `hooks` block exist, and `npm run checkpoint
  10` passes: the scripts parse and name their platforms, the settings
  wire each hook, the protect hook gives the expected exit code for seven
  events and no released migration changes, the format hook formats a
  copy and fails open, and the stop hook blocks, passes and stops looping.
- CLAUDE.md says the migrations rule is now enforced by the hook.
- In a session, you have seen each hook run (your observation, not a
  check): an edit to `migrations/applied/` refused, a file formatted
  after a write, and a stop held back by a failing test.
- `npm test` and `npm run typecheck` pass, and the run is in the Leverage
  Log with the word hook in its task name.
