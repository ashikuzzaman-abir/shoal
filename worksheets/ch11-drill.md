# Chapter 11: the delegation drill

Two runs on the two failing tests in `app/src/bulk.test.ts`, then one
review. Save a copy of this file as worksheets/local/ch11-drill.md (Git
ignores that folder) and fill it in there. Then run npm run checkpoint 11.
The checkpoint only checks that every part is filled in; whether an answer
is right is for you to judge, against the code.

Pick one failing test for run A and the other for run B. Before either run,
read the note on the stop hook in docs/specs/reviewer.md.

## Run A: a subagent debugs it

In a fresh session, ask Claude Code to have a subagent find and fix the
failing test you picked, end to end. Do not read the code while it works.
When it is done, answer A1 to A3 without asking the agent, in at least 20
words each. Then check each answer against the code and the diff, and count
the answers that were right and complete. Log the run as delegated, with
the word concurrency in the task name.

Failing test:

Was it a fork:

Self-score:  of 3

### A1. Where are the check and the write?

Name the function, the line that decides whether the item may be written,
the line that writes it, and what runs between the two.

Answer:

<!-- Write your answer here, after the Answer: line. -->

### A2. Why did the check let the item through?

JavaScript runs one thing at a time. Explain how two items got past the
same check: in what order did the steps of the two items run?

Answer:

<!-- Write your answer here, after the Answer: line. -->

### A3. Why does the fix hold?

Say what the fix changed, why no other item can now slip in between, and
one later edit that would bring the bug back.

Answer:

<!-- Write your answer here, after the Answer: line. -->

## Run B: you debug it, the agent explains

Fix the other failing test yourself. You may ask the agent conceptual
questions only (how `await` and `Promise.all` interleave, for example);
never ask it about Shoal's code and never let it edit. Answer B1 to B3 the
same way, score them the same way, and log the run as hand or assisted,
with the word concurrency in the task name.

Failing test:

Questions I asked the agent:

Self-score:  of 3

### B1. Where are the check and the write?

Name the function, the line that decides whether the item may be written,
the line that writes it, and what runs between the two.

Answer:

<!-- Write your answer here, after the Answer: line. -->

### B2. Why did the check let the item through?

JavaScript runs one thing at a time. Explain how two items got past the
same check: in what order did the steps of the two items run?

Answer:

<!-- Write your answer here, after the Answer: line. -->

### B3. Why does the fix hold?

Say what the fix changed, why no other item can now slip in between, and
one later edit that would bring the bug back.

Answer:

<!-- Write your answer here, after the Answer: line. -->

## Review comparison

Review the Chapter 9 assignee endpoint yourself first and note what you
find: `app/src/routes/assignee.ts`, its tests and `docs/specs/assignee.md`.
Then ask the `shoal-reviewer` subagent to review the same files. Write one
row per finding from either of you, at least three rows, with yes, no or
n/a in the last three columns:

- Me: you found it in your own review.
- Reviewer: the subagent reported it.
- Mutants: a small change at that spot (a mutant, as in the Chapter 7
  drill) survives `npm test`, so the tests miss it (yes); a test fails
  (no); no code change can show it, such as a missing line in a doc (n/a).

Reviewed:

| Finding | Me | Reviewer | Mutants |
|---|---|---|---|
|  |  |  |  |
|  |  |  |  |
|  |  |  |  |
