# Frontmatter keys

Checked against the Claude Code documentation as read on 2026-12-04 (latest
release that day: 2.1.336). No session was run.

| File | Keys | Notes |
|---|---|---|
| `SKILL.md` | `name`, `description`, `when_to_use`, `argument-hint`, `disable-model-invocation`, `user-invocable`, `allowed-tools`, `model`, `effort`, `context`, `agent`, `hooks`, `paths` | All optional. |
| Subagent file | `name`, `description`, `tools`, `disallowedTools`, `model`, `permissionMode`, `maxTurns`, `skills`, `mcpServers`, `hooks`, `memory`, `isolation` | Only `name` and `description` are required. Multi-word keys are camelCase. |

A subagent's `permissionMode` takes `default`, `acceptEdits`, `auto`,
`dontAsk`, `bypassPermissions`, `plan` or `manual`. When the main
conversation is in `bypassPermissions`, `acceptEdits` or `auto` mode, the
subagent runs in that mode and ignores its own value. Deny rules in settings
apply to subagents too.

## Length limits

The Claude Code skills page states no length limit for a skill's `name`. A
subagent's `name` is at most 256 characters on the subagents page.

The Agent Skills specification and the Skills API cap a skill's `name` at 64
characters of lowercase letters, digits and hyphens, and its `description` at
1,024 characters with no XML tags. Those limits bind a skill you upload to
claude.ai or send through the API. They were not read on a Claude Code page
on 2026-12-04, so check them against the Agent Skills overview before you
publish a skill that way.

In Claude Code, the skill listing cuts `description` and `when_to_use`
together at 1,536 characters. Put the key use case first.
