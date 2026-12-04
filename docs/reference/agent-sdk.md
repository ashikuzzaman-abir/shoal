# Agent SDK: TypeScript and Python

Checked against the Agent SDK reference pages as read on 2026-12-04, when
the latest packages were `@anthropic-ai/claude-agent-sdk` 0.3.336 on npm and
`claude-agent-sdk` 0.2.189 on PyPI. No SDK code was run for this table.

| Topic | TypeScript | Python |
|---|---|---|
| Package | `@anthropic-ai/claude-agent-sdk` | `claude-agent-sdk` |
| Runtime | Node.js 18.14 or newer | Python 3.10 or newer |
| Entry point | `query({ prompt, options })` returns an async generator of messages | `query(*, prompt, options=None, transport=None)` returns an async iterator |
| Option names | `allowedTools`, `permissionMode`, `maxTurns`, `maxBudgetUsd`, `settingSources`, `outputFormat`, `persistSession` | `allowed_tools`, `permission_mode`, `max_turns`, `max_budget_usd`, `setting_sources`, `output_format`, `cli_path` |
| Built-in tools | `tools` takes a list of tool names or the `claude_code` preset | `tools` takes a list of names, a preset or `None` |
| Allowed tools | Pre-approves the listed tools; it does not restrict the agent to them | Same behaviour |
| Cost field | `total_cost_usd`, a client-side estimate | Same field and meaning |
| API key | Read from `ANTHROPIC_API_KEY` in the process environment; `.env` files are not loaded | Same |

Neither page says that an empty `tools` list turns the built-in tools off.
Test that before you rely on it.

Most installs ship a native Claude Code binary inside the SDK package. Where
an install skips optional dependencies, the SDK has no binary, and you name
an installed `claude` with `pathToClaudeCodeExecutable` or `cli_path`.
