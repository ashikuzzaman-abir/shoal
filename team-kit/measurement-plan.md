# Measurement plan

This plan says what the pilot records, where each figure comes from, and
how it is reported. It serves `pilot-plan.md` and is bound by
`review-policy.md`. No figure below is a result: Shoal has run no pilot.

## What is measured

| Measure | Where it comes from | How it is read |
|---|---|---|
| Time to a merged change | The elapsed time of a stopped Leverage Log entry | Median and range per risk tier and working mode, with the number of entries |
| Review minutes | `--review-min` on `leverage stop`, entered by the person who reviewed | Median and range per tier and mode, with n |
| Escaped defects | A defect found after merge that traces to a merged change, entered by hand in the retrospective | A count per tier and mode, never a rate from a handful of changes |
| Explain-back | The explain answer on `leverage stop` (yes or no) | The share of entries with yes, with n |
| Cost per merged change | `--cost-usd` on `leverage stop`, or `leverage cost import` for a headless run | Median and range, with the note that the figures are Claude Code's own estimates and not a bill |

Two more figures are worth keeping beside these and are not part of the
success criteria: how fast the work felt compared with the estimate
(`--perceived`) and how often the person stepped in (`--interventions`).
The gap between felt speed and measured speed is a finding in itself.

## How the baseline is taken

Before the pilot, each participant logs their ordinary hand-mode work for
the same tiers they will use in the pilot, so that the comparison is of
the same people on the same kind of work. A baseline from other people, or
from memory, is not a baseline. The baseline is fixed when the pilot
starts and is not recomputed to look better or worse later.

## How it is reported

- Ranges, not one number. Every figure has its median, its smallest and
  largest value and the number of entries behind it.
- Tier and mode are never merged into one multiplier. A single speed-up
  figure averages away the cases that matter: the high-tier work where the
  agent made things slower or riskier.
- A small sample says so. When n is small the report prints the warning
  beside the figure, not in a footnote. [EXAMPLE: the number of entries
  below which the team treats a figure as an anecdote]
- Aggregates only. The group sees pooled figures. Nothing is shown per
  person, per day or per task name, and task text from a log never goes into
  a report.

## What is not measured

Lines of code, number of prompts, tokens used as a measure of effort,
hours at the keyboard and anything that ranks people. These are easy to
count and say nothing about whether the team's work got better. Counting
them would also invite exactly the use that `review-policy.md` forbids.

## Who runs it, and when

[EXAMPLE: one named person, not a manager of the participants, pools the
logs once a week after each participant agrees to share their entries, and
deletes the pooled copy when the pilot review has been held.]
