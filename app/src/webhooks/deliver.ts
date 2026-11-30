// The webhook dispatcher (docs/specs/webhooks.md, "Delivery"). One pass
// sends every due delivery. The clock and fetch are parameters, so tests
// use a fake clock and a fake fetch and no socket is opened.
import type { Database } from '../db.ts';
import { dueDeliveries, findWebhook, recordAttempt } from '../repo/webhooks.ts';
import type { DeliveryRow } from '../repo/webhooks.ts';
import { hostOf } from './hooks.ts';
import { sign } from './sign.ts';

// Minutes to wait after failed attempts 1 to 4. The fifth failure is final.
export const RETRY_MINUTES = [1, 5, 30, 120] as const;
export const TIMEOUT_MS = 5000;

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface DeliverOptions {
  now: () => Date;
  fetch: FetchLike;
  allowedHosts: readonly string[];
  timeoutMs?: number;
}

export interface PassSummary {
  attempted: number;
  delivered: number;
  failed: number;
  dead: number;
}

// What one attempt did: an HTTP status, or an error message.
interface Outcome {
  status: number | null;
  error: string | null;
}

async function send(
  delivery: DeliveryRow,
  url: string,
  secret: string,
  at: Date,
  options: DeliverOptions,
): Promise<Outcome> {
  const timestamp = Math.floor(at.getTime() / 1000);
  try {
    const res = await options.fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'user-agent': 'Shoal-Webhooks/1',
        'x-shoal-event': delivery.event,
        'x-shoal-delivery': delivery.delivery_id,
        'x-shoal-signature': sign(secret, delivery.payload, timestamp),
      },
      body: delivery.payload,
      signal: AbortSignal.timeout(options.timeoutMs ?? TIMEOUT_MS),
    });
    const ok = res.status >= 200 && res.status < 300;
    return { status: res.status, error: ok ? null : `HTTP ${res.status}` };
  } catch (err) {
    return { status: null, error: err instanceof Error ? err.message : String(err) };
  }
}

// The attempt number that just failed decides the next time, or dead.
export function afterFailure(attempts: number, at: Date): string | null {
  const wait = RETRY_MINUTES[attempts - 1];
  if (wait === undefined) return null;
  return new Date(at.getTime() + wait * 60_000).toISOString();
}

export async function deliverDue(
  db: Database,
  options: DeliverOptions,
): Promise<PassSummary> {
  const summary: PassSummary = { attempted: 0, delivered: 0, failed: 0, dead: 0 };
  const due = dueDeliveries(db, options.now().toISOString());
  for (const delivery of due) {
    const hook = findWebhook(db, delivery.webhook_id);
    const at = options.now();
    const attempts = delivery.attempts + 1;
    const host = hook ? hostOf(hook.url) : null;
    if (
      !hook ||
      !hook.active ||
      host === null ||
      !options.allowedHosts.includes(host)
    ) {
      const why =
        !hook || !hook.active ? 'webhook inactive' : `host not allowed: ${host}`;
      recordAttempt(db, delivery.id, {
        status: 'dead',
        attempts: delivery.attempts,
        next_attempt_at: null,
        last_status: delivery.last_status,
        last_error: why,
      });
      summary.dead += 1;
      continue;
    }
    summary.attempted += 1;
    const outcome = await send(delivery, hook.url, hook.secret, at, options);
    if (outcome.error === null) {
      recordAttempt(db, delivery.id, {
        status: 'delivered',
        attempts,
        next_attempt_at: null,
        last_status: outcome.status,
        last_error: null,
      });
      summary.delivered += 1;
      continue;
    }
    const next = afterFailure(attempts, at);
    recordAttempt(db, delivery.id, {
      status: next === null ? 'dead' : 'failed',
      attempts,
      next_attempt_at: next,
      last_status: outcome.status,
      last_error: outcome.error,
    });
    if (next === null) summary.dead += 1;
    else summary.failed += 1;
  }
  return summary;
}
