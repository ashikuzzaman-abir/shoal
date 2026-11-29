# Spec: full-text search

## What search is for

Finding an issue by a word in its title or body means scrolling today.
Search lets people type a few words and get back the issues that contain
all of them, best match first, from the API, the CLI and the web list.
Comments are not searched.

## One function behind every surface

`app/src/search.ts` exports this function, with these types:

```ts
export interface SearchOptions {
  q: string;
  statuses: readonly Status[];
  label?: string | null;
  priority?: Priority | null;
  limit?: number;
  offset?: number;
}

export function searchIssues(db: Database, options: SearchOptions): Issue[];
```

- It returns rows of `issues` (every column, nothing added), in the order
  given under "Query rules". `limit` defaults to 50 and `offset` to 0.
- `statuses` is a status filter that has already been parsed; `label` is a
  label name that has already been normalised. A `label` or `priority`
  that is null or absent is not applied.
- The API, the CLI and the web list all call `searchIssues`. None of them
  builds search SQL of its own. Tests may import it directly.

## Query rules

- A word is a run of letters and digits. Every other character separates
  words and means nothing else.
- An issue matches when it contains every word of the query. Each word may
  be in the title or in the body. Words match whole words and ignore case:
  `login` finds `Login`, but not `logins`.
- Text between two double quotes is a phrase: its words must appear next
  to each other, in that order, in the title or in the body. A double
  quote without a partner is ignored, so `"login fails` is the same query
  as `login fails`.
- Nothing else is an operator. `*`, `-`, `^`, `:`, `(`, `)` and `+`, and
  words such as `OR`, `AND`, `NOT` and `NEAR`, are data: `log*` is the word
  `log`, `title:login` is the words `title` and `login`, and
  `login OR crash` needs all three words.
- A query with no word in it, such as `*` or `"`, matches no issue. It is
  not an error.
- Order: first the issues whose title alone contains every word and
  phrase, then the rest. Within each group the better match comes first
  (SQLite's `bm25` rank), and a tie goes to the lower id.
- No query, whatever it contains, causes a 500 or an SQL error.

## Data model

Migration `0005_create_search`, in `migrations/0005_create_search.sql`:

- An FTS5 table, `issues_fts`, over `title` and `body`, whose rowid is the
  issue's id.
- Triggers that keep it in step whenever a row of `issues` is inserted or
  deleted, or has its title or body changed, by any code: the API, the
  CLI, the seed command, the worker or plain SQL.
- A backfill, so that issues that existed before the migration are found
  straight away.
- No column or index is added to `issues`. No released migration changes.

FTS5 is built into the SQLite that better-sqlite3 ships and into the one
behind Python's `sqlite3` module, which matters because the worker's tests
run every released migration. No new package is needed.

Release step, once everything else is done: move the file with `git mv`
from `migrations/0005_create_search.sql` to
`migrations/applied/0005_create_search.sql`.

## API

- `GET /api/issues?q=<query>`: when `q` is not blank, the list holds the
  search results, in search order, with the same item shape (`labels`
  included) and the same `count`.
- `q` combines with `status` (the active statuses by default), `label`,
  `priority`, `limit` and `offset`. Each keeps its meaning and its errors.
- A missing `q`, or one that is only spaces, gives the list as it is today.

## CLI

`shoal search <words...> [--status FILTER] [--label NAME] [--priority P]
[--limit N] [--json] [--db PATH]`

- The words are joined with spaces into one query, so
  `shoal search login fails` and `shoal search "login fails"` are the
  same. A phrase needs double quotes that reach Shoal, such as
  `shoal search '"login fails"'` in Bash.
- It prints the table that `list` prints, or `No issues match.`. With
  `--json` it prints `{ "issues": [...], "count": N }`, as `list --json`
  does, labels included.
- The filters and `--limit` (default 50) work and fail as they do for
  `list`.
- A query with no word in it prints `No issues match.` and exits 0. A
  query that is only spaces is a usage mistake: exit 2, with
  `shoal: search needs at least one word` on stderr.
- `shoal help` lists `search`, and `shoal search --help` shows its usage.

## Web view

- The list page has a search form,
  `<form method="get" action="/issues" data-testid="search-form">`, with
  a text input named `q` that holds the current query. When the page has
  a `status` or `label` filter, the form carries it in a hidden input of
  the same name, so a search keeps the other filters.
- `/issues?q=<query>` shows the search results in the usual table, in
  search order, combined with `status` and `label`. A blank `q` shows the
  list as it is today.
- The query is shown back as text. Markup in it never becomes markup on
  the page.

## Out of scope

Comments, prefix search, stemming, accents, snippets and highlighting, a
separate search page, keeping `q` in the status links, the worker and the
CSV export, and any change to existing behaviour not listed above.

## How this work is checked

- Write `app/src/search.test.ts` before the implementation: at least eight
  tests, through `searchIssues` or the API. More files named
  `app/src/search-<name>.test.ts` count too.
- The mutation drill, `npm run checkpoint 07 -- --mutate`, runs those tests
  three more times. Each time, a mutant is wrapped round your
  `searchIssues`: M1 ignores the body, M2 ignores the status filter and M3
  uses only the first word. Each mutant must make at least one test fail.

## Done when

- `npm run typecheck` is clean and `npm test` reports 0 failed.
- `npm run checkpoint 07 -- --mutate` passes checks 1 to 7 and 10 to 12.
  Checks 8 (the explain-back worksheet) and 9 (the Leverage Log) are
  yours to do after the work.
- No test that existed at `ch07-start` has changed.
- The migration has been moved to `migrations/applied/` (the release step).
