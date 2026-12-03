// Intake: is this delivery real, fresh and new? A port of Chapter 16's
// verifySignature, plus the rules of docs/specs/triage-service.md.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { parseTime } from './config.ts';
import type { ServiceConfig } from './config.ts';
import { addJob, log } from './store.ts';
import type { Database } from './store.ts';

const ID = /^[A-Za-z0-9._:-]{1,100}$/;

// '' when the header is valid and fresh, else the reason.
export function checkSignature(
  secret: string,
  header: string,
  body: Buffer,
  now: number,
  tolerance: number,
): string {
  let t: number | null = null;
  const found: string[] = [];
  for (const part of header.split(',')) {
    const [key, value] = part.trim().split('=', 2);
    if (key === 't' && value !== undefined && /^\d{1,12}$/.test(value))
      t = Number(value);
    if (key === 'v1' && value !== undefined && /^[0-9a-f]{64}$/.test(value))
      found.push(value);
  }
  if (t === null || found.length === 0) return 'bad-signature';
  const wanted = createHmac('sha256', secret).update(`${t}.`).update(body).digest();
  const same = found.some((c) => timingSafeEqual(wanted, Buffer.from(c, 'hex')));
  if (!same) return 'bad-signature';
  return Math.abs(now - t) > tolerance ? 'stale' : '';
}

export const traceOf = (delivery: string): string =>
  ID.test(delivery) ? delivery : 'invalid';

export interface Reply {
  result: 'queued' | 'duplicate' | 'ignored' | 'rejected';
  trace_id: string;
  [key: string]: unknown;
}

export function intake(
  db: Database,
  state: string,
  cfg: ServiceConfig,
  secret: string,
  body: Buffer,
  signature: string,
  delivery: string,
  now: string,
): Reply {
  let trace = traceOf(delivery);
  const reply = (
    result: Reply['result'],
    extra: Record<string, unknown> = {},
  ): Reply => {
    log(state, now, trace, 'intake', { result, ...extra });
    return { result, trace_id: trace, ...extra };
  };
  const seconds = Math.floor(parseTime(now).getTime() / 1000);
  const why = checkSignature(
    secret,
    signature,
    body,
    seconds,
    cfg.tolerance_seconds,
  );
  if (why) return reply('rejected', { reason: why });
  let payload: {
    id?: unknown;
    event?: unknown;
    data?: { issue?: { id?: unknown } };
  };
  try {
    payload = JSON.parse(body.toString('utf8'));
  } catch {
    return reply('rejected', { reason: 'bad-payload' });
  }
  const signedId = payload?.id;
  if (
    typeof signedId !== 'string' ||
    !ID.test(signedId) ||
    typeof payload.event !== 'string'
  ) {
    return reply('rejected', { reason: 'bad-payload' });
  }
  trace = signedId;
  if (delivery !== signedId)
    return reply('rejected', { reason: 'delivery-mismatch' });
  if (payload.event !== 'issue.created')
    return reply('ignored', { event: payload.event.slice(0, 40) });
  const issueId = payload.data?.issue?.id;
  if (typeof issueId !== 'number' || !Number.isInteger(issueId) || issueId < 1) {
    return reply('rejected', { reason: 'bad-payload' });
  }
  const job = addJob(db, signedId, issueId, payload.event, now);
  return job === 0 ? reply('duplicate') : reply('queued', { job });
}
