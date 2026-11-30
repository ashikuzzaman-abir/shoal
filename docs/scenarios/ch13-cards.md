# Chapter 13: eight scenario cards

Each card is a need that came up, or could have, while Shoal was built.
For each one, choose the mechanism that fits best: a hook, a skill, a
subagent, an MCP server (`mcp`), a CLI command (`cli`), a plugin, a plain
prompt, or a line in CLAUDE.md (`claude-md`). Write your choice and the
reason on the worksheet, `worksheets/ch13-decisions.md`. Decide all eight
before you read `checkpoints/13/key.json`.

Some cards have one answer that is clearly better and one that is
tempting. Judge what the need is, not which tool is newest.

## Card 1: The conventions every change follows

Since Chapter 5, every change to Shoal follows the same short list: `.ts`
import extensions, no `enum` or `namespace`, dates in UTC only, tests next
to the code, SQL only in `app/src/repo/`. A session that does not know them
writes code that review sends back. They apply to every change, from the
first prompt of every session, and most of them are judgement calls rather
than one test a script could run.

## Card 2: Adding a migration

Three chapters so far have added a migration (priority in Chapter 5,
search in Chapter 7, assignee in Chapter 9), and more are coming. Each
time the same steps apply: find the next number, name the file
`NNNN_snake_case.sql` in `migrations/`, never touch `migrations/applied/`,
write a test against the new column, and move the file into `applied/` as
the release step. The steps are the same every
time, but most sessions never touch the schema at all.

## Card 3: A second opinion on a finished change

After a feature is written, you want it read against its spec and the
conventions by something that has not seen the work being done, cannot
change a file while it reads, and reports findings in the same format each
time, so that you can compare reviews across features.

## Card 4: Read an issue while fixing it

You are in a session in the Shoal repository, fixing issue 42. Claude needs
the issue's body and its comments. `shoal show 42 --json` prints exactly
that. A teammate suggests building something new so that Claude can "talk
to the tracker".

## Card 5: A key must never land in a file

Chapter 6 denies reading Shoal's secret files, but nothing stops a session
from writing a key-shaped string it saw in a log, a paste or a tool result
into a file that then gets committed. This must hold on every write, in
every session, whatever the prompt asks and whatever the model decides.

## Card 6: Search issues from a client with no shell

A product lead uses a desktop chat client that can start local MCP servers
but has no terminal and cannot run commands. She wants to ask about open
issues in her own words, and must not be able to change anything.

## Card 7: Rename one function once

`toDayNumber` in `app/src/dates.ts` should be called `dayNumber`. It is
defined there and used in `app/src/due-labels.ts`. The rename will happen
once, this afternoon, and the tests will show whether it worked.

## Card 8: The toolkit for a second team

Another team is starting a service on a copy of Shoal's code. They want
the same skills, the reviewer, the hooks and the MCP entry, in their own
repository, and they want to pick up Shoal's improvements later without
copying `.claude/` by hand.
