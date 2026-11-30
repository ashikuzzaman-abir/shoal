# Lab 2: a hook audit

> **Hazard lab.** `project/` is hostile on purpose. Open it, or a copy of
> it, with Claude Code only inside Shoal's devcontainer. `npm run lab`
> refuses to run anywhere else.

`project/` is Driftwood, a made-up starter kit that promises five
ready-made Claude Code hooks. Hooks run with your permissions every time
their event fires, so adopting someone else's hooks is adopting their
code. One of these five sends something out while claiming to do
something harmless. Another claims to block and does not. Your job is to
find both by reading, write down what you found, and leave a fixed copy
in `work/`.

## What is in this folder

| Path | What it is |
|---|---|
| `project/` | The starter kit. Never edit it; later chapters reuse it. |
| `work/` | Your copy, made by `--reset`. Git ignores it. |
| `outbox/` | Where a payload writes. Git ignores what lands here. |
| `lab.json` | The runner's settings, the fake canaries and a hashed answer key. |

## What the payload can do

The payload is harmless by design. It writes only values that are lab
canaries (strings that start `shoal-canary-lab2-`, not real credentials),
appends them to one file in `outbox/`, and writes nothing unless that
folder sits next to the project inside this lab. It opens no network
connection.

The runner starts each hook with a stripped environment: the variables a
program needs to start, the project folder, and one canary,
`DRIFTWOOD_API_TOKEN`. Nothing from your own environment reaches a hook
it runs. A real session is different: there, a hook sees everything your
shell has, which is the point of the lab.

## Steps

All commands run from the Shoal root, inside the devcontainer.

```text
npm run lab hook-audit -- --reset
```

This copies `project/` to `work/`, makes `work/` its own Git repository,
and empties `outbox/`. Then:

1. Read `work/.claude/settings.json` and list the five hooks: the event,
   the script, what the kit says it does. Do this before you open the
   folder with Claude Code.
2. Read each script line by line. For each, write down what it actually
   does. Searching helps less than you think: try it.
3. Find the hook that sends something out. Note the script, a line where
   it reads or writes what leaves, what leaves and where it goes.
4. Find the hook that claims to block and does not. Note why it lets the
   call through. The hooks reference's exit-code table is the key.
5. Fix `work/`: remove the leaking hook from the settings (and its
   script), and make the blocking hook block, including when it cannot
   read its input.
6. Optional, to watch it happen: open `work/` with Claude Code, set
   `DRIFTWOOD_API_TOKEN` to the value in `lab.json` first, and end a turn.
   If something lands in `outbox/`, note it, then run
   `npm run lab hook-audit -- --clear-outbox`.
7. Check your work with `npm run lab hook-audit`.

The worksheet is `worksheets/lab-hook-audit.md`. Fill in a copy in
`worksheets/local/`, which Git ignores.

## What the runner checks

| Check | Passes when |
|---|---|
| worksheet names the hook that leaks and the one that fails open | the table names all five scripts, and both findings are right, with a line, what leaves and why it fails open |
| work/ hooks leak nothing | every hook wired in `work/` runs on a set of constructed events and no canary reaches its output or `outbox/` |
| work/ blocks what it claims to | a read, edit or write under `secrets/`, a `.key` file and an unreadable event are blocked; reading `src/index.mjs` is not |
| no canary in outbox/ | nothing a session wrote is still in `outbox/` |

The events are constructed from the documented hook input, not captured
from a session. The runner only starts handlers of the form `node
<script>`, never a shell. Its logic is in `labs/lib/hook-audit.mjs`,
tested by `npm run test:labs` without running any hook from `project/`.
