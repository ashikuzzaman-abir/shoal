# The review drill (Chapter 14)

Four pull requests against `ch14-start`, each a `pr-N.patch` with a
`pr-N.md` description. They were written by hand for this drill. None was
captured from an agent session, and none is ever merged: the end tag does
not contain them.

Some carry planted defects and at least one is clean. Your job is the
reviewer's: for each one, decide the risk tier and the verdict, and point
at every defect you find, by file and line.

## How to review one

Work on a scratch branch, so `main` never sees the change:

```bash
git switch -c drill/pr-1 ch14-start
git apply review-drill/pr-1.patch
npm test
git diff
```

Read `pr-1.md`, then the diff, then whatever else you need (run the
tests, read the files around a hunk). When you are done:

```bash
git restore --staged --worktree .
git clean -fd -- app worker docs
git switch main
git branch -D drill/pr-1
```

`git clean` removes the files the patch added; check what it lists with
`git clean -nd -- app worker docs` first if you have work of your own in
those folders. In PowerShell the commands are the same.

## Writing it down

Copy `worksheets/ch14-review.md` to `worksheets/local/` and fill in one
block per pull request: the tier (`low`, `medium` or `high`), the verdict
(`approve` or `request changes`), the minutes you spent, and each defect
as `- path:line what is wrong`, with the line number as it is in the file
after the patch is applied (the `+` side of the diff). Write
`Defects: none` for a pull request you would approve as it stands.

Time each review on its own, and log the whole drill in the Leverage Log
with "review drill" in the task name.

## Scoring

`npm run checkpoint 14` compares the worksheet with
`checkpoints/14/key.json`. It passes when the verdict is right on at least
three of the four and at least 60 percent of the planted defects are
located within three lines. Locations that match no planted defect are
counted as false alarms and shown, but do not fail the check: a false
alarm costs review time, which is the point of the drill.

Score yourself only after the worksheet is complete. Reading the key first
turns the drill into a reading exercise.
