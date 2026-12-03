## What this changes and why

One or two sentences: the problem, then the change. Link the issue or the
spec.

## Checks

Tick a box only when the line is true. A reviewer may close a pull request
with an unticked box without reading the code.

- [ ] **Provenance.** The section below says which agent and model wrote
  which part, in which working mode (hand, assisted or delegated), or that
  no agent was used.
- [ ] **Tests run.** I ran the commands listed below myself, on this
  branch, and the output below is theirs, not a summary.
- [ ] **Explain-back.** Before asking for review I explained this change, in
  my own words and without the agent, to myself or to a colleague, and I can
  do it again in the review.
- [ ] **Size within the limit.** The diff changes no more lines than the
  limit in `review-policy.md`, lockfiles and generated files aside; if it
  does, it says why it could not be split.

## Provenance

- Agent and model: [EXAMPLE: the product and the model name you used]
- Working mode: [EXAMPLE: hand, assisted or delegated]
- Parts the agent wrote: [EXAMPLE: files or functions, or none]
- Parts I wrote or rewrote: [EXAMPLE: files or functions, or none]

## Tests run

```text
[EXAMPLE: the commands you ran, for instance npm test and npm run typecheck,
and the last lines of their output]
```

## Review level

If this change touches security-relevant code, a migration, money, or
something the tests cannot observe, it needs line review under
`review-policy.md`. Say so here and say where to start reading.

Line review needed: [EXAMPLE: yes, with the file and function to start at,
or no, with the reason]
