# Spec: rate limiting comments (SH-011)

## What it is for

A script can post comments as fast as the server answers and fill the
database. Shoal limits how many comments one client may post in a window
of time. The limit lives in memory: a restart forgets it, and there is no
migration.

## The rule

- Only `POST /api/issues/:id/comments` is limited. Every other route,
  including `GET` on the same path, is not.
- A client may post at most N comments in any S seconds (a sliding
  window: the requests counted are those made less than S seconds
  before the current one, so one made exactly S seconds ago no longer
  counts).
- Every request to the route counts, whatever it answers, except one
  that is refused with 429.
- The clock is the app's injected `now`, so a test moves time instead of
  waiting.

## Who the client is

1. The `X-Shoal-Client` header, trimmed, when it is not empty (at most
   100 characters are used).
2. Otherwise the remote address of the connection, as the Node server
   saw it.
3. Otherwise (a request made in a test with `app.request`) one shared
   client, `unknown`.

Clients are counted separately. A client with no request in the last
window can be forgotten.

## Over the limit

```text
HTTP/1.1 429 Too Many Requests
Retry-After: 42

{ "error": { "code": "rate_limited",
             "message": "too many comments; retry after 42 seconds" } }
```

`Retry-After` is the number of whole seconds until the oldest counted
request leaves the window, rounded up, and at least 1. Nothing is stored.
The message uses the same number. `docs/api/openapi.json` lists the 429
response on the route.

## Setting it

- `SHOAL_RATE_LIMIT` is `N/S`, for example `10/60`: N from 1 to 10000,
  S from 1 to 86400. `off` turns the limit off. Unset or empty means
  `10/60`.
- `loadConfig()` returns it as `rateLimit`, the string as written (or
  `10/60`). A bad value makes `loadConfig` throw
  `invalid SHOAL_RATE_LIMIT: <value> (use N/seconds, for example 10/60,
  or off)`, so the server does not start.
- `createApp({ db, now, rateLimit })` takes the same string. Without the
  option there is no limit, so every existing test is unaffected. A bad
  string makes `createApp` throw the same message.

## Done when

- `npm test` passes, with new tests next to the code
  (`app/src/rate-limit*.test.ts`), using an injected clock.
- `npm run checkpoint 14` passes check 2 (`checkpoints/14/
  rate-limit.accept.ts`).
- README lists `SHOAL_RATE_LIMIT`.
