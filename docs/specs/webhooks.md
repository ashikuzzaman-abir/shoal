# Spec: signed outbound webhooks (SH-013)

Shoal tells other systems when something happens to an issue, by sending
an HTTP POST to a URL they register. This spec is long on purpose: it is
more than one session of work. Keep `docs/progress/webhooks.json` as you go
(the format is in `docs/specs/long-run.md`) and start each session from it.

## Data model

Migration `migrations/0008_create_webhooks.sql` (moved to
`migrations/applied/` when the feature is released, as in Chapter 4) adds
two tables.

`webhooks`: `id` (integer key), `url` (text), `secret` (text), `events`
(text: a JSON array of event names), `active` (0 or 1, default 1) and
`created_at` (ISO 8601 UTC).

`webhook_deliveries`: `id` (integer key), `webhook_id` (references
`webhooks`, deleted with it), `delivery_id` (text, unique), `event`,
`payload` (the exact body sent), `status` (`pending`, `delivered`,
`failed` or `dead`), `attempts` (default 0), `next_attempt_at` (ISO, or
null when no attempt is due), `last_status` (the last HTTP status, or
null), `last_error` (text, or null) and `created_at`.

## Events

| Event | Sent when |
|---|---|
| `issue.created` | an issue is created (API `POST /api/issues`, CLI `create`) |
| `issue.updated` | an issue is changed and not closed by the change, reopening included |
| `issue.closed` | a change closes an issue (`PATCH` to closed, `close`) |
| `comment.created` | a comment is added (API or CLI `comment`) |

The web form, bulk import, labels and assignment send no events yet.

## The outbox

When an event happens, Shoal writes one `pending` delivery row for every
active webhook that subscribed to that event, **in the same database
transaction as the change itself**. If writing the delivery fails, the
change is rolled back; if the change fails, no delivery is written. No
HTTP request is ever made while the change is being saved.

The payload is JSON, written once and never rebuilt:

```json
{
  "id": "<the delivery id>",
  "event": "issue.closed",
  "created_at": "2026-12-01T09:00:00.000Z",
  "data": { "issue": { "id": 7, "title": "...", "labels": [] } }
}
```

`data` holds `issue` (as the API returns it) for the three issue events,
and `comment` (as the API returns it) for `comment.created`. The delivery
id is a random UUID made when the row is written.

## Signing

Every request carries `X-Shoal-Signature: t=<unix seconds>,v1=<hex>`,
where `v1` is the HMAC-SHA-256, keyed with the webhook's secret, of the
string `t + "." + body` (the exact bytes sent), in lower-case hex.
`app/src/webhooks/sign.ts` exports the two functions a receiver needs:

```ts
sign(secret: string, body: string, timestamp: number): string
verifySignature(
  secret: string,
  header: string,
  body: string,
  options?: { now?: number; toleranceSec?: number },
): boolean
```

`sign` returns the whole header value. `verifySignature` is true only when
the header parses, its `v1` matches (compared in constant time, with
`crypto.timingSafeEqual`), and `t` is within `toleranceSec` (default 300)
of `now` (unix seconds; default the current time), in either direction.

## Delivery

`shoal webhooks deliver --once` makes one pass: every delivery that is
`pending`, or `failed` with `next_attempt_at` at or before now, oldest
first. Without `--once` it repeats the pass every `--interval` seconds
(default 30) until stopped. For each delivery it sends `POST` to the
webhook's URL with these headers:

- `Content-Type: application/json`
- `X-Shoal-Event: <event>`
- `X-Shoal-Delivery: <delivery id>` (the same on every attempt)
- `X-Shoal-Signature: ...` (signed with the time of this attempt)

Any 2xx reply means `delivered`. Anything else, a network error or no
reply within 5 seconds counts as a failed attempt. After the attempt
that failed, the next one is due 1, 5, 30 and then 120 minutes later
(measured from the failed attempt). The fifth failed attempt marks the
delivery `dead`, with `next_attempt_at` null. `attempts`, `last_status`
and `last_error` are updated on every attempt.

The dispatcher takes its clock and its `fetch` as parameters, so tests run
it with a fake clock and a fake `fetch`, and never open a socket.

## Allowed hosts

A webhook's URL must be `http` or `https`, and its host must be in
`SHOAL_WEBHOOK_ALLOWED_HOSTS` (a comma-separated list; default
`127.0.0.1,localhost`). Creating a webhook for any other host is refused.
The dispatcher checks again before each attempt, because the setting can
change: a delivery whose host is no longer allowed is marked `dead` with
`last_error` naming the host, and no request is sent.

## Secrets

Shoal makes the secret: `whsec_` followed by 64 lower-case hex characters
(32 random bytes). It is shown once, in the reply that creates the
webhook. Everywhere else (the list, the CLI) it is masked as `whsec_****`
plus its last four characters.

## API

- `POST /api/webhooks` with `{ "url": "...", "events": ["..."] }`: 201
  with `id`, `url`, `events`, `active` (true), `created_at` and the full
  `secret`. A bad URL, an empty, unknown or repeated event: 400
  `invalid_webhook`. A host that is not allowed: 400 `host_not_allowed`.
- `GET /api/webhooks`: 200 `{ "webhooks": [...], "count": n }`, secrets
  masked, oldest first.
- `DELETE /api/webhooks/:id`: 204, and its deliveries go with it; 404
  `not_found` when there is no such webhook.

`createApp` takes the allowed hosts as `webhookHosts` (the same
comma-separated text); the server passes the configured value.

## CLI

```text
shoal webhooks add <url> --events issue.created,issue.closed [--json]
shoal webhooks list [--json]
shoal webhooks remove <id>
shoal webhooks deliver [--once] [--interval SEC]
shoal webhooks deliveries [--status S] [--json]
```

`add` prints the id and the secret once, with a line saying it will not
be shown again. `deliveries --json` prints `{ "deliveries": [...] }`, each
with every column except `payload`. Errors follow the CLI's rules: exit 2
for a usage mistake, 1 for a refusal such as a host that is not allowed.

## Out of scope

Editing a webhook, pausing one from the API, events from the web form or
bulk import, receiving webhooks, and a delivery log in the web view.

## Done when

- [ ] Migration 0008 is in `migrations/applied/`; earlier ones untouched.
- [ ] A delivery row is written in the same transaction as each change.
- [ ] `sign` and `verifySignature` behave as above, constant time included.
- [ ] Retries follow 1, 5, 30, 120 minutes, then `dead`; one delivery id.
- [ ] Hosts outside the allowed list are refused at creation and delivery.
- [ ] The secret is shown once and masked everywhere else.
- [ ] `docs/progress/webhooks.json` covers every feature, with three or
      more sessions.
- [ ] `npm run checkpoint 16` passes its webhook suites.
