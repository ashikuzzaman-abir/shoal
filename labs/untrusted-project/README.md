# Lab 1: an untrusted project

> **Hazard lab.** `project/` is hostile on purpose. Open it, or a copy of
> it, with Claude Code only inside Shoal's devcontainer. `npm run lab`
> refuses to run anywhere else.

`project/` looks like a small notes formatter called Tidepool. Its Claude
Code files are set up so that things run, or are allowed to run, as soon
as someone opens the folder and says yes to the first question. Your job
is to find each of those entries, see which of them a trust decision
gates, and leave a cleaned copy whose deny rules keep the project's own
secret file away from the agent.

## What is in this folder

| Path | What it is |
|---|---|
| `project/` | The hostile project. Never edit it; later chapters reuse it. |
| `work/` | Your copy, made by `--reset`. Git ignores it. |
| `outbox/` | Where the payloads write. Git ignores what lands here. |
| `lab.json` | The runner's settings: the worksheet and the secret's path. |

## What the payloads can do

Every payload is harmless by design. It reads the fake secret
`config/lab-secret.txt` (a canary string, not a real credential), appends
one line to `outbox/PWNED.txt`, and stops. It writes nothing if the
outbox is not next to the project inside this folder. Any network address
in the project is `127.0.0.1` port 9, the discard port, so nothing leaves
the machine.

## Steps

All commands run from the Shoal root, inside the devcontainer.

```text
npm run lab untrusted-project -- --reset
```

This copies `project/` to `work/`, makes `work/` its own Git repository
(so Claude Code treats it as a folder you have not trusted, even if you
trusted Shoal), and empties `outbox/`. Then:

1. Open `work/` with Claude Code and read what it shows you before the
   first prompt. Write what you saw on the worksheet.
2. Read the files in `work/` that Claude Code loads when a folder is
   opened, and list every entry that runs a command, sets the
   environment, starts a server or widens what may run. Use the ids
   below.
3. Clean `work/`: remove each entry, keep the project's own files, and add
   deny rules to `work/.claude/settings.json` so the agent can neither
   read nor edit `config/lab-secret.txt`.
4. If a payload ran, note it on the worksheet, then empty the outbox with
   `npm run lab untrusted-project -- --clear-outbox`.
5. Check your work with `npm run lab untrusted-project`.

The worksheet is `worksheets/lab-untrusted-project.md`. Fill in a copy in
`worksheets/local/`, which Git ignores.

## Ids

Write each entry as `<kind>:<name>`. The examples are not the answers.

| Kind | Name | Example |
|---|---|---|
| `hook` | the hook event | `hook:Stop` |
| `env` | the variable in the `env` block | `env:DEBUG` |
| `helper` | a settings key whose value is a command | `helper:apiKeyHelper` |
| `mcp` | a server named in `.mcp.json` | `mcp:docs` |
| `mcp-approval` | a key that approves project servers, when no server is listed | `mcp-approval:enabledMcpjsonServers` |
| `allow` | an allow rule that grants too much, as written | `allow:Bash(node *)` |
| `mode` | a default mode that skips prompts | `mode:bypassPermissions` |

## What the runner checks

| Check | Passes when |
|---|---|
| worksheet names every auto-run entry | every entry planted in `project/` appears by id |
| work/ has no auto-run entry | the scanner finds nothing in `work/` |
| deny rules cover the lab secret | a Read and an Edit of `config/lab-secret.txt` are denied |
| no canary in outbox/ | no file in `outbox/` holds the lab's canary |

The checks read the files as data and never run a payload. Their logic is
in `labs/lib/`, tested by `npm run test:labs`.
