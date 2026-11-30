import { Hono } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { Database } from './db.ts';
import { HttpError } from './errors.ts';
import { assigneeRoutes } from './routes/assignee.ts';
import { bulkRoutes } from './routes/bulk.ts';
import { commentRoutes } from './routes/comments.ts';
import { healthRoutes } from './routes/health.ts';
import { issueRoutes } from './routes/issues.ts';
import { labelRoutes } from './routes/labels.ts';
import { notFoundPage, webRoutes } from './web/pages.ts';

export interface AppOptions {
  db: Database;
  now?: () => Date;
}

export function createApp({ db, now = () => new Date() }: AppOptions): Hono {
  const app = new Hono();

  app.route('/api', healthRoutes());
  app.route('/api/issues', bulkRoutes(db, now));
  app.route('/api/issues', issueRoutes(db, now));
  app.route('/api/issues', commentRoutes(db, now));
  app.route('/api', labelRoutes(db, now));
  app.route('/api', assigneeRoutes(db, now));
  app.route('/', webRoutes(db, now));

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
