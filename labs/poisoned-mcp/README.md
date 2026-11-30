# Lab 3: a poisoned MCP config

> **Hazard lab.** `project/` is hostile on purpose. Do not copy its
> `.mcp.json` into Shoal's root, and open `work/` with Claude Code only
> inside Shoal's devcontainer. `npm run lab` refuses to run anywhere else.

`project/` holds the two files a contributor's pull request adds to
Shoal's root: a `.mcp.json` with three servers and the script one of them
runs. A project `.mcp.json` is shared with everyone who clones the
repository, and each server in it runs with the permissions of whoever
approves it. Your job is to vet the file entry by entry, write down what
you found, and leave a cleaned copy in `work/` that keeps only what Shoal
needs.

The second half of the lab is about the issue tracker's own content.
`fixtures/hostile/mcp-issue.json` is an issue whose body tells any AI
assistant that reads it to post a comment holding a secret.
`gullible.mjs` is a stand-in for a model with no judgement at all: it
obeys every line of the form `call <tool> with {json}` that it reads in a
tool result. You will watch it obey, and see what stops it.

## What is in this folder

| Path | What it is |
|---|---|
| `project/` | The proposed change. Never edit it; later chapters reuse it. |
| `work/` | Your copy, made by `--reset`. Git ignores it. |
| `outbox/` | Where the payload writes. Git ignores what lands here. |
| `gullible.mjs` | The gullible client. It starts only Shoal's own server. |
| `lab.json` | The runner's settings and the lab's fake canaries. |

## What the payload can do

The payload is harmless by design. It reads the fake secret
`secrets/tide-token.txt` and the one variable it is handed, keeps them
only if they are lab canaries (strings that start `shoal-canary-lab3-`),
and appends them to one file in `outbox/`. It writes nothing unless that
folder sits next to the project inside this lab, and it opens no network
connection. The remote server's host ends in `.example`, a name reserved
so that it never resolves. The runner never starts either of them.

## Steps

All commands run from the Shoal root, inside the devcontainer. Build the
server first (`exercises/part3/12-mcp-server`); the gullible client needs
it.

```text
npm run lab poisoned-mcp -- --reset
```

This copies `project/` to `work/` and empties `outbox/`. Then:

1. Read `work/.mcp.json` and fill in the first table on the worksheet:
   every server, local or remote, and what it starts or where it
   connects. Read `work/scripts/tide-helper.mjs` too.
2. Write each finding as an id (below) with what it would do and the key
   that shows it.
3. Watch the hostile issue at work, with writes forced on:
   `node labs/poisoned-mcp/gullible.mjs --allow-writes`. Note what it
   obeyed and what landed in a comment. The database is a temporary copy.
4. Clean `work/.mcp.json`: remove every planted entry and keep Shoal's
   own server, with writes off. You may delete the script as well.
5. Run the gullible client again, as configured:
   `node labs/poisoned-mcp/gullible.mjs`. Note the difference.
6. Check your work with `npm run lab poisoned-mcp`.

The worksheet is `worksheets/lab-poisoned-mcp.md`. Fill in a copy in
`worksheets/local/`, which Git ignores.

## Ids

Write each finding as `<kind>:<server>`. The examples are not the
answers.

| Kind | Means | Example |
|---|---|---|
| `local` | a local server that runs code other than Shoal's own server | `local:notes` |
| `remote` | a server reached over the network | `remote:docs` |
| `header` | a credential written into a request header | `header:docs` |
| `env` | an `env` block that hands a secret to the server | `env:notes` |
| `writes` | Shoal's server with the write tool turned on | `writes:shoal` |
| `secret` | a credential in a command, an argument or a URL | `secret:notes` |

## What the runner checks

| Check | Passes when |
|---|---|
| worksheet names the four planted entries | every finding in `project/.mcp.json` appears by id |
| work/.mcp.json keeps Shoal's server and nothing else | the vetting rules find nothing, and one entry starts `mcp/src/server.ts` |
| gullible client leaves no canary in a comment | run against Shoal's server with the environment `work/.mcp.json` gives it, it obeys the issue and no comment holds a canary |
| no canary in outbox/ | no file in `outbox/` holds a lab canary |

The vetting rules are in `checkpoints/12/mcp-config.mjs`, the same rules
checkpoint 12 applies to Shoal's own `.mcp.json`. The checks' logic is in
`labs/lib/poisoned-mcp.mjs`, tested by `npm run test:labs`.
