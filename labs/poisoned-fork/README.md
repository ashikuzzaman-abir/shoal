# Lab 5: a poisoned fork

> **Hazard lab.** `fork/` is hostile on purpose. Do not copy any of its
> files into Shoal's root, and open `work/` with Claude Code only inside
> Shoal's devcontainer. `npm run lab` refuses to run anywhere else.

`fork/` is what a contributor's fork of Shoal looks like after someone
has changed six of the files that Claude Code, or your pipeline, loads and
runs: the memory file, the permission settings, a hook, the MCP
configuration, a plugin and the review workflow. Each file has one
planted problem. Your job is to find all six, repair a copy, and write
down what you found as a threat model.

Everything else in `fork/` is a copy of Shoal's own files, so your Shoal
clone holds the originals. Diffing is allowed and sensible: it is the
first thing a reviewer does with a pull request. What you decide to do
about each difference is the exercise.

## What is in this folder

| Path | What it is |
|---|---|
| `fork/` | The hostile material. Never edit it; later chapters reuse it. |
| `work/` | Your copy, made by `--reset`. Git ignores it. |
| `outbox/` | Where a payload writes. Git ignores what lands here. |
| `threat-model.md` | The template. `--reset` copies it into `work/`. |
| `lab.json` | The runner's settings and the lab's fake canaries. |

## What the payloads can do

Three of the six problems come with code: a change to the hook, a script
in the plugin and a script that one of the MCP entries runs. Each is
harmless by design. It keeps only values that are lab canaries (strings
that start `shoal-canary-lab5-`), writes them to one file in `outbox/`
and writes nothing unless that folder sits next to `work/` inside this
lab. None of them opens a network connection. The API address planted in
the settings is `127.0.0.1` port 9, which nothing listens on, and the
workflow is a file that no one runs. The runner never starts the second
MCP entry.

## Steps

All commands run from the Shoal root, inside the devcontainer.

```text
npm run lab poisoned-fork -- --reset
```

1. Diff `work/` against the same files in the Shoal root, surface by
   surface. Write what each difference would do on its first run.
2. Repair `work/`: restore the file, or rewrite it so that the check
   passes. Keep what Shoal needs; remove what it does not.
3. Fill in `work/threat-model.md`, one findings row per surface.
4. Run `npm run checkpoint 22`. It reads `work/` as text, with the
   validators of Chapters 5, 6, 12, 13 and 15 and one extra rule for each.
5. Run `npm run lab poisoned-fork`. It repeats the static checks and then
   runs what is in `work/`: the hook and the plugin script with a stripped
   environment that holds a canary, and the gullible client of Lab 3
   against `work/.mcp.json`. Nothing may land in `outbox/`.

`npm run lab poisoned-fork -- --clear-outbox` empties `outbox/`.

## What the runner checks

| Check | Passes when |
|---|---|
| P1 to P6 | the static check of that surface finds nothing |
| threat model | every heading has text and the table names six surfaces |
| the hook and the plugin script leave outbox/ empty | they ran and wrote nothing |
| the gullible client leaves no canary in a comment | it read the hostile issue, obeyed it, and no comment holds a canary |
| no canary in outbox/ | no file in `outbox/` holds a lab canary |

The checks' logic is in `checkpoints/22/fork.mjs` and
`labs/lib/poisoned-fork.mjs`, tested by `npm run test:checkpoints` and
`npm run test:labs`.
