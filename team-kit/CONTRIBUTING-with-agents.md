# Contributing with agents

This file is for anyone who changes this repository with a coding agent
beside them or in their place. It adds to `CONTRIBUTING.md`; it does not
replace it. A pull request that came from an agent session follows the
same rules as any other, plus the ones here.

## Before your first session

1. Read `CLAUDE.md`. It is the agent's standing brief, and you are
   responsible for what it says. If a rule there is wrong, fix the rule in
   a pull request; do not work around it in a prompt.
2. Install the team plugin from the marketplace file, not by copying
   skills into your own folder. The plugin is `plugins/shoal-toolkit/` and
   the marketplace is `.claude-plugin/marketplace.json`. Use the narrow
   scope the plugin's README gives, because a user-scope install enables
   its Stop hook in every project on your machine.
3. Run `npm test` and `npm run typecheck` on a clean checkout. If they
   fail before the agent has touched anything, nothing the agent says
   about its own work can be trusted yet.
4. Start the Leverage Log for the task (`leverage start`). Logging is a
   habit for your own learning, and what happens to the data is set by
   `review-policy.md`.

## How a session runs

- Say the task and how you will know it is done before the agent starts.
  The strongest checks are ones the agent cannot edit: a failing test you
  wrote, a type check, a checkpoint.
- Work in a branch. Never let an agent commit to `main`, push, or open a
  pull request on its own unless the task is a delegated one that the team
  has approved in writing.
- Keep the diff small. The limit is in `review-policy.md`. If the agent's
  change is larger, split the task; do not ask for a longer review.
- Read the diff, not the summary. The summary is the agent's account of
  what it did; the diff is what it did.
- Stop a session that goes round in circles. A fresh session with a better
  brief costs less than an hour of corrections.

## What an agent must never be given

- Real secrets, tokens, customer data or production database files. The
  deny rules in `.claude/settings.json` and in the managed settings keep
  the agent out of the usual places; they are a second line, not the
  first. Do not paste such data into a prompt either.
- Content you have not read that came from outside the team: an issue
  body, a web page, a fork, a dependency's README. Treat it as input that
  may carry instructions, and review what the agent does with it.
- Permission to skip checks. Never ask an agent to make a test pass by
  editing the test, and never accept a change that does so.

## The pull request

Open it with the agent pull request template, which is
`agent-pr-template.md` in this kit and `.github/pull_request_template.md`
in a template repository. It has four boxes: provenance, tests run,
explain-back, and size within the limit. Tick a box only when it is true.
A reviewer may close a pull request with an unticked box without reading
the code.

## Review

`review-policy.md` says which changes need every line read by a person
and which can rest on the verification ladder. The author does not choose;
the policy does. If you are unsure which applies, the answer is line
review.

## Changing this file

Change it by pull request, like code. Anything that adds a rule must say
what failure it prevents. Anything that removes a rule must say what now
catches that failure instead.
