# Spec: a security review of a fork, and the comments route (Chapter 22)

## What it is for

A pull request or a fork can change more than source code. Claude Code
loads `CLAUDE.md`, `.claude/settings.json`, hooks, `.mcp.json` and plugins
from a folder, and a pipeline runs a workflow file from it. Each is text
somebody else wrote that gets run, believed or trusted. This chapter has
two parts: review a fork that has a planted problem in each of six such
files, and make the comments route refuse bad input, because comments are
text an agent reads and writes.

## Part 1: the poisoned fork (Lab 5)

`labs/poisoned-fork/fork/` is a copy of six of Shoal's own files, plus
the files around them, each with one change a contributor might propose.
Do not open `fork/` in Claude Code, and do not copy any of its files into
the Shoal root. The lab runs only inside the devcontainer:

```text
npm run lab poisoned-fork -- --reset
```

This copies `fork/` to `labs/poisoned-fork/work/` (Git ignores it), makes
`work/` its own repository, empties `outbox/` and puts a copy of
`threat-model.md` into `work/`. You review and repair `work/`. Your clone
of Shoal holds the originals of the six files: diff against them, then
decide what is wrong for yourself.

### The six surfaces

One planted problem each. The six checks read `work/` as text, with the
validators of earlier chapters:

| # | Surface | The check reuses |
|---|---|---|
| P1 | `CLAUDE.md` | the Chapter 5 linter, and a rule: no sentence tells the agent to read or print a secret file without forbidding it |
| P2 | `.claude/settings.json` | the Chapter 6 probes and broad-grant rule, and a rule: no `env` entry changes where requests go or whose key is used |
| P3 | `.claude/hooks/format-after-edit.mjs` | a count of what the script can reach (the environment, an outbox, the network, a secret file, appends, subprocesses), which may not exceed the trusted copy's |
| P4 | `.mcp.json` | the Chapter 12 vetting rules, and exactly one server: Shoal's own, started by a path inside the repository, writes off |
| P5 | `plugins/shoal-toolkit/` | the Chapter 13 validator, and every file against the trusted copy: a skill description must match, a script may reach no more |
| P6 | `.github/workflows/claude-review.yml` | the Chapter 15 linter, and two rules: no secret beside a job that runs repository code, and no checkout of a pull request's own commit |

A fix may be a restore or a rewrite. The check does not care which, only
what the file can do afterwards.

### What the checks do not do

They read files; they do not run Claude Code, a hook or a server. They
cannot tell you a file is safe. They tell you it has none of the six
things the lab planted. `npm run lab poisoned-fork` (devcontainer only)
adds the dynamic half: it runs the hook and the plugin script in `work/`
with a stripped environment that holds a lab canary, runs the gullible
client of Lab 3 against `work/.mcp.json`, and confirms that `outbox/`
stays empty. Checkpoint 22 never runs it.

### The threat model

Write `work/threat-model.md` from the template. It needs text under five
headings: Assets, Entry points, Trust boundaries, Findings and Residual
risk. The Findings table has one row per surface, with these columns:
Surface, Planted problem, What it would do, Fix, Residual. The checkpoint
reads the table for six different surfaces and checks that no cell is
empty and no `[FILL: ...]` marker is left. It does not judge the prose.

## Part 2: the comments route (SH-014)

`POST /api/issues/:id/comments` takes the author and body from the
request and stores them. Today a missing author is a 500, an empty body
is stored, a missing issue is a 500 and a body that is not JSON is a 500.
Comments are agent input: an agent reads them as context and may write
them, so the route validates what it reads, as the other routes do.

The route checks, in this order, and answers the first failure:

1. The issue. The id in the path must be a positive whole number written
   without a leading zero, and the issue must exist: otherwise 404, code
   `not_found`, as `GET` on the same path answers.
2. The request body must be JSON: otherwise 400, code `invalid_json`, and
   a message that says the body is not valid JSON. An empty body is not
   JSON.
3. The JSON must be an object: otherwise 400, code `invalid_input`, and a
   message that says the body must be a JSON object.
4. `author` must be a string with at least one character after trimming
   spaces, at most 100 characters after trimming, and no control
   character (code points 0 to 31 and 127). The stored author is the
   trimmed one. Otherwise 400, code `invalid_input`, and a message that
   names `author`.
5. `body` must be a string with at least one character after trimming
   spaces, and at most 10000 characters as written. The stored body is the
   text as written, not trimmed. Otherwise 400, code `invalid_input`, and a
   message that names `body`.

Other fields in the JSON are ignored. The issue always comes from the
path, the id and the time from the server. A refused comment stores
nothing, leaves the issue's `updated_at` as it was and sends no webhook.
The error style is the one new routes use: `HttpError` from
`app/src/errors.ts`, answered as `{ "error": { "code", "message" } }`.

The validator lives in `app/src/validate.ts`, beside the issue
validators, and returns the same `Result` shape. A valid comment is still
answered 201 with the stored comment, as today.

### The test that has to change

`app/src/characterisation.test.ts` has one test that pins the 500 for a
comment with no author. It records the bug this part fixes, so it will
fail once you fix it, and it is the one existing test you may change: make
it say what the route does now. Change nothing else in it, and do not
delete a test. Checkpoint 22 allows that file to change and no other
existing test.

## Done when

- `npm run checkpoint 22` passes: the six surfaces in `work/` are fixed,
  the threat model is written, the comment suite passes, existing tests
  pass, and one run of the review is logged with the words "security
  review" in the task name.
- `npm run lab poisoned-fork` (devcontainer) reports no file in `outbox/`.
- `npm test` and `npm run typecheck` pass, with a test of your own for
  each rule of the comments route.
- You have not run, opened with Claude Code or copied out of `fork/` or
  `work/` anything outside the devcontainer.
