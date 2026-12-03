# Pilot plan

A pilot answers one question for one team in a few weeks: does working
with an agent, under the rules of this kit, make this team's work better
without making it riskier? It does not answer whether agents are worth
having in general, and it must not be written up as if it did.

This plan is written before the pilot starts and is not changed once it
has. Shoal has no team and has not run a pilot, so the entries below show
the form each answer takes; the parts a team must supply are marked.
`rubric.md` says how the plan is judged.

## The plan

| Row | Entry |
|---|---|
| Metric | Time to a merged change: the elapsed time the Leverage Log records for a task, from `leverage start` to `leverage stop`, where the entry is stopped when the change merges. |
| Baseline | Each participant's own hand-mode entries of the same risk tier, from the weeks before the pilot starts, read from their own logs: [EXAMPLE: the four weeks before the start date]. A participant with too few entries logs by hand first and the pilot waits. |
| Duration | 3 weeks, after a baseline period of its own. |
| Participants | 3 developers: [EXAMPLE: roles or initials, chosen by the team, never ranked]. |
| Success | Time to a merged change is no worse than the baseline for each participant's low-tier work; escaped defects and review minutes are no higher than their baselines; every medium-tier and high-tier change was explained back. Figures are reported as ranges with the number of entries, not as one number. |
| Stop condition | The pilot stops the same day if an agent-authored change that was merged carries a defect that reached a released migration or exposed a secret, or if a participant asks to stop for any reason. It also stops at the end of a week if review minutes per merged change have been above the baseline for two weeks in a row. |

## Scope

- Which repository and which kinds of task: [EXAMPLE: one repository, tasks
  of the low and medium tiers; high-tier tasks only with line review].
- What is out of scope: work with real customer data, anything in
  `data-handling-questions.md` that is still open, and any task a
  participant would rather do by hand.
- Which working modes are used: hand, assisted and delegated, as the
  Leverage Log names them. Delegated runs follow `review-policy.md` in full.

## Schedule

| When | What happens |
|---|---|
| Before week 1 | The workshop (`workshop-90min.md`). Participants install the plugin from the marketplace file and start the Leverage Log. The baseline is read from hand-mode entries. |
| Weeks 1 to 3 | Work as usual under the kit. Entries are stopped at merge. Once a week the group reads the aggregate figures together. |
| After week 3 | A review meeting decides: continue, change the rules and run again, or stop. The decision and the reasons are written down. |

## Who sees what

Each participant owns their log. The group sees pooled figures with the
number of entries, as `measurement-plan.md` describes. No manager sees an
individual's entries unless that person chooses to show them, and
`review-policy.md` forbids using any of it to appraise or rank anyone.

## What the pilot cannot show

Three people over a few weeks is a small sample. Learning effects, the
choice of volunteers and the tasks that happened to come up all push the
figures, and a baseline drifts. Treat a result as a reason to run a better
pilot or to roll out further, never as a measurement of the team's value.
