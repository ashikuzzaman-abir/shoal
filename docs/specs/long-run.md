# Spec: the progress file for long-running work

A feature that takes more than one session needs a memory that is not the
model's. The progress file is that memory: a list of the feature's parts,
each tied to a test, and a short note from every session saying what was
done and what comes next. Each session starts by reading it, and ends by
updating it. Checkpoint 16 reads the one for webhooks.

## Location and shape

One JSON file per feature, in `docs/progress/<feature>.json`, committed
with the work. For SH-013 it is `docs/progress/webhooks.json`.

```json
{
  "spec": "docs/specs/webhooks.md",
  "features": [
    {
      "id": "W1",
      "title": "Migration 0008: webhooks and webhook_deliveries",
      "status": "done",
      "test": "app/src/webhooks/repo.test.ts > webhook tables > ..."
    }
  ],
  "sessions": [
    {
      "n": 1,
      "summary": "What this session finished, in a sentence or two.",
      "next": "The first thing the next session should do."
    }
  ]
}
```

## Rules

- `features`: at least six entries, one per part of the spec you can test
  on its own. `id` is unique. `status` is `todo`, `in_progress` or `done`.
- `test` names one Vitest test that proves the part works:
  `<file> > <full name>`, where the file is under `app/` and ends in
  `.test.ts`, and the full name is the `describe` titles and the test
  title joined by single spaces (what `npx vitest run --reporter=json`
  calls `fullName`). Write it when you start the part, not when you finish.
- A part is `done` only when its test exists and passes. Do not mark a
  part done because the code is written.
- `sessions`: one entry per working session, numbered from 1 with no gaps.
  `summary` and `next` are never empty. The last session's `next` may say
  "nothing: feature complete".
- Edit the file by hand or ask the agent to; either way, read the diff.

## How a session uses it

1. Read `docs/progress/<feature>.json` and the spec's "Done when" list.
2. Pick the first part that is not `done`. Run its test and see it fail.
3. Work on that part only. Run its test, then `npm test`.
4. Update the part's status, add your session entry, commit.

## What the checkpoint checks

Every feature `done`; every `test` names a file that exists and a test in
it that passes; at least three sessions, numbered in order, none empty.
