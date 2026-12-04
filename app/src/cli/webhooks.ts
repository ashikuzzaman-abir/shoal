// shoal webhooks add|list|remove|deliver|deliveries (docs/specs/webhooks.md).
import { deleteWebhook, listDeliveries } from '../repo/webhooks.ts';
import type { DeliveryStatus } from '../repo/webhooks.ts';
import { deliverDue } from '../webhooks/deliver.ts';
import type { FetchLike } from '../webhooks/deliver.ts';
import {
  WebhookError,
  createWebhook,
  parseAllowedHosts,
  publicWebhooks,
} from '../webhooks/hooks.ts';
import { CliError, UsageError } from './args.ts';
import type { Ctx } from './commands.ts';

const STATUSES: DeliveryStatus[] = ['pending', 'delivered', 'failed', 'dead'];

function out(ctx: Ctx, text: string): void {
  ctx.io.stdout(text + '\n');
}

function allowed(ctx: Ctx): string[] {
  return parseAllowedHosts(ctx.io.env.SHOAL_WEBHOOK_ALLOWED_HOSTS);
}

function add(ctx: Ctx, url: string | undefined): void {
  if (url === undefined)
    throw new UsageError('usage: shoal webhooks add <url> --events E1,E2');
  const raw = ctx.values.events;
  if (typeof raw !== 'string') throw new UsageError('webhooks add needs --events');
  const events = raw.split(',').map((e) => e.trim());
  try {
    const hook = createWebhook(
      ctx.db,
      { url, events },
      allowed(ctx),
      ctx.io.now().toISOString(),
    );
    if (ctx.values.json) return out(ctx, JSON.stringify(hook, null, 2));
    out(
      ctx,
      `Added webhook #${hook.id} for ${hook.url} (${hook.events.join(', ')}).`,
    );
    out(ctx, `Secret: ${hook.secret}`);
    out(ctx, 'Keep it now: it will not be shown again.');
  } catch (err) {
    if (err instanceof WebhookError) {
      if (err.code === 'host_not_allowed') throw new CliError(err.message);
      throw new UsageError(err.message);
    }
    throw err;
  }
}

function list(ctx: Ctx): void {
  const hooks = publicWebhooks(ctx.db);
  if (ctx.values.json) return out(ctx, JSON.stringify({ webhooks: hooks }, null, 2));
  if (hooks.length === 0) return out(ctx, 'No webhooks.');
  for (const h of hooks) {
    const state = h.active ? '' : ' (inactive)';
    out(ctx, `#${h.id}  ${h.url}  ${h.events.join(',')}  ${h.secret}${state}`);
  }
}

function remove(ctx: Ctx, raw: string | undefined): void {
  if (raw === undefined || !/^[1-9]\d*$/.test(raw)) {
    throw new UsageError('usage: shoal webhooks remove <id>');
  }
  if (!deleteWebhook(ctx.db, Number(raw)))
    throw new CliError(`webhook ${raw} not found`);
  out(ctx, `Removed webhook #${raw}.`);
}

function deliveries(ctx: Ctx): void {
  const raw = ctx.values.status;
  let status: DeliveryStatus | null = null;
  if (typeof raw === 'string') {
    if (!(STATUSES as string[]).includes(raw)) {
      throw new UsageError(`unknown status: ${raw} (use ${STATUSES.join(', ')})`);
    }
    status = raw as DeliveryStatus;
  }
  const rows = listDeliveries(ctx.db, status).map(({ payload, ...rest }) => {
    void payload;
    return rest;
  });
  if (ctx.values.json)
    return out(ctx, JSON.stringify({ deliveries: rows }, null, 2));
  if (rows.length === 0) return out(ctx, 'No deliveries.');
  for (const d of rows) {
    const next = d.next_attempt_at ? `  next ${d.next_attempt_at}` : '';
    const last = d.last_error ? `  (${d.last_error})` : '';
    out(
      ctx,
      `${d.id}  ${d.event}  ${d.status}  attempts ${d.attempts}${next}${last}`,
    );
  }
}

async function deliver(ctx: Ctx): Promise<void> {
  const fetchImpl: FetchLike = ctx.io.fetch ?? ((url, init) => fetch(url, init));
  const options = { now: ctx.io.now, fetch: fetchImpl, allowedHosts: allowed(ctx) };
  const rawInterval = ctx.values.interval;
  const interval = typeof rawInterval === 'string' ? Number(rawInterval) : 30;
  if (!Number.isInteger(interval) || interval < 1) {
    throw new UsageError('--interval must be a whole number of seconds');
  }
  for (;;) {
    const s = await deliverDue(ctx.db, options);
    out(
      ctx,
      `Delivered ${s.delivered}, failed ${s.failed}, dead ${s.dead} ` +
        `(${s.attempted} attempted).`,
    );
    if (ctx.values.once) return;
    await new Promise((resolve) => setTimeout(resolve, interval * 1000));
  }
}

export async function webhooks(ctx: Ctx): Promise<void> {
  const [sub, arg] = ctx.args;
  switch (sub) {
    case 'add':
      return add(ctx, arg);
    case 'list':
      return list(ctx);
    case 'remove':
      return remove(ctx, arg);
    case 'deliver':
      return deliver(ctx);
    case 'deliveries':
      return deliveries(ctx);
    default:
      throw new UsageError(
        `unknown webhooks command: ${sub} ` +
          '(use add, list, remove, deliver or deliveries)',
      );
  }
}
