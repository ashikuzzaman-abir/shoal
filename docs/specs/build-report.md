# Spec: the build report and the matched replication (Chapter 24)

## What it is for

By Chapter 24 your Leverage Log holds every Shoal task you timed. This spec
turns the log into one page you can put in a README, and sets up one fair
comparison: the same kind of fix, once by hand and once with an agent.

The page is aggregates only. It names no task, no day and no person, and it
has no single figure for "how much faster". The Leverage Log (version 0.3.0
or later) writes it; you read it, check it and add your own words around it.

## The matched replication

`app/src/replication.test.ts` holds two failing tests. Each one finds a
small defect in code you have not touched in this chapter, and the two are
built to the same shape: the defect is one comparison, one call away from
the test. Fix one by hand and the other with an agent, in whichever order
you choose, and log each run:

```text
leverage start "replication: <what you are fixing> (hand)" --tier low --mode hand --estimate MIN
leverage start "replication: <what you are fixing> (agent)" --tier low --mode assisted --estimate MIN
```

- The word `replication` must be in each task name; checkpoint 24 looks for it.
- Make your estimate before you read the failing test, and answer how fast it
  felt before the log shows the time.
- Do not edit `app/src/replication.test.ts` or any other test. Change the
  code.
- One pair is not an experiment. It shows you what one fair comparison looks
  like and how much it would take to trust one.

## Annotating the log

Every Shoal entry should say what kind of work it was. Run
`leverage list --repo shoal --unannotated` and add an activity to each:

```text
leverage annotate ID --activity feature|bugfix|refactor|review|config|agent-build|other
leverage annotate ID --outcome merged|abandoned
```

An outcome matters only for cost per merged change; give it where you know it.
Checkpoint 24 wants at least 80 percent of your stopped Shoal entries to
carry an activity.

## Writing the report

```text
npm run leverage -- build-report --repo shoal --out docs/build-report.md
```

The block between `<!-- leverage:begin -->` and `<!-- leverage:end -->`
belongs to the tool: running the command again replaces it, and anything you
write outside the markers stays. What the block holds:

- the repo, how many stopped entries stand behind it, and how many of them
  carry an activity, an outcome and a cost;
- by risk tier and mode: n, then medians with ranges for elapsed minutes,
  measured speedup, perceived speedup and the perception gap, and review
  minutes, interventions, the explain-back count and defects found later;
- by activity: n, elapsed and review minutes, and the cost;
- cost per merged change, by mode.

Every row with fewer than 10 entries is marked `n < 10`, and the warning line
follows the tables. Your own report is yours: it is not committed to the
reference repository, which holds a placeholder line in `docs/build-report.md`.

## Checkpoint 24

`npm run checkpoint 24` checks, in order: the two seeded tests pass (and the
Chapter 14 acceptance suites of the same features still pass); the replication
test file is unchanged; one hand run and one agent run with `replication` in
the task are in the log; 80 percent of your stopped Shoal entries carry an
activity; the report file (`docs/build-report.md`, or the path in
`SHOAL_BUILD_REPORT`) has the marked block; the figures in the block are the
ones `leverage build-report --json` gives from your log now; the block holds
no task text, no single multiplier and a small-sample note beside every
small n; and the rest of the app tests pass.
