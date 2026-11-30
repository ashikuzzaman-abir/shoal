# Chapter 14: the review drill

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

Tier:
Verdict:
Minutes:
Defects:

### PR 2

Tier:
Verdict:
Minutes:
Defects:

### PR 3

Tier:
Verdict:
Minutes:
Defects:

### PR 4

Tier:
Verdict:
Minutes:
Defects:

## After scoring

What did you miss, and what would have caught it? (Optional; not checked.)
