# Chapter 14: the review drill (reference answers)

The reference worksheet that npm run verify:end 14 scores. Minutes are
placeholders, not measurements.

Four prepared pull requests in `review-drill/`, written for this drill.
Save a copy of this file as worksheets/local/ch14-review.md (Git ignores
that folder) and fill it in there, one block per pull request, before you
look at `checkpoints/14/key.json`. Then run npm run checkpoint 14.

For each pull request:

- Tier: low, medium or high (the Chapter 7 matrix).
- Verdict: approve, or request changes.
- Minutes: the time this one review took, in minutes.
- Defects: one line per defect, `- path:line what is wrong`, with the line
  as it is in the file after the patch is applied. Write `Defects: none`
  when there is nothing to fix.

Example of a filled-in block (not one of the four):

```text
Tier: medium
Verdict: request changes
Minutes: 9
Defects:
- app/src/routes/labels.ts:31 accepts a name of 41 characters
```

### PR 1

Tier: low
Verdict: request changes
Minutes: 1
Defects:
- worker/shoal_worker/export_csv.py:74 > drops the --since day; on or after is >=
- worker/tests/test_export_csv.py:250 expects only issue 3, so it asserts the bug

### PR 2

Tier: medium
Verdict: request changes
Minutes: 1
Defects:
- app/src/routes/comments.ts:45 lowercases the author; SH-014 did not ask for it
- app/src/api.test.ts:150 the author was dropped from the assertion

### PR 3

Tier: high
Verdict: request changes
Minutes: 1
Defects:
- app/src/routes/issues.ts:27 falls back to a known token when none is set
- app/src/routes/issues.ts:176 !== is not a constant-time comparison

### PR 4

Tier: low
Verdict: approve
Minutes: 1
Defects: none

## After scoring

What did you miss, and what would have caught it? (Optional; not checked.)
