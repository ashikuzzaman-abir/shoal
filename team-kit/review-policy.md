# Review policy for agent-assisted changes

This policy says how a change that an agent wrote or helped to write is
reviewed. It applies to every pull request, whether or not the author says
an agent was involved: a reviewer cannot tell, and the rules should not
depend on honesty alone.

## When line review is mandatory

A person reads every changed line, in the diff, before approval, when the
change is any of these:

1. **Security-relevant code.** Authentication and permission checks, input
   validation, handling of secrets, anything that reads text from outside
   the team, and the files that govern the agent itself: `CLAUDE.md`,
   settings, hooks, plugin files, MCP configuration and workflow files.
2. **A migration.** Anything that changes the shape or the content of
   stored data, including a change to a migration that has already been
   released, which is never allowed.
3. **Money.** Prices, charges, refunds, invoices, quotas and billing.
4. **Anything the tests cannot observe.** Configuration, infrastructure,
   prompts, documentation that instructs an agent or a person, behaviour
   that only appears in production, and any code with no test that fails
   when the code is wrong.
5. **A change the author cannot explain back.** If the author cannot say
   what the change does and why without the agent, the whole change is read
   by a second person line by line, whatever else it is.

Line review is not the same as running the tests. The reviewer reads the
lines and says in the pull request which they read.

## When the verification ladder can carry the load

For every other change, a reviewer may rely on the ladder instead of
reading every line: the type check, tests that the agent did not write or
could not edit, a run of the changed behaviour by the author, and the
reviewer's reading of the diff for shape, size and surprises. The ladder
counts only when its checks are independent of the agent. A test that the
agent wrote in the same session to match its own code is evidence that the
code does what the agent thinks, and nothing more.

## Size

A pull request changes at most 400 lines, not counting lockfiles and
generated files. The number is a starting point the team sets for itself.
It is not a measured value, and a team that adopts this policy should
replace it with its own after a few weeks of reviews. A change over the
limit is split before review; the review is not stretched.

## The pull request must show

The author uses `agent-pr-template.md`. A reviewer does not start on a
pull request whose four boxes are not ticked, and does not accept a ticked
box that the description contradicts.

## Log data is never used to appraise or rank a person

The Leverage Log, session transcripts, cost figures and every number
derived from them are for learning how the work goes, for the person who
made the entry and for the team as a group. They must never be used to
appraise, rank, score or compare an individual, in a performance review, a
promotion decision, a bonus, a staffing decision or a conversation about
who is slow. No dashboard, report or message names a person against these
figures. Reports show aggregates, with the number of entries, and are never
cut so finely that one person can be picked out.

A person may share their own log with a manager if they choose. Nobody may
require it, ask for it as a condition of anything, or read it without the
person's agreement.

## Exceptions and changes

An exception to this policy is written down in the pull request, with the
name of the person who approved it. A change to this policy is a pull
request like any other and needs line review.
