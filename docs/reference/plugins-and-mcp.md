# Plugins and MCP

Checked against the Claude Code plugins reference and MCP pages as read on
2026-12-04 (latest release that day: 2.1.336). No session was run.

| Item | Fact | Chapter |
|---|---|---|
| Plugin manifest | `.claude-plugin/plugin.json`, optional. `name` is its only required key. | 13 |
| Plugin layout | `skills/<name>/SKILL.md`, `commands/`, `agents/` and `hooks/hooks.json` at the plugin root | 13 |
| Project MCP file | `.mcp.json` with one top-level key, `mcpServers` | 12 |
| Variable expansion | `${VAR}` and `${VAR:-default}` in command, args, env, url and headers | 12 |
| Tool names | `mcp__<server>__<tool>`; a server a plugin bundles is named `mcp__plugin_<plugin>_<server>__<tool>`. Hook matchers can use `mcp__<server>__.*`. | 12 |
| Scope precedence | local, then project, then user, then plugin-provided | 12 |
| Output limit | `MAX_MCP_OUTPUT_TOKENS` sets it; the default is 25,000 tokens | 12 |
| Tool search | On by default: only tool names load at session start | 12 |

The package Shoal's MCP server uses is `@modelcontextprotocol/sdk` 1.32.2,
the version Shoal pins, checked on 2026-11-30. The Python package `mcp` was
at 2.3.0 on PyPI on 2026-12-04; that release is dated 2026-10-02.
