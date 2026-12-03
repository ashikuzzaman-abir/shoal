// Comment rate limiting (docs/specs/rate-limit.md): at most N comment
// posts per client in any S seconds, kept in memory. The clock is passed
// in, so tests move time instead of waiting.
import type { Context, MiddlewareHandler } from 'hono';

export const DEFAULT_RATE_LIMIT = '10/60';

const MAX_COUNT = 10_000;
const MAX_SECONDS = 86_400;
const CLIENT_HEADER = 'x-shoal-client';
const SWEEP_EVERY = 1_000;

export interface RateLimit {
  max: number;
  windowMs: number;
}

// A bad SHOAL_RATE_LIMIT. The message is the one the server and createApp
// show.
export class RateLimitError extends Error {
  constructor(raw: string) {
    super(
      `invalid SHOAL_RATE_LIMIT: ${raw} (use N/seconds, for example 10/60, or off)`,
    );
    this.name = 'RateLimitError';
  }
}

// "N/S" as a limit, "off" as null. Anything else throws RateLimitError.
export function parseRateLimit(raw: string): RateLimit | null {
  if (raw === 'off') return null;
  const match = /^(\d{1,5})\/(\d{1,5})$/.exec(raw);
  if (!match) throw new RateLimitError(raw);
  const max = Number(match[1]);
  const seconds = Number(match[2]);
  if (max < 1 || max > MAX_COUNT || seconds < 1 || seconds > MAX_SECONDS) {
    throw new RateLimitError(raw);
  }
  return { max, windowMs: seconds * 1000 };
}

export type Verdict = { ok: true } | { ok: false; retryAfter: number };

// A sliding window per client: the requests counted are those made less
// than the window before now. A refused request is not recorded.
export class SlidingWindow {
  readonly #limit: RateLimit;
  readonly #seen = new Map<string, number[]>();
  #calls = 0;

  constructor(limit: RateLimit) {
    this.#limit = limit;
  }

  check(client: string, nowMs: number): Verdict {
    this.#calls += 1;
    if (this.#calls % SWEEP_EVERY === 0) this.#sweep(nowMs);
    const recent = this.#recent(client, nowMs);
    if (recent.length >= this.#limit.max) {
      const oldest = recent[0] as number;
      const waitMs = oldest + this.#limit.windowMs - nowMs;
      return { ok: false, retryAfter: Math.max(1, Math.ceil(waitMs / 1000)) };
    }
    recent.push(nowMs);
    this.#seen.set(client, recent);
    return { ok: true };
  }

  // The number of clients remembered, for tests.
  get size(): number {
    return this.#seen.size;
  }

  #recent(client: string, nowMs: number): number[] {
    const times = this.#seen.get(client) ?? [];
    return times.filter((t) => nowMs - t < this.#limit.windowMs);
  }

  // Forgets every client whose latest request is a full window old.
  #sweep(nowMs: number): void {
    for (const [client, times] of [...this.#seen]) {
      const latest = times[times.length - 1] as number;
      if (nowMs - latest >= this.#limit.windowMs) this.#seen.delete(client);
    }
  }
}

interface NodeBindings {
  incoming?: { socket?: { remoteAddress?: string } };
}

// The X-Shoal-Client header, else the connection's remote address, else
// one shared client for requests that have neither (app.request in tests).
export function clientOf(c: Context): string {
  const named = (c.req.header(CLIENT_HEADER) ?? '').trim();
  if (named !== '') return `client:${named.slice(0, 100)}`;
  const address = (c.env as NodeBindings | undefined)?.incoming?.socket
    ?.remoteAddress;
  return address ? `address:${address}` : 'unknown';
}

// Middleware for POST /api/issues/:id/comments. Every request counts,
// whatever the route then answers, except one refused here.
export function limitComments(limit: RateLimit, now: () => Date): MiddlewareHandler {
  const window = new SlidingWindow(limit);
  return async (c, next) => {
    if (c.req.method !== 'POST') return next();
    const verdict = window.check(clientOf(c), now().getTime());
    if (!verdict.ok) {
      const seconds = verdict.retryAfter;
      const error = {
        code: 'rate_limited',
        message: `too many comments; retry after ${seconds} seconds`,
      };
      return c.json({ error }, 429, { 'Retry-After': String(seconds) });
    }
    await next();
  };
}
