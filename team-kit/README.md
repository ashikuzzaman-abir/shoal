# The team kit

This folder is what a team needs to bring a coding agent into a repository
on purpose: how people work with it, what the organisation enforces, how a
pull request shows its provenance, when a human must read every line, how
a pilot is run and measured, which questions to settle about data, and a
90-minute workshop for the first session. It is Markdown and JSON. Nothing
in it runs.

This copy is filled in for Shoal, the repository this kit lives in. Shoal
has no team, so every figure that a team must supply from its own work is
either left out or marked `[EXAMPLE: ...]`. An example shows the form of an
answer; it is never a result, and it is never a number somebody measured.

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
| `rubric.md` | How a pilot plan is judged. |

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

1. Copy the files of this folder into a new repository, in the places
   below. Use the folder only as the source; the new repository will not
   have `team-kit/` in it.
2. Put `agent-pr-template.md` at `.github/pull_request_template.md`. That
   is one of the places where GitHub looks for a default pull request
   template.
3. Put `CONTRIBUTING-with-agents.md` at the repository root and link it
   from `CONTRIBUTING.md` and from `CLAUDE.md`.
4. Deploy `managed-settings.example.json` through your own tooling, as the
   file `managed-settings.json` in the system folder of each machine, or as
   the same JSON through your device management. It does not belong in the
   repository the agent works in; the copy there is a reference.
5. Keep `review-policy.md`, `pilot-plan.md`, `measurement-plan.md` and
   `data-handling-questions.md` in a `docs/` folder of the template, so that
   they are versioned with the code they govern.
6. On GitHub, open the repository's Settings and tick Template repository.
   Anyone who can see the repository can then create a new one from it.
   A repository made from a template has its own history, unrelated to the
   template's, so changes to the kit do not flow to existing projects;
   decide who carries an update across, and how, before the first copy.
7. Add the marketplace to the template's `.claude/settings.json` under
   `extraKnownMarketplaces`, and enable the plugin under `enabledPlugins`.
   Each person is asked to trust the folder first; until they do, allow
   rules and marketplaces from that file do not apply.

Whether your plan or your organisation allows a feature named here is a
question for the people who own the contract.

## The managed settings

JSON has no comments, so this is where `managed-settings.example.json` is
explained. A managed file sits above every other settings level: nothing in
a developer's own files or in `--settings` overrides a key it sets.

| Key | What the example does with it |
|---|---|
| `permissions.deny`, `ask`, `allow` | The same lists as this repository's `.claude/settings.json`: the secret files and the database denied, `git push` denied, the network and installs asked about, only the test, type-check and read-only git commands allowed. |
| `permissions.disableBypassPermissionsMode` | `"disable"` removes the mode that skips every prompt. |
| `allowManagedPermissionRulesOnly` | `true`: rules in user, project and local files are ignored, so the lists above must be complete. A developer can no longer add an allow rule of their own; that is the cost. |
| `strictKnownMarketplaces` | The one marketplace that plugins may come from, here this repository. Replace it with your own. |
| `companyAnnouncements` | A message shown at the start of a session. |

Keys a team often adds, and Shoal leaves out because each needs a value
only the team has: `forceLoginMethod` and `forceLoginOrgUUID`,
`requiredMinimumVersion`, `allowManagedMcpServersOnly` with
`allowedMcpServers`, `allowManagedHooksOnly`, the `sandbox` block and
`cleanupPeriodDays`.

The file goes in the system folder of each machine:
`/Library/Application Support/ClaudeCode/` on macOS, `/etc/claude-code/` on
Linux and WSL, and `C:\Program Files\ClaudeCode\` on Windows. These keys and
paths were checked against the Claude Code documentation on 2026-12-04 and
change between releases: check them again before you deploy, and run
`/status` on one machine to see that the policy applied.

## Marks in the files

- `[FILL: ...]` marks a gap in a template that you must close. This copy
  has none left; checkpoint 23 fails while any remains.
- `[EXAMPLE: ...]` marks a value that shows the form of an answer and must
  be replaced by a real one from your team. This copy keeps them, because
  Shoal has no pilot to supply them.

## Check the kit

```text
npm run checkpoint 23
```

The checker reads these files as text and tests the rules in `rubric.md`.
It does not know whether a policy is wise, whether a pilot is fair or
whether your lawyers agree with the answers. It checks that the kit is
complete and says what it must say.
