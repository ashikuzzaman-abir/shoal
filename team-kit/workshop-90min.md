# The 90-minute workshop

A script for the first session of a pilot. The facilitator needs this file,
the kit and a repository that every participant has cloned and can build.
Each segment heading ends with its length in minutes; the lengths add up to
90, and the checker adds them. Nothing here reports how a real session
went: the script says what to do, not what happened.

Before the session, each participant has run `npm test` and
`npm run typecheck` on a clean clone and has Claude Code installed and
signed in. A participant who has not is paired with one who has.

## Segment 1: Why we are here and what a pilot is (10 min)

- Goal: everyone can say in one sentence what the pilot asks and what it
  does not.
- Facilitator: read `pilot-plan.md` aloud, row by row. Say that it was
  written before anyone has seen a result and will not change during the
  pilot.
- Participants: ask what is unclear. Anything that is unclear is a gap in
  the plan; write it down.
- Output: a list of questions about the plan.

## Segment 2: The paved road (15 min)

- Goal: every participant has the team plugin installed from the marketplace
  file, at the narrow scope its README gives, and can see its skills.
- Facilitator: show `.claude-plugin/marketplace.json` and
  `plugins/shoal-toolkit/`. Explain why the team installs one plugin rather
  than copying files.
- Participants: install it, list the skills, and say what each one is for.
- Output: a working install on every machine, or a named reason it failed.

## Segment 3: The onboarding run, timed (25 min)

- Goal: one person who did not write the kit follows `README.md` and
  `CONTRIBUTING-with-agents.md` from a clean clone to a small, checked
  change, and the group sees where the kit let them down.
- Facilitator: pick a small task whose end can be checked by something the
  agent cannot edit. Start the Leverage Log for it with a task name that
  contains the word onboarding. Say nothing to help unless the participant
  is stuck for more than a few minutes, and note each time you did.
- Participants: the others watch and write down every place the kit was
  unclear, wrong or silent. The person at the keyboard stops the log entry
  when the change is ready for review.
- Output: a timed Leverage Log entry for the onboarding run and a list of
  fixes to the kit.

## Segment 4: Break (5 min)

Nobody works on the task. People refill water and stretch.

## Segment 5: Line review or the ladder (15 min)

- Goal: participants can apply `review-policy.md` to a change they did not
  write.
- Facilitator: show three changes from the repository's history, one that
  needs line review under the policy, one that does not and one that is
  borderline.
- Participants: decide for each, alone, then compare. Disagreement is the
  point; settle it by the policy's words, not by seniority.
- Output: any sentence of the policy that was ambiguous, to be fixed in a
  pull request.

## Segment 6: The pull request (10 min)

- Goal: everyone has filled in `agent-pr-template.md` once.
- Facilitator: walk through the four boxes using the change from segment 3.
- Participants: fill in the template for that change, including the
  explain-back, said aloud to a neighbour.
- Output: one filled template that the group can reuse as an example.

## Segment 7: Data and limits (5 min)

- Goal: the group knows which questions in `data-handling-questions.md` are
  still open and keeps those kinds of work out of the pilot.
- Facilitator: read the open questions and ask who owns each.
- Participants: name an owner for each open question.
- Output: an owner and a date for each open question.

## Segment 8: Close (5 min)

- Goal: everyone knows what happens next, and that nobody's log is anyone
  else's business.
- Facilitator: state the log-data rule of `review-policy.md` in your own
  words. Confirm the start date, the baseline arrangement and the day of
  the weekly reading.
- Participants: each says the first task they will log.
- Output: the start date, and a first task for each participant.
