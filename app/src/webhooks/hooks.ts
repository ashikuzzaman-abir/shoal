// Webhook rules shared by the API and the CLI: events, allowed hosts,
// secrets, and the outbox write (docs/specs/webhooks.md).
import { randomBytes, randomUUID } from 'node:crypto';
import type { Database } from '../db.ts';
import {
  hooksFor,
  insertDelivery,
  insertWebhook,
  listWebhooks,
} from '../repo/webhooks.ts';
import type { WebhookRow } from '../repo/webhooks.ts';

export const EVENTS = [
  'issue.created',
  'issue.updated',
  'issue.closed',
  'comment.created',
] as const;

export type WebhookEvent = (typeof EVENTS)[number];

export const DEFAULT_ALLOWED_HOSTS = '127.0.0.1,localhost';

// A webhook that cannot be created. `code` is the API's error code.
export class WebhookError extends Error {
  readonly code: 'invalid_webhook' | 'host_not_allowed';
  constructor(code: 'invalid_webhook' | 'host_not_allowed', message: string) {
    super(message);
    this.name = 'WebhookError';
    this.code = code;
  }
}

export function parseAllowedHosts(raw: string | undefined): string[] {
  const text = raw === undefined || raw.trim() === '' ? DEFAULT_ALLOWED_HOSTS : raw;
  return text
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter((h) => h !== '');
}

// The host of `url` when it is allowed, else null.
export function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function hostAllowed(url: string, allowed: readonly string[]): boolean {
  const host = hostOf(url);
  return host !== null && allowed.includes(host);
}

function checkedUrl(raw: unknown, allowed: readonly string[]): string {
  if (typeof raw !== 'string')
    throw new WebhookError('invalid_webhook', 'url is required');
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new WebhookError('invalid_webhook', `not a URL: ${raw}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new WebhookError('invalid_webhook', `url must be http or https: ${raw}`);
  }
  if (!allowed.includes(url.hostname.toLowerCase())) {
    throw new WebhookError(
      'host_not_allowed',
      `host not allowed: ${url.hostname} (SHOAL_WEBHOOK_ALLOWED_HOSTS)`,
    );
  }
  return raw;
}

export function checkedEvents(raw: unknown): WebhookEvent[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new WebhookError('invalid_webhook', 'events must be a non-empty list');
  }
  const seen = new Set<string>();
  for (const e of raw) {
    if (typeof e !== 'string' || !(EVENTS as readonly string[]).includes(e)) {
      throw new WebhookError(
        'invalid_webhook',
        `unknown event: ${String(e)} (use ${EVENTS.join(', ')})`,
      );
    }
    if (seen.has(e))
      throw new WebhookError('invalid_webhook', `event listed twice: ${e}`);
    seen.add(e);
  }
  return [...seen] as WebhookEvent[];
}

export function newSecret(): string {
  return `whsec_${randomBytes(32).toString('hex')}`;
}

export function maskSecret(secret: string): string {
  return `whsec_****${secret.slice(-4)}`;
}

export interface PublicWebhook {
  id: number;
  url: string;
  events: string[];
  active: boolean;
  created_at: string;
  secret: string;
}

export function masked(hook: WebhookRow): PublicWebhook {
  return { ...hook, secret: maskSecret(hook.secret) };
}

// Checks and stores a new webhook. The returned secret is the only time
// it is shown in full.
export function createWebhook(
  db: Database,
  input: { url: unknown; events: unknown },
  allowed: readonly string[],
  createdAt: string,
): PublicWebhook {
  const url = checkedUrl(input.url, allowed);
  const events = checkedEvents(input.events);
  const secret = newSecret();
  const id = insertWebhook(db, { url, secret, events, created_at: createdAt });
  return { id, url, events, active: true, created_at: createdAt, secret };
}

export function publicWebhooks(db: Database): PublicWebhook[] {
  return listWebhooks(db).map(masked);
}

// Writes one pending delivery for every active webhook that wants
// `event`. Call it inside the transaction that makes the change.
export function emit(
  db: Database,
  event: WebhookEvent,
  data: Record<string, unknown>,
  createdAt: string,
): number {
  const hooks = hooksFor(db, event);
  for (const hook of hooks) {
    const deliveryId = randomUUID();
    const payload = JSON.stringify({
      id: deliveryId,
      event,
      created_at: createdAt,
      data,
    });
    insertDelivery(db, {
      webhook_id: hook.id,
      delivery_id: deliveryId,
      event,
      payload,
      created_at: createdAt,
    });
  }
  return hooks.length;
}

// The event a change to an issue sends: closed when the change closed
// it, updated otherwise.
export function changeEvent(before: string, after: string): WebhookEvent {
  return after === 'closed' && before !== 'closed'
    ? 'issue.closed'
    : 'issue.updated';
}
