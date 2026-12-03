# Spec: due-date reminders (SH-010)

## What it is for

On the morning an issue is due, the person responsible should hear about
it once. Shoal sends no mail: it writes each message as a plain-text file
in an outbox folder, which a mail script, a chat bot or a person can pick
up. Running the job twice on one day must not repeat a reminder.

This spec also pays an old debt: "today" in Shoal has always been the UTC
calendar day, which is the wrong day for half the world in the evening.

## Today, and `SHOAL_TZ_OFFSET`

- `SHOAL_TZ_OFFSET` is `+HH:MM` or `-HH:MM`, from `-12:00` to `+14:00`
  (minutes `00` to `59`). Unset or empty means `+00:00`.
- Today is the calendar date of the current instant shifted by the
  offset: at `2026-12-01T20:00:00Z` with `+06:00`, today is `2026-12-02`.
- Every "today" Shoal works out uses it: the reminders' default date, and
  `today`, `tomorrow`, `+3d` and `+2w` in a due date, through the API and
  the CLI. Stored timestamps stay UTC. The Python worker is outside this
  rule on purpose: its "today" stays UTC (docs/specs/stale-report.md).
- The API gets it as an option, `createApp({ db, now, tzOffset })`; the
  server reads the variable through `loadConfig`. A bad value makes
  `createApp` and `loadConfig` throw, and the server does not start.
- The CLI reads it from its environment. A bad value, in a command that
  needs today, exits 1 with
  `shoal: invalid SHOAL_TZ_OFFSET: <value> (use +HH:MM or -HH:MM)`.

## Data model

- Migration `0007_create_reminders`, in
  `migrations/0007_create_reminders.sql`, creates `reminders_sent`:
  `issue_id` (references `issues`, deleted with it), `day` (`YYYY-MM-DD`),
  `sent_at` (an ISO timestamp), primary key `(issue_id, day)`.
- Release step, once everything else is done: move the file with `git mv`
  to `migrations/applied/`. Its checksum does not change.

## Which issues are due

For a date D: every issue whose status is `open` or `in_progress` and
whose `due_date` is on or before D, ordered by `due_date`, then `id`.
Closed issues and issues with no due date never appear. An overdue issue
appears every day until it is closed or its date moves.

## API

`GET /api/reminders?date=YYYY-MM-DD` answers 200:

```json
{
  "date": "2026-12-01",
  "reminders": [
    { "id": 3, "title": "Fix the login", "status": "open",
      "due_date": "2026-12-01", "assignee": "ines", "sent": false }
  ],
  "count": 1
}
```

- Without `date`, the date is today. `sent` says whether a reminder for
  that issue and that date has been written.
- A date that is not a real `YYYY-MM-DD` day answers 400 with code
  `invalid_date` and message `invalid date: <input>`, in the usual
  `{ "error": { "code", "message" } }` shape.
- `docs/api/openapi.json` describes the route.

## CLI

`shoal reminders [--date D] [--json] [--db PATH]` lists the same issues.

| Case | Output, exit 0 |
|---|---|
| some due | `Reminders for 2026-12-01:` then one line per issue, `  #3 Fix the login (due 2026-12-01, ines)`; `nobody` when unassigned |
| none due | `No reminders for 2026-12-01.` |
| `--json` | the API's JSON object |
| `--overdue` | only the issues whose date has passed: due before D, not on D |

`shoal reminders send --outbox DIR [--date D] [--db PATH]` sends them:

- It takes the issues due on D that have no reminder recorded for D,
  groups them by assignee, and writes one file per assignee in DIR
  (created if missing): `D-to-<assignee>.txt`, or `D-unassigned.txt` for
  issues with nobody. Then it records each issue for D.
- A file is UTF-8 with LF line endings:

  ```text
  To: ines
  Date: 2026-12-01
  Subject: Shoal: 2 issues due by 2026-12-01

  #3 Fix the login (due 2026-12-01)
  #7 Export is slow (due 2026-11-28)
  ```

  `To: nobody` for the unassigned file. If the file already exists (a
  later run on the same day found a newly due issue), the new message is
  appended after one blank line.
- Output: `Wrote 2 reminder files (3 issues) to DIR.` (DIR as given;
  `1 reminder file`, `1 issue` in the singular, and `1 issue due` in a
  subject), or `No reminders to send for 2026-12-01.` when nothing is
  left. A second
  run on the same day writes nothing and changes no file.
- `send` without `--outbox`, `--outbox` without `send`, any other word
  after `reminders`, or a bad `--date` is a usage mistake: exit 2.
- The command appears in `shoal help`.

## Done when

- The migration is released and `npm test` passes, with new tests next to
  the code (`app/src/reminders*.test.ts`).
- `npm run checkpoint 14` passes check 1 (`checkpoints/14/
  reminders.accept.ts`).
- `docs/api/openapi.json` describes `GET /api/reminders`.
- README lists the command and `SHOAL_TZ_OFFSET`.
