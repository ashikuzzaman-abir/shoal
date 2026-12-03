# Backlog

Local practice tasks for Shoal. Each task is tagged with the chapter it fits
(or `any`), a difficulty, a risk tier (low, medium or high) and the areas of
the code it touches. Pick one, work it on a branch, and check your work with
the tests and, where a chapter names one, its checkpoint.

A task that a chapter has already built carries `status: done (chNN)` on its
tag line. Leave those alone: the code exists, and starting them again would
redo or change finished work.

## SH-001 Show the closed date on the detail page

chapter: any | difficulty: easy | tier: low | area: web

Once an issue is closed, I want to see when that happened without reading the
raw data. The detail page already shows the status, so the closed date belongs
next to it. Nothing else on the page should change.

Done when:
- A closed issue's detail page shows its closed date next to the status.
- An open issue's detail page shows no closed date.

## SH-002 Remember the author name in the web comment form

chapter: any | difficulty: easy | tier: low | area: web

The author field on an issue page is empty every time I open it. A cookie
holding the last author name would save typing. It is a convenience only, not
a login, and the field must still be editable.

Done when:
- After one comment, the next issue page pre-fills the author field.
- The author is still required when the field is cleared.

## SH-003 Add labels to issues

chapter: 4 | difficulty: moderate | tier: medium | area: api, cli, web, migration | status: done (ch04)

I want to group issues with short labels such as docs, api and cli. A label is a
lowercase word, and an issue can carry several. Labels need their own table and
a new migration; released migrations stay as they are.

Done when:
- The API lists, adds and removes labels on an issue.
- `shoal` can add and remove labels and show them in `show`.
- The issue list can be filtered by one label.

## SH-004 Export only issues opened since a date

chapter: any | difficulty: easy | tier: low | area: worker, cli

The CSV export always includes every issue. When I share the weekly list with
the team, the old issues are noise. A `--since` option with a date in
YYYY-MM-DD form would limit the export to issues created on or after that day.

Done when:
- `--since 2026-11-01` exports only issues created on or after that date.
- An invalid date is a usage error with a clear message.

## SH-005 Add a priority field to issues

chapter: 5 | difficulty: moderate | tier: medium | area: api, cli, web, migration | status: done (ch05)

Issues need a priority of low, normal, high or urgent. The default is normal.
The field is stored in a new migration, shown in every surface and accepted by
create and edit. Existing issues must read as normal after the migration.

Done when:
- New issues without a priority are stored as normal.
- Creating or editing with an unknown priority is refused with a clear message.
- The CLI list and the web list both show the priority.

## SH-006 Show the overdue count at the top of the list page

chapter: any | difficulty: easy | tier: low | area: web

A one-line summary at the top of the issue list, such as "Three issues are
overdue", would show trouble at a glance. Closed issues never count. The count
uses the same rule as the overdue label.

Done when:
- The list page shows the overdue count above the table.
- The line is hidden when no open issue is overdue.

## SH-007 Add full-text search over titles and bodies

chapter: 7 | difficulty: hard | tier: medium | area: api, web, migration | status: done (ch07)

Finding an issue by a word in its title or body means scrolling today. Add a
search endpoint and a search box on the list page. Matching should ignore case
and should rank title matches above body matches. Use the SQLite search
extension that ships with the bundled SQLite; do not add a new package.

Done when:
- `GET` with a search term returns matching issues, best match first.
- The web list page shows a search box that keeps the other filters.
- A term with quotes or punctuation does not cause an error page.

## SH-008 Move the SQL out of the handlers into a repository layer

chapter: 8 | difficulty: hard | tier: medium | area: api, web, cli | status: done (ch08)

Each route handler, page and command builds its own queries today. Put every
query behind one module that the API, the web view and the CLI all call. The
behaviour must not change, so the existing tests are the safety net.

Done when:
- No database statement remains in the route handlers, the web pages or the
  CLI commands.
- The whole test suite passes without any test being changed.

## SH-009 Add an assignee to issues

chapter: 9 | difficulty: moderate | tier: medium | area: api, cli, web, migration | status: done (ch09)

Each issue should name one person responsible for it, or nobody. The assignee is
a short name, set and cleared through an endpoint of its own that follows the
same pattern as the other issue routes. The spec is `docs/specs/assignee.md`.

Done when:
- `PUT /api/issues/:id/assignee` sets it and `DELETE` clears it.
- The list and the detail page show the assignee.
- The CLI has `assign` and `unassign`, and `list --assignee` filters.

## SH-010 Send a reminder email the morning an issue is due

chapter: 14 | difficulty: hard | tier: medium | area: api, worker, cli | status: done (ch14)

An issue with a due date should trigger one reminder email on the morning it is
due, to the assignee or a configured address. Reminders must not repeat for the
same issue on the same day. The sending service is a placeholder in tests, and
no real address is used.

Done when:
- A test run for a fixed day sends one reminder per due issue.
- Running the reminder job twice on the same day sends nothing the second time.
- Closed issues never produce a reminder.

## SH-011 Rate limit comment posting per client

chapter: 14 | difficulty: moderate | tier: medium | area: api | status: done (ch14)

A script can flood one issue with comments and fill the database. Limit how many
comments one client can post in a minute. The limit should be a setting and the
client is identified by the address of the request.

Done when:
- After the limit, the API answers with status 429 and a message saying when to
  retry.
- The limit resets after the window passes, tested with an injected clock.

## SH-012 Build a stale-issue report

chapter: 14 | difficulty: moderate | tier: low | area: cli, worker | status: done (ch14)

Open issues that nobody has touched for thirty days should be easy to find before
a backlog review. Add a report, in text and as CSV, that lists them oldest first.
The thirty-day window is a flag with that default.

Done when:
- The report lists open and in-progress issues with no activity for the window.
- `--days` changes the window, and a non-number is a usage error.

## SH-013 Sign webhooks and retry failed deliveries

chapter: 16 | difficulty: hard | tier: high | area: api, webhook | status: done (ch16)

When an issue changes, Shoal should post a JSON event to each configured
webhook address. Every request carries an HMAC signature of its body, and a
failed delivery is retried with growing delays. Receivers must be able to check
the signature before trusting the payload.

Done when:
- A receiver with the shared secret verifies the signature of every delivery.
- A delivery that fails is retried up to a fixed limit, then recorded as failed.
- Tests cover a bad signature, a timeout and a retry that succeeds.

## SH-014 Posting a comment without an author returns a server error

chapter: any | difficulty: moderate | tier: medium | area: api | status: done (ch22)

A comment posted through the API with no author gets a server error instead of
a clear message. An empty body is also accepted and stored. Users expect the
same validation rules as the other routes, with a 400 response that names the
problem.

Done when:
- A comment without an author returns 400 with a message about the author.
- A comment with an empty body returns 400, and nothing is stored.
- A comment on an issue that does not exist returns 404.

## SH-015 Make error responses look the same in the API, web and CLI

chapter: any | difficulty: moderate | tier: low | area: api, web, cli

A script that calls the API has to check for several different error layouts,
and a user who sees an error on the web page reads it differently from the same
error in the terminal. Someone writing an integration would like to handle every
error in one way. Agree on one message format and make each surface use it.

Done when:
- Every API error has the same top-level layout, and the message is in the same
  place each time.
- A missing issue gives the same wording in the web view and the CLI.

## SH-016 The list page is slow when issues have many comments

chapter: any | difficulty: moderate | tier: low | area: web

With about four hundred issues and several comments on most of them, the list
page takes seconds to appear. Scrolling is fine. The first paint is what hurts,
and the time grows with the number of issues on the page.

Done when:
- The list page with the sample data renders in under a second on a typical
  laptop.
- The page shows the same comment counts as before.

## SH-017 Show the comment count as a column in the CLI list

chapter: any | difficulty: easy | tier: low | area: cli

The CLI list shows the id, status, due date and title. A comments column would
help me see which discussions are live. The table must still fit in 80 columns,
so shorten the title first when space runs out.

Done when:
- `shoal list` shows a COMMENTS column with the count for each issue.
- Every line of the table is 80 characters or fewer for the sample data.

## SH-018 Read the issue body from standard input in the CLI

chapter: any | difficulty: easy | tier: low | area: cli

Long notes are awkward to quote on the command line. When `shoal create` gets no
`--body` flag and standard input is not a terminal, read the body from standard
input. Keep the rest of the command unchanged.

Done when:
- Piping text into `shoal create "Title"` stores the piped text as the body.
- With a `--body` flag, standard input is ignored.

## SH-019 Add CSV output to the CLI list

chapter: any | difficulty: easy | tier: low | area: cli

Spreadsheets read CSV more easily than the table. Add a `--csv` option to
`shoal list` that prints the same rows as CSV with a header line. Quote any
field that holds a comma, a quote or a line break.

Done when:
- `shoal list --csv` prints a header and one row per issue.
- A title with a comma and a quote is quoted and escaped correctly.

## SH-020 Add a changelog with one entry per tag

chapter: any | difficulty: easy | tier: low | area: docs | status: done (ch09)

Readers want to know what changed between tags. Create a changelog file with one
short entry for each tag, newest first, using the same dates as the tags. Keep
each entry to a few lines.

Done when:
- The changelog has an entry for every existing `chNN` tag.
- Each entry names the date and the main change in plain words.

## SH-021 Document the seed file format

chapter: any | difficulty: easy | tier: low | area: docs, fixtures

A reader who wants their own seed data needs the field list, the date format and
the rule about due days. Write a short section that explains each field, with
one example record. Link it from the README.

Done when:
- Every field in `fixtures/issues.json` is described once.
- The example record passes `npm run seed` in a scratch database.

## SH-022 Add a JSON API example to the README

chapter: any | difficulty: easy | tier: low | area: docs, api

The README tells readers how to run the server but not how to use the API.
Add three `curl` examples and one PowerShell example that create an issue, list
issues and close one. Keep them short and make them work on Windows, macOS and
Linux.

Done when:
- Each example names a real route in the API table.
- The examples show the expected status code for each request.

## SH-023 Align the CLI table when titles contain accented letters

chapter: any | difficulty: easy | tier: low | area: cli

A title with an accented letter pushes the columns of `shoal list` out of line,
because the width is counted in bytes rather than characters. Count each
character once so the title column lines up for every title in the fixtures.

Done when:
- Titles with accented letters line up with the rest of the table.
- A test covers at least one accented title.

## SH-024 Print the deleted issue's title in the delete message

chapter: any | difficulty: easy | tier: low | area: cli

After `shoal delete 12 --yes` the message only says the issue was deleted. I
would like the title repeated, so that I can see I deleted the right one. Keep
the message on one line.

Done when:
- The success line names the issue number and its title.
- Deleting a missing issue still exits with status 1.

## SH-025 Show the app version in the web footer

chapter: any | difficulty: easy | tier: low | area: web

Support requests are easier when the version is visible. Add a small footer to
each web page that shows the package version read from the project.

Done when:
- Every web page shows the version in the footer.
- The footer text is escaped like every other value on the page.

## SH-026 Raise the contrast of status badges in dark mode

chapter: any | difficulty: easy | tier: low | area: web

With the system in dark mode, the in-progress badge text is hard to read against
its background. Pick colours that meet a contrast ratio of at least 4.5 to 1 for
normal text, in both light and dark schemes.

Done when:
- Every badge meets the contrast ratio in both colour schemes.
- Light mode looks the same as before apart from the badge that changed.

## SH-027 Filter the web list by the author of a comment

chapter: any | difficulty: moderate | tier: low | area: web, api

I want to see only the issues where a given person has commented. The list page
gets an author box that filters on exact comment authors, and the API gets the
same option as a query parameter.

Done when:
- The API returns only issues with a comment by the named author.
- The web list keeps the other filters when the author filter is used.

## SH-028 Sort the web list by last activity

chapter: any | difficulty: moderate | tier: low | area: web

The list is ordered by the last update, but a comment does not always move an
issue up. Add a sort option, set in the query string, that orders by the most
recent comment or update, whichever is later.

Done when:
- A sort link on the list page orders issues by their last activity.
- The chosen sort survives the filter links.

## SH-029 Bulk close issues from the CLI, with a dry run first

chapter: any | difficulty: moderate | tier: medium | area: cli

Closing a batch of issues one command at a time is slow. Add a command that
takes several ids and closes them in one transaction. A `--dry-run` flag prints
what would change without changing anything.

Done when:
- `shoal close 3 4 5` closes all three or none of them.
- `--dry-run` prints the same lines and leaves the database unchanged.

## SH-030 Back up the database before a bulk delete

chapter: any | difficulty: hard | tier: high | area: cli, data

A bulk delete removes issues and their comments for good. Before any bulk delete
runs, copy the database file to a timestamped backup next to it, and refuse to
delete if the copy fails. The backup file names must be unique on every OS.

Done when:
- A bulk delete leaves a backup file that opens and holds the old rows.
- If the backup cannot be written, no issue is deleted and the exit code is 1.
- Tests use a scratch database and never touch the default one.

## SH-031 Require an admin token for the delete route

chapter: any | difficulty: hard | tier: high | area: api, auth

Anyone who can reach the server can delete an issue today. Add an admin token,
read from an environment variable, that the delete route checks with a constant
time comparison. A missing or wrong token gets a 401, and the token is never
written to a log.

Done when:
- A delete without a valid token returns 401 and deletes nothing.
- A delete with the correct token still returns 204.
- The token does not appear in any log line or error body.

## SH-032 Add a migration that adds a nullable column

chapter: any | difficulty: moderate | tier: high | area: migration, api

Use a small change to practise the migration rules. Add a nullable `estimate`
column, in days, through a new migration in `migrations/`. Released migrations
are not edited. The API reads and writes the new column.

Done when:
- A fresh database and an existing one both end up with the column.
- The migrator records the new migration with its checksum.
- Starting the server a second time applies nothing.

## SH-033 Print the name of each migration in verbose mode

chapter: any | difficulty: easy | tier: low | area: migration, cli

When something goes wrong at startup, I want to know which migrations ran. Add a
`--verbose` flag to `shoal migrate` that prints the name of each migration as it
is applied, and prints nothing extra without the flag.

Done when:
- `shoal migrate --verbose` prints one line per applied migration.
- Without the flag, the output stays as it is now.

## SH-034 Add a --since filter to the CSV export

chapter: any | difficulty: easy | tier: low | area: worker, cli

This repeats the idea in SH-004 for the worker's own command line, so the two
options match. Add `--since YYYY-MM-DD` to `export-csv` with the same rule: the
issues created on or after that day.

Done when:
- The worker and the CSV option of the CLI accept the same date format.
- An invalid date exits with status 2 and a clear message.

## SH-035 Export the weekly metrics as Markdown

chapter: any | difficulty: moderate | tier: low | area: worker, docs

The weekly table is useful in a team note, and Markdown is easy to paste. Add a
`--markdown` option to `weekly-metrics` that prints the same weeks as a Markdown
table, with the numbers aligned on the right.

Done when:
- `--markdown` prints a table with a header row and one row per week.
- The numbers match the plain text output for the same database.

## SH-036 Show the time since the last comment in the list

chapter: any | difficulty: moderate | tier: low | area: web

A column such as "3 days ago" tells me which discussions have gone quiet. Use
the most recent comment time, or the creation time when there are no comments.
Keep the label in plain words, and show exact dates on the detail page.

Done when:
- The list shows a relative label for the last activity on each issue.
- The label is computed in UTC so it does not depend on the machine's clock zone.

## SH-037 Print the server address when it starts

chapter: any | difficulty: easy | tier: low | area: api, cli

When the server starts, it prints nothing, so readers are not sure it worked. Print
one line with the address it listens on, such as the address in the README.

Done when:
- Starting the server prints one line with the host and port.
- The line is not printed when `SHOAL_QUIET` is set to 1.

## SH-038 Add a list-page check to the browser smoke test

chapter: any | difficulty: moderate | tier: low | area: web, tests

The smoke test checks that the server answers, but not that the list page
shows issues. Add a check that loads the list page, counts the rows and confirms
that the count matches the number of sample issues that are not closed.

Done when:
- The check runs with `npm run smoke` and passes on a machine with Chrome.
- The check is skipped cleanly when Chrome is not installed.

## SH-039 Accept forward and back slashes in the seed file path

chapter: any | difficulty: easy | tier: low | area: cli, docs

On Windows, a path typed with backslashes can fail when passed to `--file`,
while forward slashes work. Make both forms behave the same, and mention the
rule in the CLI help text.

Done when:
- `shoal seed --file` accepts a path written with either slash style.
- The help text for `seed` says so in one line.

## SH-040 Add a stats command with totals per status

chapter: any | difficulty: moderate | tier: low | area: cli

To see how the backlog looks, I want one short summary rather than a full list.
Add `shoal stats` that prints the number of issues in each status and a total,
in plain text, and a `--json` form with the same numbers.

Done when:
- `shoal stats` prints one line per status and a total line.
- `shoal stats --json` prints the same numbers as an object.
