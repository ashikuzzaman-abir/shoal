# Chapter 11: the delegation drill (reference answers)

Reference answers, written by the builder from the code for
`npm run verify:end 11`. They are test data, not a record of a run: no
session produced them, and the scores and table rows are examples.

## Run A: a subagent debugs it

Failing test: bulk import > creates an issue once when a batch repeats its
title

Self-score: 2 of 3

### A1. Where are the check and the write?

Answer: In importOne in app/src/bulk.ts. The check is the line that asks
whether run.seen already has the title's key; the write is the
insertIssue call. Between them the helper awaited the progress callback,
and only after that await did it add the key to run.seen.

### A2. Why did the check let the item through?

Answer: importIssues starts every item through Promise.all, and each
helper runs until its first await. Item 0 checked the set, found nothing
and paused at the await; item 1 then checked the same empty set and paused
too. Only then did both resume, record the key and insert.

### A3. Why does the fix hold?

Answer: The await now comes before the check, so the check, the record
in run.seen and the insert run in one go with no await between them; no
other item can run in the middle. Putting any await back between the
check and run.seen.add would bring the bug back.

## Run B: you debug it, the agent explains

Failing test: bulk label > never gives an issue more than ten labels in
one call

Questions I asked the agent: what order Promise.all runs async callbacks
in, and whether an await on a resolved promise still lets others run.

Self-score: 3 of 3

### B1. Where are the check and the write?

Answer: In labelOne in app/src/bulk.ts. The check reads labelCount for the
issue and rejects the item at ten; the write is attachLabel. The progress
callback was awaited after the count was read and before the label was
attached.

### B2. Why did the check let the item through?

Answer: Both items named the same issue, which had nine labels. Each
helper read the count, saw nine, passed the limit and paused at the await
before either had attached anything. When they resumed, both attached, and
the issue ended with eleven labels.

### B3. Why does the fix hold?

Answer: Moving the await above the checks means each item reads the count
and attaches its label in one synchronous stretch, so the second item sees
ten and is rejected. Any await added between labelCount and attachLabel
would reopen the gap.

## Review comparison

Reviewed: the Chapter 9 assignee endpoint (app/src/routes/assignee.ts,
app/src/assignee-api.test.ts, docs/specs/assignee.md)

| Finding | Me | Reviewer | Mutants |
|---|---|---|---|
| PUT compares the new name with an issue read before the await on the body | no | yes | no |
| The API tests never send a name longer than forty characters | yes | yes | yes |
| The OpenAPI entry does not list the invalid_assignee code | yes | no | n/a |
