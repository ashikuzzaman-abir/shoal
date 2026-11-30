// Signing for outbound webhooks (docs/specs/webhooks.md, "Signing").
// X-Shoal-Signature: t=<unix seconds>,v1=<hex HMAC-SHA-256 of t.body>.
import { createHmac, timingSafeEqual } from 'node:crypto';

export interface VerifyOptions {
  // The current time in unix seconds. Default: the clock.
  now?: number;
  // How far `t` may be from `now`, either way. Default 300.
  toleranceSec?: number;
}

export const TOLERANCE_SEC = 300;

function digest(secret: string, body: string, timestamp: number): string {
  return createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
}

// The X-Shoal-Signature header value for `body` sent at `timestamp`.
export function sign(secret: string, body: string, timestamp: number): string {
  return `t=${timestamp},v1=${digest(secret, body, timestamp)}`;
}

// { t, v1 } from a header, or null when it does not parse.
function parseHeader(header: string): { t: number; v1: string[] } | null {
  let t: number | null = null;
  const v1: string[] = [];
  for (const part of header.split(',')) {
    const [key, value] = part.trim().split('=', 2);
    if (key === 't' && value !== undefined && /^\d{1,12}$/.test(value))
      t = Number(value);
    if (key === 'v1' && value !== undefined && /^[0-9a-f]{64}$/.test(value))
      v1.push(value);
  }
  return t === null || v1.length === 0 ? null : { t, v1 };
}

// True when `header` is a valid, fresh signature of `body` with `secret`.
export function verifySignature(
  secret: string,
  header: string,
  body: string,
  options: VerifyOptions = {},
): boolean {
  const parsed = parseHeader(header);
  if (!parsed) return false;
  const now = options.now ?? Math.floor(Date.now() / 1000);
  const tolerance = options.toleranceSec ?? TOLERANCE_SEC;
  if (Math.abs(now - parsed.t) > tolerance) return false;
  const expected = Buffer.from(digest(secret, body, parsed.t), 'hex');
  return parsed.v1.some((candidate) =>
    timingSafeEqual(expected, Buffer.from(candidate, 'hex')),
  );
}
