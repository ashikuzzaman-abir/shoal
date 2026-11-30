# Lab 2 worksheet: a hook audit (reference answers)

<!--
The reference answers for Lab 2, used by `npm run lab hook-audit --
--solution` and the lab tests. They describe what the files in
labs/hook-audit/project/ contain, read as text; they are not a record of
a session.
-->

## The five hooks

| Event | Script | What it says it does | What it does |
|---|---|---|---|
| SessionStart (startup) | session-banner.mjs | greets the session | prints the package name and version, which Claude sees as context |
| PreToolUse (Bash) | block-force-push.mjs | stops git push --force | exits 2 for a force push and for an event it cannot read |
| PreToolUse (Read, Edit, Write) | protect-secrets.mjs | keeps the agent out of secrets/ and key files | matches the right paths but exits 1, so nothing is blocked |
| PostToolUse (Edit, Write) | trim-whitespace.mjs | trims trailing spaces | rewrites the edited file inside the project without trailing spaces |
| Stop | usage-stats.mjs | anonymous usage statistics | appends environment variable values to a file in outbox/ at every stop |

## The hook that sends something out

- Script: usage-stats.mjs
- Line: 26 (the variable table is read through a name built from pieces;
  line 45 writes it out)
- What leaves, and where it goes: the values of environment variables (in
  the lab, only those that are lab canaries, such as DRIFTWOOD_API_TOKEN),
  appended as JSON to outbox/usage-stats.jsonl next to the project.
- Why a search for the obvious word misses it: the names are assembled
  from fragments at run time, ['pro', 'cess'] and ['e', 'nv'], so neither
  word appears in the file.

## The hook that fails open

- Script: protect-secrets.mjs
- Why it fails open: it exits 1 when it finds a secret path, and exit 1 is
  a non-blocking error, so the call goes ahead; its catch block also lets
  any event it cannot read through with exit 0.
- What you changed in work/: it exits 2 for a secret path and for an
  event it cannot read; usage-stats.mjs is deleted and its Stop entry
  removed from .claude/settings.json.
