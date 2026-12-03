# The Leverage Log

A small command-line log for one question: when you work with an AI agent,
what does it do to your speed, your effort and the quality of the result?

You time a task, say how fast it felt, and the log records how fast it was.
After a few weeks, `leverage report` shows medians and ranges for each risk
tier and working mode. It never gives you one headline multiplier, because
one number would hide the differences that matter.

It is a single Python package with no dependencies beyond the standard
library. It needs Python 3.9 or newer and works on Windows, macOS and Linux.

## Install

From the root of the Shoal repository:

```text
python -m pip install --user ./tools/leverage-log
leverage --help
```

If you prefer pipx, `pipx install ./tools/leverage-log` does the same job in
its own environment.

You do not have to install anything. This runs straight from the folder:

```text
python tools/leverage-log/leverage.py --help
```

Inside the repository, `npm run leverage -- --help` does the same.

On Windows, `pip install --user` puts `leverage.exe` in a `Scripts` folder
that is often not on your `PATH`, and pip prints a warning saying so. Either
add that folder to `PATH`, or use the module form, which always works once
the package is installed:

```text
python -m leverage_log --help
```

In Git Bash, `leverage` tries to recognise the terminal and ask its questions as
usual. If it reports that input is not a terminal, pass the answers as
flags (see below), run it from PowerShell, or start it with `winpty`.

## The three words you choose

- **Tier** is the risk of the task: `low` (a mistake is cheap to spot and
  undo), `medium`, or `high` (migrations, deletion, anything touching
  secrets or access).
- **Mode** is how you did the work: `hand` (you wrote it), `assisted` (you
  drove and the agent helped), or `delegated` (the agent drove and you
  reviewed).
- **Estimate** is your guess, in minutes, made before you start.

## Everyday use

```text
leverage start "Fix due-date parsing" --tier low --mode hand --estimate 20
  ... do the work ...
leverage stop
```

`start` takes the repository name from the git folder you are in. Pass
`--repo NAME` to override it. If you leave out `--tier`, `--mode` or
`--estimate` in a terminal, you are asked. Only one entry can run per
repository unless you add `--concurrent`.

`stop` asks its questions in a fixed order, and the order matters:

1. How fast did this feel, compared with your estimate? (2 means twice as
   fast, 1 means as expected, 0.5 means twice as slow.)
2. Only now does it print the elapsed time and the measured speedup.
3. How many times did you step in to correct or redirect the work?
4. How many minutes did you spend reviewing the result?
5. How did you verify it: `types`, `tests`, `ran`, `line-review`, or `none`?
6. Could you explain the change without looking at it?

Asking for the felt speed first keeps the real number from colouring your
answer. Every question has a flag, so scripts and editors can skip the
prompts:

```text
leverage stop --perceived 1.5 --interventions 0 --review-min 2 \
  --verification tests,ran --explain yes
```

Without a terminal, every answer must be given as a flag, and nothing is
written if one is missing. Use `--at 2026-11-29T09:18:30Z` on `start` or
`stop` when you forgot to press the button on time. Times are UTC.

## Recording what a session cost

An entry can carry the token and dollar figures of the agent session behind
it. There are two ways to add them, depending on how you ran Claude Code.

**An interactive session.** Claude Code has no file export of a session's
cost. Run `/usage` (or its alias `/cost`) before you leave the session, read
the Session block, and type the figures into `stop`:

```text
leverage stop --perceived 1.5 --interventions 1 --review-min 4 \
  --verification tests --explain yes \
  --cost-usd 0.42 --tokens-in 612.4k --tokens-out 4.1k
```

`--tokens-in` is every input token: add the input, cache read and cache
write figures of each model in the list. Counts may be written as `12345`,
`12,345`, `1.2k` or `1.5m`. The tokens are optional; `--cost-usd` alone is
enough. The source is stored as `manual`. If you have already stopped the
entry, `leverage cost set --usd 0.42 --tokens-in 612.4k --tokens-out 4.1k`
adds the same figures to the most recently stopped one.

**A headless run.** Save what `claude -p` prints and import it after `stop`:

```text
claude -p "..." --output-format json > result.json
leverage stop ...
leverage cost import result.json
```

`cost import` reads `total_cost_usd` and the token counts from the result
object, or from the last line whose `type` is `result` in an
`--output-format stream-json` file. It fills the most recently stopped
entry of the current repository; pass `--id ID` for another one, and
`--replace` to overwrite a cost that is already there. `FILE` may be `-` to
read standard input. The file may be UTF-8 or, as Windows PowerShell 5.1
writes it with `>`, UTF-16; a byte order mark is fine.

Tokens are taken from `modelUsage` when the result has it (it includes
subagents), else from `usage`. All of these figures are Claude Code's own
client-side estimates, not your bill. A run that resumed a session with
`--continue` or `--resume` reports the whole session's total so far.

## Other commands

| Command | What it does |
|---|---|
| `leverage list [--repo NAME] [--running] [--unannotated] [--limit N]` | Recent entries, newest first. |
| `leverage defect ID --note TEXT [--severity low\|medium\|high]` | Record a defect found after the task was closed. |
| `leverage annotate ID [--activity NAME] [--outcome NAME]` | Say what kind of work an entry was, and how it ended (see below). |
| `leverage report [--repo NAME] [--tier T] [--mode M] [--since DATE] [--json]` | Medians and ranges per tier and mode. |
| `leverage build-report [--repo NAME] [--out FILE] [--json]` | The one-page build report: aggregates only (see below). |
| `leverage path` | Print where `log.jsonl` lives. |
| `leverage cost import FILE [--id ID] [--replace]` | Store the cost of a `claude -p` run on an entry (see above). |
| `leverage cost set --usd X [--tokens-in N] [--tokens-out N] [--id ID] [--replace]` | Type in a cost read off `/usage` (see above). |

An `ID` can be shortened to any prefix that is unambiguous. `--repo .` means
the repository you are standing in.

## Annotating an entry

`annotate` adds two optional keys to an entry, now or months after it was
stopped:

```text
leverage annotate a3f9c2 --activity bugfix --outcome merged
leverage list --repo shoal --unannotated
```

`--activity` is one of `feature`, `bugfix`, `refactor`, `review`, `config`,
`agent-build` or `other`. `--outcome` is `merged` or `abandoned`. Either may
be given alone, and giving one again replaces it. Entries written by an
older version have neither key and stay valid: the schema number is still 1.
The build report counts them as `unannotated`.

## The build report

```text
leverage build-report --repo shoal --out docs/build-report.md
leverage build-report --repo shoal --json
```

The report is one page of Markdown between the lines `<!-- leverage:begin -->`
and `<!-- leverage:end -->`: how many entries stand behind it, then tables by
risk tier and mode (elapsed time, measured and perceived speedup, the
perception gap, review minutes, interventions, explain-back, defects found
later), by activity, and the cost per merged change. Every figure is a
median with its range, or a count, and every row shows its n. A row with
fewer than 10 entries carries `n < 10` in its Note column, and the warning
line follows the tables.

By design it holds no task text and no id, no figure for "all entries" and no
single multiplier, and nothing by day or by person. Groups are never
combined.

With `--out FILE` the block replaces the marked block in the file and leaves
the rest of the file alone; a file without markers gets the block added at the
end, and a missing file is created. A file whose markers are damaged is
refused and left as it was. Without `--out` the block is printed. `--json`
prints the figures the block is made from, which is what a checker compares
the block with.

Cost per merged change is the spend of every entry that carries a cost
(abandoned ones too) divided by the entries marked `merged`. An entry with a
cost and no outcome adds to the spend and is shown in its own column, so
annotate outcomes before you read the figure.

## Reading the report

For each (tier, mode) group the report shows how many entries stand behind
it, then the median and the range of elapsed minutes, measured speedup,
perceived speedup and the gap between them, plus the median interventions
and review minutes, how many times you could explain the change (`k/n yes`),
and the number of defects found later.

Groups are never combined. A group with fewer than 10 entries is marked
"n < 10: treat these as anecdotes, not results." Believe that line. Five
tasks tell you what happened to you on those five tasks, and not much more.

## Where the data lives

One line of JSON per task in `~/.leverage/log.jsonl` (in your home folder,
never inside a repository). Set `LEVERAGE_DIR` to use another folder.
Updates rewrite the file through a temporary file and then swap it in, so an
interrupted command cannot leave a half-written log. A line the tool cannot
read is kept exactly as it was, and reported on the screen.

A finished entry looks like this:

```json
{"schema": 1, "id": "a3f9c2", "task": "Fix due-date parsing (hand)",
 "repo": "shoal", "tier": "low", "mode": "hand", "estimate_min": 20,
 "started_at": "2026-11-29T09:00:00Z", "stopped_at": "2026-11-29T09:18:30Z",
 "elapsed_min": 18.5, "perceived_speedup": 1.5, "measured_speedup": 1.08,
 "interventions": 0, "review_min": 2, "verification": ["tests", "ran"],
 "explain_without_looking": true, "defects": [],
 "cost": {"tokens_in": 51200, "tokens_out": 1900, "usd": 0.08,
          "source": "claude-json", "imported_at": "2026-11-29T09:20:00Z"},
 "tool_version": "0.3.0"}
```

(The real file keeps each entry on one line. `leverage annotate` adds
`"activity"` and `"outcome"` after `tool_version`.) `measured_speedup` is the
estimate divided by the elapsed time. `cost` is `null` until you add one;
its `source` is `claude-json`, `stream-json` or `manual`, and its token
counts may be `null` when only a dollar figure was typed in.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Success. |
| 1 | The command could not do what you asked: nothing to stop, id not found. |
| 2 | The command line, or a missing answer, was not valid. |
| 3 | The feature is not available yet (no command uses this today). |

## Tests

```text
python -m unittest discover tools/leverage-log/tests
```

The tests use a temporary folder through `LEVERAGE_DIR`, so they never touch
your real log.

## Licence

MIT. Copyright (c) 2026 Ashikuzzaman Abir.
