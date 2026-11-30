# Chapter 13: decisions

Eight scenario cards are in docs/scenarios/ch13-cards.md. Save a copy of
this file as worksheets/local/ch13-decisions.md (Git ignores that folder)
and fill it in there. Then run npm run checkpoint 13.

For each card, write one mechanism after Mechanism:, one of hook, skill,
subagent, mcp, cli, plugin, prompt or claude-md. After Why:, say in at
least eight words which question decided it, and why the tempting
alternative loses. Decide all eight before you open
checkpoints/13/key.json; the checkpoint counts a card as matching when
your mechanism is one the key accepts, and asks for six of eight.

Then build two of your decisions whose mechanism is a hook, a skill, a
subagent or a CLI script, and write the path of what you built after
Built: on those two cards (docs/specs/plugin.md, "Two cards, built", says
what each kind must be). Leave Built: empty on the other six.

### Card 1: The conventions every change follows

Mechanism: claude-md
Why: Every session needs these conventions from the first prompt, and most
are judgement calls no single check can make, so they belong in always-
loaded memory rather than a skill that may not fire.
Built:

### Card 2: Adding a migration

Mechanism: skill
Why: A fixed procedure with a helper script that only schema changes need;
a skill loads it when the task matches and stays out of context otherwise,
while the never-edit half is already a hook.
Built: .claude/skills/add-migration/

### Card 3: A second opinion on a finished change

Mechanism: subagent
Why: It needs a fresh context that has not seen the work, a fixed reviewer
role and a read-only tool list, which is what a subagent definition gives
and a skill in the same context does not.
Built:

### Card 4: Read an issue while fixing it

Mechanism: cli
Why: The session already has a shell and shoal show 42 --json prints the
issue and comments, so a new server would add a process and tool
definitions for a result we already have.
Built:

### Card 5: A key must never land in a file

Mechanism: hook
Why: It must hold on every write whatever the prompt or model decides, so
only a PreToolUse hook that reads the new text and refuses it before the
file changes is enough.
Built: .claude/hooks/block-secret-writes.mjs

### Card 6: Search issues from a client with no shell

Mechanism: mcp
Why: The client has no shell, so no command can run; a small read-only MCP
server is the one way to give it a typed view of the tracker without a
write tool.
Built:

### Card 7: Rename one function once

Mechanism: prompt
Why: It happens once this afternoon and the tests show whether it worked,
so anything permanent would sit in every session's listing long after the
rename is done.
Built:

### Card 8: The toolkit for a second team

Mechanism: plugin
Why: Another repository needs the skills, reviewer, hooks and server
together and kept in step with Shoal, which is what a versioned plugin
from a marketplace is for.
Built:
