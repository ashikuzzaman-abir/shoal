import { Hono } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { parseTzOffset, todayAt } from './dates.ts';
import type { Database } from './db.ts';
import { HttpError } from './errors.ts';
import { limitComments, parseRateLimit } from './rate-limit.ts';
import { assigneeRoutes } from './routes/assignee.ts';
import { bulkRoutes } from './routes/bulk.ts';
import { commentRoutes } from './routes/comments.ts';
import { healthRoutes } from './routes/health.ts';
import { issueRoutes } from './routes/issues.ts';
import { labelRoutes } from './routes/labels.ts';
import { reminderRoutes } from './routes/reminders.ts';
import { webhookRoutes } from './routes/webhooks.ts';
import { parseAllowedHosts } from './webhooks/hooks.ts';
import { notFoundPage, webRoutes } from './web/pages.ts';

export interface AppOptions {
  db: Database;
  now?: () => Date;
  // SHOAL_TZ_OFFSET, such as +06:00; "today" is that day. Default UTC.
  tzOffset?: string;
  // SHOAL_RATE_LIMIT for comment posts, such as 10/60, or off. Without it
  // there is no limit; the server passes the configured one.
  rateLimit?: string;
  // SHOAL_WEBHOOK_ALLOWED_HOSTS, comma-separated. Default 127.0.0.1 and
  // localhost.
  webhookHosts?: string;
}

export function createApp({
  db,
  now = () => new Date(),
  tzOffset = '+00:00',
  rateLimit = 'off',
  webhookHosts,
}: AppOptions): Hono {
  const app = new Hono();
  const offset = parseTzOffset(tzOffset);
  const today = () => todayAt(now(), offset);
  const limit = parseRateLimit(rateLimit);

  if (limit) app.use('/api/issues/:id/comments', limitComments(limit, now));
  app.route('/api', healthRoutes());
  app.route('/api/issues', bulkRoutes(db, now, today));
  app.route('/api/issues', issueRoutes(db, now, today));
  app.route('/api/issues', commentRoutes(db, now));
  app.route('/api', labelRoutes(db, now));
  app.route('/api', assigneeRoutes(db, now));
  app.route('/api/reminders', reminderRoutes(db, today));
  app.route(
    '/api/webhooks',
    webhookRoutes(db, now, parseAllowedHosts(webhookHosts)),
  );
  app.route('/', webRoutes(db, now, today));

  app.notFound((c) => {
    if (c.req.path.startsWith('/api/')) {
      const error = { code: 'not_found', message: 'no such route' };
      return c.json({ error }, 404);
    }
    return c.html(notFoundPage(), 404);
  });

  app.onError((err, c) => {
    if (err instanceof HttpError) {
      const error = { code: err.code, message: err.message };
      return c.json({ error }, err.status as ContentfulStatusCode);
    }
    if (process.env.SHOAL_QUIET !== '1') console.error(err);
    const error = { code: 'internal', message: 'internal error' };
    return c.json({ error }, 500);
  });

  return app;
}
