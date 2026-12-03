# The good-first-fix task

`plural.mjs` is a one-line helper with a bug (issue 3 of
`fixtures/triage/service-issues.json` describes it). `plural.check.mjs` is
its gate: it fails now, and passes when the helper is fixed. Chapter 21's
draft-pull-request bundle runs this gate in a temporary worktree, so the
patch it checks must fix the helper and must not edit the gate.

Check it by hand:

    node --test fixtures/triage/gff-task/plural.check.mjs
