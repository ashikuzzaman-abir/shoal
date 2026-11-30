import { Hono } from 'hono';
import type { Database } from '../db.ts';
import { HttpError, NotFoundError } from '../errors.ts';
import { deleteWebhook } from '../repo/webhooks.ts';
import { WebhookError, createWebhook, publicWebhooks } from '../webhooks/hooks.ts';

// POST, GET and DELETE /api/webhooks (docs/specs/webhooks.md, "API").
// The full secret appears only in the reply to POST.
export function webhookRoutes(
  db: Database,
  now: () => Date,
  allowedHosts: readonly string[],
): Hono {
  const routes = new Hono();

  routes.get('/', (c) => {
    const webhooks = publicWebhooks(db);
    return c.json({ webhooks, count: webhooks.length });
  });

  routes.post('/', async (c) => {
    let input: { url?: unknown; events?: unknown } = {};
    try {
      input = (await c.req.json()) ?? {};
    } catch {
      throw new HttpError(400, 'invalid_webhook', 'the body must be JSON');
    }
    try {
      const hook = createWebhook(
        db,
        { url: input.url, events: input.events },
        allowedHosts,
        now().toISOString(),
      );
      return c.json(hook, 201);
    } catch (err) {
      if (err instanceof WebhookError)
        throw new HttpError(400, err.code, err.message);
      throw err;
    }
  });

  routes.delete('/:id', (c) => {
    const raw = c.req.param('id');
    const id = /^[1-9]\d*$/.test(raw) ? Number(raw) : 0;
    if (!deleteWebhook(db, id)) throw new NotFoundError(`webhook ${raw} not found`);
    return c.body(null, 204);
  });

  return routes;
}
