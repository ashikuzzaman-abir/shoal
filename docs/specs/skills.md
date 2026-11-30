# Spec: two project skills

This spec says what each skill must encode, not how to word it. Write each
one as `.claude/skills/<name>/SKILL.md`, with YAML frontmatter at the top
and any extra files beside it. `npm run checkpoint 09` validates both.

## What every skill here must satisfy

- Frontmatter between `---` lines on the first line of the file, valid
  YAML. `name` equals the folder name, lowercase words joined by hyphens,
  at most 64 characters. `description` is one string of at most 1024
  characters, with no `<` or `>`.
- Only keys Claude Code documents for skills. Claude Code ignores a key
  it does not know, so a misspelt one fails silently; the checkpoint treats
  it as an error.
- The body after the frontmatter is at most 500 lines; detail goes in
  linked files, which Claude reads only when it needs them.
- Every file the body links to exists, relative to the skill's folder, and
  every bundled `.mjs` script passes `node --check`. Scripts use only Node's
  standard library and run the same in PowerShell, Git Bash and a POSIX
  shell.

## The description is the trigger

Claude decides whether to load a skill from its description alone. The
`add-endpoint` description must name the action and when to use it, with
at least two of the trigger words below, which are the words people
actually type. `release-notes` is invoked by hand, so its description is
never in Claude's context; it is what the `/` menu shows, and it still
names the action and what the skill writes.

| Skill | Action words (one or more) | Trigger words |
|---|---|---|
| `add-endpoint` | add, create, build | two or more of: endpoint, route, API, OpenAPI, handler, HTTP |
| `release-notes` | write, draft, update | one or more of: release notes, changelog |

## add-endpoint

When someone adds or changes an HTTP route under `/api`. It must encode
Shoal's pattern, as the existing routes follow it:

1. The rules for the new value in their own module, `app/src/<name>.ts`,
   with an error class and one shared message (as `labels.ts` and
   `priority.ts` do), and its unit tests beside it.
2. SQL only in a function in `app/src/repo/`, through `db.prepare` with `?`
   parameters. A schema change is a new migration, released as the last
   step.
3. The route in `app/src/routes/`, registered in `app/src/app.ts`, which
   throws `HttpError(status, code, message)` and never returns a new
   `{ error: string }` body.
4. A colocated test, `app/src/<name>-api.test.ts`, using the helpers in
   `app/src/testing.ts`: success, each error code and message, and the
   effect on `updated_at`.
5. An entry for each new route, and each new issue field, in
   `docs/api/openapi.json`; `app/src/openapi.test.ts` checks it.
6. The CLI and web changes the spec asks for, then the checks:
   `npm test`, `npm run typecheck`, the chapter's checkpoint.

It bundles a checklist (`checklist.md`) and a script,
`scripts/new-route.mjs`, that prints a skeleton for one route (the route,
the validation module and the test), so the agent starts from the pattern
instead of from memory. The script prints; it writes no files.

## release-notes

When someone writes release notes or a changelog entry for a tag. It must:

- Run its bundled `scripts/changes-since.mjs`, which lists the commits
  since the previous tag (or since a tag given as an argument), each with
  its date and the files it touched.
- Write the entry in `CHANGELOG.md`, newest first, headed with the chapter,
  the tag the list starts from and the date, in a few plain lines.
- Describe only changes the commits show: no invented features, no
  marketing words.
- Be invoked by hand only (`/release-notes`; set
  `disable-model-invocation: true`), because writing a changelog is a
  deliberate step, not something to start on a guess.

## Done when

- Both skills pass checks 1 and 2 of `npm run checkpoint 09`.
- `worksheets/ch09-triggers.md` (your copy in `worksheets/local/`) has five
  rows: three requests that should load `add-endpoint`, two that should
  not, each with what you saw.
