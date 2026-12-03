# The team kit

This folder is what a team needs to bring a coding agent into a repository
on purpose: how people work with it, what the organisation enforces, how a
pull request shows its provenance, when a human must read every line, how
a pilot is run and measured, which questions to settle about data, and a
90-minute workshop for the first session. It is Markdown and JSON. Nothing
in it runs.

You fill it in. Every gap is marked `[FILL: ...]` and says what belongs
there. Your team is the one that has to answer: a kit full of someone
else's answers is not a policy. Shoal is the example repository, so you
fill the kit in for Shoal, and anything a real team would have to supply
from its own work, such as a name, a number from its own log or a date,
you leave out or mark `[EXAMPLE: ...]`. An example shows the form of an
answer. It is never a result and never a measured number.

## The files

| File | What it is for |
|---|---|
| `CONTRIBUTING-with-agents.md` | The rules for a person who works with an agent in this repository. |
| `managed-settings.example.json` | The settings an organisation enforces on every machine. |
| `agent-pr-template.md` | The pull request description for agent-assisted work: four boxes. |
| `review-policy.md` | When line review is mandatory, and what log data may never be used for. |
| `pilot-plan.md` | One pilot: metric, baseline, duration, participants, success, stop. |
| `measurement-plan.md` | What is measured during the pilot, from what, and how it is reported. |
| `data-handling-questions.md` | Questions to settle with whoever owns data and contracts. |
| `workshop-90min.md` | A timed script for the first team session. |
| `rubric.md` | How a pilot plan is judged. Already complete; do not edit it. |

## The paved road

Do not hand every developer a blank page. The kit points at one finished
route into the agent:

- The plugin is `plugins/shoal-toolkit/`: skills, the review subagent,
  hooks and the MCP server entry that a Shoal clone already uses.
- The marketplace file is `.claude-plugin/marketplace.json`. It lists the
  plugin with a relative source, so one repository serves as both the code
  and the place people install the plugin from.

Both are generated from `.claude/` and `.mcp.json` with
`npm run plugin:build`; change the source, never the generated copy.
`npm run checkpoint 13` validates them, and checkpoint 23 runs the same
validators again, so a kit that points at a broken plugin fails.

## Turn the folder into a template repository

A template repository is a repository that people copy to start a new one.
It suits this kit because every new project of the team then starts with
the same files.

[FILL: the steps, in order, to turn this folder into a template repository:
where each file goes in the new repository, which file needs deploying
outside the repository, where the pull request template must be placed for
GitHub to use it, which setting marks a repository as a template, and what
a copy does and does not inherit from the template. Check the GitHub
documentation for the template repository setting and for pull request
templates; do not write them from memory.]

## The managed settings

[FILL: explain `managed-settings.example.json` key by key, because JSON has
no comments: what each key does and the cost of setting it, which keys a team
often adds but this file leaves out because each needs a value only the team
has, and where the file goes on macOS, Linux and Windows. Check every key and
path against the current Claude Code documentation and say when you did.]

## Marks in the files

- `[FILL: ...]` marks a gap in a template that you must close.
  Checkpoint 23 fails while any remains.
- `[EXAMPLE: ...]` marks a value that shows the form of an answer and must
  be replaced by a real one from your team. It is allowed to stay.

## Check the kit

```text
npm run checkpoint 23
```

The checker reads these files as text and tests the rules in `rubric.md`.
It does not know whether a policy is wise, whether a pilot is fair or
whether your lawyers agree with the answers. It checks that the kit is
complete and says what it must say.
