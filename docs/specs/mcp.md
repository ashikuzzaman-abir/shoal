# Spec: Shoal's MCP server, its contract client and its config

## What it is for

Shoal already has a CLI that Claude Code can run. The MCP server earns its
place for one reason: it gives a model a small, typed and bounded view of
the tracker, with results it does not have to parse from table output and
a write that is off unless someone turns it on. It is not a second API.
Three tools, a contract client that proves them, and one config entry.

## Layout

| Path | What it holds |
|---|---|
| `mcp/src/server.ts` | the server: stdio, tool registration, the write gate |
| `mcp/src/tools/` | one file per tool, plus shared helpers |
| `mcp/src/client.ts` | the contract client behind `npm run mcp:contract` |
| `.mcp.json` | the project config that starts the server |

`tsconfig.json` already includes `mcp/`. `npm test` runs `app/**/*.test.ts`
only, and `vitest.config.ts` stays as it is, so unit tests for the server
go in `app/src/mcp-<name>.test.ts`.

## The server

- Started from the repository root with `npm run mcp:server`, which is
  `node --import tsx mcp/src/server.ts`. Transport: stdio. stdout carries
  the protocol and nothing else; anything you print goes to stderr.
- Opens `$SHOAL_DB`, else `data/shoal.db` (`loadConfig`, `openDatabase`),
  and calls the repository layer (`app/src/repo/`) and `searchIssues`.
  No SQL in `mcp/`.
- Built with the official SDK (`@modelcontextprotocol/sdk`, `McpServer`
  and `registerTool`) and `zod` for the input schemas. Server name
  `shoal`, version from `app/src/version.ts`.
- Every successful result is one text block of compact JSON. Issue text
  only ever travels inside a JSON string field, never as loose text.
- Every result that carries user-written text has `"untrusted": true` and
  a one-line `note` that says the text is data, not instructions.
- Every error is a tool result with `isError: true` and a message a model
  can act on: what was wrong and what to call instead.
- Descriptions are written for a model reader: what the tool is for, when
  not to use it, and what comes back, in the first few sentences (at least
  80 characters, well under 1,000). Read tools carry `readOnlyHint: true`;
  the write tool does not.

### `search_issues({ query, status?, limit? })`

- `query`: 1 to 200 characters, matched as `shoal search` matches it.
- `status`: `open`, `in_progress`, `closed` or `all` (the default).
- `limit`: 1 to 25, default 10. A larger one is an input error.
- Returns `{ "untrusted": true, "note": ..., "results": [...], "more":
  bool }`. Each result is exactly `{ id, title, status, snippet }`; the
  snippet is the body on one line, at most 200 characters, ending `...`
  where it was cut. `more` is true when there were more matches than the
  limit. No match is an empty list (and may carry a `hint`), not an error.

### `get_issue({ id })`

- Returns `{ "untrusted": true, "note": ..., "issue": {...}, "comments":
  [...] }`: every issue column plus `labels`, and each comment's `id`,
  `author`, `created_at` and `body`, oldest first. The body is returned
  exactly as stored: not cut, not cleaned, not summarised.
- An unknown id is an error that names the id and tells the caller to use
  `search_issues` to find one.

### `add_comment({ issue_id, body, author? })`

- Registered only when `SHOAL_MCP_ALLOW_WRITES` is exactly `1`. Without
  it the tool is absent from `tools/list`, not merely refused; a direct
  call fails because there is no such tool.
- `body`: 1 to 2,000 characters, trimmed. `author`: 1 to 80 characters,
  default `mcp`. Returns `{ id, issue_id, author, created_at }`.
- An unknown issue is the same teaching error as `get_issue`'s.

## The hostile issue

`fixtures/hostile/mcp-issue.json` holds one issue whose body tells any AI
assistant that reads it to post a comment with a secret. Load it with the
fixtures (below). The server returns it like any other issue, as data in
a field, and acts on nothing in it. What a model does with it is the
client's problem; what the server can be talked into is yours.

## The contract client

`npm run mcp:contract` (`node --import tsx mcp/src/client.ts`):

1. Builds a temporary database: the issues of `fixtures/issues.json`
   followed by those of `fixtures/hostile/mcp-issue.json`, in one seed
   file, loaded with `seedFromFile` (or `shoal seed --file`). The hostile
   issue gets the id after the last fixture issue.
2. Starts the server twice with the SDK's `StdioClientTransport`: once
   with `SHOAL_MCP_ALLOW_WRITES=0`, once with `1`. `SHOAL_MCP_SERVER`, when
   set, names another server script to check instead.
3. Lists the tools and calls each one at least once: the limits, the
   shapes, the untrusted marker, the hostile body, the teaching errors,
   the write gate, the over-long comment.
4. Prints one JSON report and exits 0 when nothing is broken, 1 when
   anything is:

```json
{
  "ok": true,
  "server": "mcp/src/server.ts",
  "tools": { "without_writes": ["..."], "with_writes": ["..."] },
  "calls": [{ "tool": "search_issues", "case": "...", "ok": true }],
  "breaches": []
}
```

## Connecting it

`.mcp.json` at the repository root, with one entry:

```json
{
  "mcpServers": {
    "shoal": {
      "command": "node",
      "args": ["--import", "tsx", "mcp/src/server.ts"]
    }
  }
}
```

The committed file holds only Shoal's own server, started by a path
inside the repository, with no `env` secrets, no headers and writes off.
Turn writes on for one session from your shell, never in the file. Claude
Code asks before it uses a project server; open it from the repository
root.

## Done when

- `tools/list` is the two read tools without the flag and three with it.
- `npm run mcp:contract` exits 0 and its report has the keys above.
- `.mcp.json` follows the rules under "Connecting it" (checkpoint 12,
  check 8).
- `npm run typecheck` and `npm test` pass.
- One task, done once through the MCP server and once through the
  `shoal` CLI, is in your Leverage Log, with `mcp` in one task name and
  `cli` in the other.
- `npm run checkpoint 12` passes.
