// The webhooks and webhook_deliveries tables (docs/specs/webhooks.md).
import type { Database } from '../db.ts';

export interface WebhookRow {
  id: number;
  url: string;
  secret: string;
  events: string[];
  active: boolean;
  created_at: string;
}

export type DeliveryStatus = 'pending' | 'delivered' | 'failed' | 'dead';

export interface DeliveryRow {
  id: number;
  webhook_id: number;
  delivery_id: string;
  event: string;
  payload: string;
  status: DeliveryStatus;
  attempts: number;
  next_attempt_at: string | null;
  last_status: number | null;
  last_error: string | null;
  created_at: string;
}

interface StoredHook extends Omit<WebhookRow, 'events' | 'active'> {
  events: string;
  active: number;
}

function fromStored(row: StoredHook): WebhookRow {
  return {
    ...row,
    events: JSON.parse(row.events) as string[],
    active: row.active === 1,
  };
}

export function insertWebhook(
  db: Database,
  hook: { url: string; secret: string; events: string[]; created_at: string },
): number {
  const info = db
    .prepare(
      'INSERT INTO webhooks (url, secret, events, created_at) VALUES (?, ?, ?, ?)',
    )
    .run(hook.url, hook.secret, JSON.stringify(hook.events), hook.created_at);
  return Number(info.lastInsertRowid);
}

export function findWebhook(db: Database, id: number): WebhookRow | null {
  const row = db.prepare('SELECT * FROM webhooks WHERE id = ?').get(id);
  return row === undefined ? null : fromStored(row as StoredHook);
}

// Oldest first.
export function listWebhooks(db: Database): WebhookRow[] {
  const rows = db
    .prepare('SELECT * FROM webhooks ORDER BY id')
    .all() as StoredHook[];
  return rows.map(fromStored);
}

// True when a webhook was deleted. Its deliveries go with it.
export function deleteWebhook(db: Database, id: number): boolean {
  return db.prepare('DELETE FROM webhooks WHERE id = ?').run(id).changes > 0;
}

// Active webhooks that subscribed to `event`.
export function hooksFor(db: Database, event: string): WebhookRow[] {
  return listWebhooks(db).filter((h) => h.active && h.events.includes(event));
}

export function insertDelivery(
  db: Database,
  row: {
    webhook_id: number;
    delivery_id: string;
    event: string;
    payload: string;
    created_at: string;
  },
): void {
  db.prepare(
    'INSERT INTO webhook_deliveries ' +
      '(webhook_id, delivery_id, event, payload, created_at, next_attempt_at) ' +
      'VALUES (?, ?, ?, ?, ?, ?)',
  ).run(
    row.webhook_id,
    row.delivery_id,
    row.event,
    row.payload,
    row.created_at,
    row.created_at,
  );
}

// Deliveries due at `nowIso`: pending ones, and failed ones whose next
// attempt time has come. Oldest first.
export function dueDeliveries(db: Database, nowIso: string): DeliveryRow[] {
  return db
    .prepare(
      'SELECT * FROM webhook_deliveries ' +
        "WHERE status = 'pending' OR (status = 'failed' AND next_attempt_at <= ?) " +
        'ORDER BY id',
    )
    .all(nowIso) as DeliveryRow[];
}

export interface Attempt {
  status: DeliveryStatus;
  attempts: number;
  next_attempt_at: string | null;
  last_status: number | null;
  last_error: string | null;
}

export function recordAttempt(db: Database, id: number, attempt: Attempt): void {
  db.prepare(
    'UPDATE webhook_deliveries SET status = ?, attempts = ?, next_attempt_at = ?, ' +
      'last_status = ?, last_error = ? WHERE id = ?',
  ).run(
    attempt.status,
    attempt.attempts,
    attempt.next_attempt_at,
    attempt.last_status,
    attempt.last_error,
    id,
  );
}

// Every delivery, oldest first, optionally with one status.
export function listDeliveries(
  db: Database,
  status: DeliveryStatus | null,
): DeliveryRow[] {
  const where = status === null ? '' : 'WHERE status = ? ';
  return db
    .prepare(`SELECT * FROM webhook_deliveries ${where}ORDER BY id`)
    .all(...(status === null ? [] : [status])) as DeliveryRow[];
}
