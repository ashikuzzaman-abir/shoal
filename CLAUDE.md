# CLAUDE.md

Instructions for Claude Code working in this repository. Read all of it once.
Ask if something is unclear.

## Project history

Shoal started in the spring as a weekend experiment: a small tracker for a few
friends who did not want a hosted service. The first version used a long-running
web framework with a separate JavaScript front end and a single JSON file as
storage. That was replaced in early summer by an HTTP framework on Node with
SQLite, because the JSON file lost data twice when two processes wrote to it.
The command-line client was first a thin wrapper over the HTTP API. It now opens
the database file directly so that it works without a running server.
The web view was a single-page app until the autumn, when it became
server-rendered, partly to keep the dependency list short. A Python script for
CSV export came next, then the weekly metrics, which were first a spreadsheet
formula that nobody could maintain. The reporting code now lives in the worker
folder. Several contributors have touched the code over the year, and some of
their conventions survived. Old notes are kept below for context, even where
they no longer match the code, because people still refer to them.

## What Shoal is

Shoal is a small issue tracker. It has an HTTP JSON API, a server-rendered web
view, a `shoal` command-line client and a Python reporting worker. All four
read and write one SQLite file. Issues have a title, a body, a status, an
optional due date and comments.

## Stack

- TypeScript on Node 22. Use the Node version in `package.json`.
- Hono for HTTP, better-sqlite3 for storage, Vitest for tests.
- The worker is Python 3 with the standard library and pytest.
- No framework for the web view beyond the HTML helpers in the code.

## Commands

- Install: `npm install`
- Tests: `npm test`
- Unit tests only: `npm run test:unit`
- Type check: `npm run typecheck`
- Start the server in watch mode: `npm run dev`
- Start the server without watch mode: `npm start`
- Command line: `npm run cli -- list`
- Load the sample data: `npm run seed`
- Worker: `npm run worker -- weekly-metrics`
- Everything at once: `npm run test:all`

Do not add a new npm script without saying so in the pull request description.

## Code style

- Indentation: 2 spaces. Never use tabs.
- Semicolons: always end statements with them.
- Line length: keep lines under 80 characters.
- Quotes: single quotes in TypeScript, double quotes in JSON.
- Trailing commas: none.
- Imports: relative imports use the `.js` extension, because the compiled
  output needs it.
- Types: use `enum` for closed sets such as statuses.
- Exports: one default export per module.
- Comments: explain why, not what. Keep them in English.
- Spelling in prose, comments and docs: British (behaviour, colour, licence).
- Spelling in identifiers and public API names: American (behavior, color).

## Style (older notes, kept for context)

- Use tabs for indentation in the TypeScript files.
- Lines can be up to 120 characters. Do not wrap a line just because it is long.
- Relative imports use the `.ts` extension. The build does not rewrite them.
- Avoid `enum`; use string unions and `as const` arrays.
- Use American spelling everywhere, including the README.
- Put several exports in one file where it helps readability.

## Testing

- The test framework is Jest. Use `describe` and `it` blocks.
- Run the full test suite with `npx jest` before every commit.
- Tests live in a `tests/` folder at the repository root.
- Put each test file next to the module it tests, named `*.test.ts`.
- A failing test is a signal to look at the code first, not the test.
- Run `npm run test:unit` before every commit. It covers the unit tests only.
- Write a test for every bug you fix, before you change the code.
- Coverage is not tracked. Do not add a coverage threshold without asking.
- The browser smoke test is optional. Skip it unless asked.

## Testing (older notes)

- Tests use Vitest. `npm test` runs all of them.
- The worker tests run under pytest, through `npm run test:worker`.
- Do not write tests that depend on the current date or the time zone.
- Mock the database in unit tests; it is too slow to open for each one.

## Database

- All SQL goes through the repository layer. Route handlers never call the
  database directly.
- The repository layer is planned for a later chapter. Until then, route
  handlers and commands call `db.prepare` directly, and that is fine for now.
- Use parameterised queries. Never build SQL by joining strings with user input.
- Foreign keys are on. Keep them on.
- Use WAL mode for file databases.

## Migrations

- Files in `migrations/applied/` are released. Never edit, rename or delete one.
- New migrations go in `migrations/` with the next number, starting from 0003.
- Name new migrations with a date prefix, for example
  `20261201_add_labels.sql`, so that they sort by when they were written.
- Typos in old migrations can be fixed directly in `migrations/applied/`. A new
  migration is not needed for a comment or a spelling mistake.
- Every migration must be safe to run on an empty database and on a full one.
- Do not drop a column in the same migration that adds its replacement.

## Errors

- Handlers return `{ error: "message" }` with a 4xx status when the input is
  wrong. Handlers never throw.
- For missing records, throw an `HttpError` subclass and let `app.onError`
  format the response.
- The CLI prints errors to standard error and exits with 1.
- Never show a stack trace to the user. Log it instead.

## Dates and times

- Store every timestamp in UTC, as an ISO 8601 string with a `Z` suffix.
- Due dates are calendar dates, and they are shown in the user's local time
  zone, because people think of a due date as a local day.
- Use `Date.UTC` for arithmetic. Local time functions are fine for display.
- Date arithmetic uses the local time zone, so that a due date means the same
  day for everyone on the team.
- The reminder job runs at 09:00 in the server's time zone.

## Ports and running

- The server listens on port 8080 by default.
- The server listens on port 3000 by default. `PORT` overrides either.
- Bind to `127.0.0.1` for local work. Do not change the host without asking.
- Settings come from environment variables: `PORT`, `HOST`, `SHOAL_DB`,
  `SHOAL_QUIET` and `SHOAL_USER`.

## Git and process

- Commit after every change, with a short message in the imperative mood.
- Never commit unless the person asks you to.
- Keep one change per commit.
- Write commit messages in the present tense, with a body for anything
  surprising.
- Use `feature/<name>` for branch names. The `main` branch is protected by
  convention, not by settings.
- Before you say a task is done, run `npm test` and `npm run typecheck`.
- If a check fails, fix the cause. Do not skip the check.
- Ask before adding a dependency. Explain why it is needed.

## Security

- Never put a real secret in the repository. Use environment variables.
- Do not log request bodies, tokens or passwords.
- Escape all output in the web view. The helpers do this for you; use them.
- Treat issue bodies and comments as plain text. They are user input.
- Do not paste secrets into prompts, commit messages or pull request text.

## Documentation

- The README is for people who run Shoal. Keep it short.
- Every public route has a line in the API table in the README.
- Update the README when you change a command. Do not update it for internal
  refactors.
- Write docs in British spelling.
- Keep examples short. One example per concept is enough.

## Review checklist (kept from the first contributors)

- Does the change have a test? If it is a bug fix, it must have a test that
  fails before the fix.
- Does the change keep the API backwards compatible? If not, say so in the
  pull request.
- Are the commit messages clear?
- Does the README still match the commands?

## Performance

- Keep the list page fast. Measure before and after any change.
- A page with a few hundred issues should render in under a second.
- Add an index when a query is slow. Do not add an index speculatively.

## Working with the worker

- The worker reads the database and never writes to it.
- The worker does not run migrations. The app does that.
- Use the standard library in the worker unless a dependency is agreed.
- Write output as plain ASCII where possible.
- CSV columns are fixed. Do not reorder them without a new version number.

## Working with the Leverage Log

- The Leverage Log is a separate tool in `tools/leverage-log`.
- Its log file lives outside the repository. Never copy it into the repository.
- Do not change the record format without bumping the schema number.
- Its tests run with `npm run test:leverage`.

## Working with the web view

- Pages are plain HTML from the helpers in `app/src/web`.
- No client-side script. If you think a page needs one, ask first.
- Forms use POST and redirect with a 303.
- Use the `data-testid` attributes that already exist. Do not rename them.
- Colours come from the stylesheet and follow the system colour scheme.

## Working with the API

- Every JSON body is an object.
- Use the field names from the database columns, in snake case.
- Return 201 for created resources and 204 for deletes.
- Keep the error shape consistent with the existing routes.

## Working with the CLI

- The CLI opens the database file directly. It does not call the API.
- Exit codes: 0 for success, 1 for a runtime error, 2 for a usage error.
- Print plain text only. No colour codes.
- The table output must fit within 80 columns.

## Things that are obvious but get forgotten

- Run the seed command against a scratch database when you change the schema.
- Check that `npm run dev` starts without an error after your change.
- Look at the diff before you commit. Check that no file was changed by accident.
- Check the time zone and locale of any date you format.

## Preferences

- Prefer small, boring solutions over clever ones.
- Prefer the standard library over a new package.
- Prefer explicit names over short names.
- Prefer one function per concern.
- Prefer early returns over deep nesting.
- Keep functions under 40 lines where it is practical.

## Reporting back

- Say what you changed and why, in two or three sentences.
- List the commands you ran and what they printed.
- Say what you did not check.
- If you were unsure, say so. Do not guess.
- Keep the report plain. No headings are needed for a short change.

## Final reminders

- Read the code before you change it.
- Keep your changes small and easy to review.
- When in doubt, ask.
- Do not change more than the task asks for.
- Tests and types must pass before you report back.
