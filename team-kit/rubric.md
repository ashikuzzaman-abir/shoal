# The pilot-plan rubric

A pilot plan is judged on one table, the one in `pilot-plan.md`, and on
the rest of the kit that the plan leans on. The checker reads the same
rules that are written here; a person reading the plan should apply them
too.

## What the table must hold

Each row of the table has a name in the first column and an entry in the
second. The entry may not be empty and may not hold a `[FILL` slot.

| Row | The entry must |
|---|---|
| Metric | Name one measure that the Leverage Log or the repository can give: time to a merged change, review minutes, escaped defects, explain-back rate, or cost per merged change. One, not a list. |
| Baseline | Say where the baseline comes from: the same people, the same kind of work, before the pilot. A baseline is data you already hold or collect first, never a guess. |
| Duration | A whole number of weeks, from two to four. Shorter hides the first-week effect; longer is not a pilot. |
| Participants | A number from two to four, then who they are as roles or initials, never as a ranking. |
| Success | Criteria written before the pilot starts, each one comparing the metric with the baseline, and at least one about quality as well as speed. |
| Stop condition | An event or a reading that ends the pilot early, decided in advance, not a wish to see how it goes. |

## What the plan must not do

- Quote a result. A plan is written before there is one.
- Use a single speed-up number as the success criterion. One number hides
  the spread; the measurement plan says how ranges are reported.
- Compare people. The review policy forbids it, and a plan that ranks
  participants is a plan to break the policy.

## How a plan fails the checker

- A row is missing, or the row name is not one of the six above.
- The duration or the number of participants is outside the range.
- An entry is empty or still has a `[FILL` slot.
