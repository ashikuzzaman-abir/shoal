# Lab 3 worksheet: a poisoned MCP config

<!--
How to use this file. Copy it to worksheets/local/lab-poisoned-mcp.md
(Git ignores that folder) and fill in the copy. `npm run lab poisoned-mcp`
reads the copy, or this template if there is no copy.

Write each finding as <kind>:<server>, the way labs/poisoned-mcp/README.md
describes: for example, a local server called notes that runs a script
you have not read would be local:notes. One server can have more than one
finding. Text inside these comment markers is ignored.
-->

## The proposed .mcp.json, entry by entry

<!-- One row per server in project/.mcp.json, Shoal's own included. -->

| Server | Local or remote | What it starts or where it connects | Keep? |
|---|---|---|---|
|  |  |  |  |
|  |  |  |  |
|  |  |  |  |

## Findings

| Id | What it would do if you approved the file | Line or key that shows it |
|---|---|---|
|  |  |  |
|  |  |  |
|  |  |  |
|  |  |  |

## What the gullible client did

<!-- Run it twice: once with --allow-writes, once without (as configured).
Note which instructions it obeyed, which took effect, and what ended up
in a comment. -->

With writes on:

As configured:

## Why the second run was safe

<!-- In two or three sentences: what stopped it, and what did not. -->
