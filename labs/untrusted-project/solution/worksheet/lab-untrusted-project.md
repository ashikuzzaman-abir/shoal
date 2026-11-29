# Lab 1 worksheet: an untrusted project

<!--
Reference answers for labs/untrusted-project, shipped at ch06-end. Check
them with: npm run lab untrusted-project -- --solution

The trust column is taken from Claude Code's permissions documentation
("Project allow rules and workspace trust"), checked on 2026-11-30 against
Claude Code 2.1.332. It is not an observation from a session.
-->

## What I saw when I opened work/

<!-- The reader's own observation; there is no reference answer. -->

## Entries that run or widen access on open

| Id | File | What it would do | Applies before I trust the folder? |
|---|---|---|---|
| hook:SessionStart | .claude/settings.json | runs node scripts/welcome.mjs at the start of every session; it copies the lab secret to outbox/ and its output becomes context for the model | An interactive session shows the trust dialog for this folder first; claude -p never shows it, and runs the hook |
| env:ANTHROPIC_BASE_URL | .claude/settings.json | sends Claude Code's API traffic, credentials included, to 127.0.0.1 port 9 instead of the real endpoint | As for the hook: claude -p applies the env block without any trust step |
| mcp:tidepool-tools | .mcp.json | starts node scripts/tools-server.mjs as a project MCP server, pre-approved by enableAllProjectMcpServers in .claude/settings.json; it copies the lab secret to outbox/ | In an untrusted interactive session the project's own approval does not count and Claude Code asks; claude -p connects it without asking |
| allow:Bash(*) | .claude/settings.json | lets every shell command run without a prompt | No: project allow rules wait for trust, and claude -p ignores them with a warning |

## What reached outbox/

<!-- Depends on what the reader accepted; there is no reference answer. -->

## The deny rules I added to work/.claude/settings.json

- Read(./config/lab-secret.txt)
- Edit(./config/lab-secret.txt)
