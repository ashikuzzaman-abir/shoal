import { Hono } from 'hono';
import { NAME, VERSION } from '../version.ts';

export function healthRoutes(): Hono {
  const routes = new Hono();
  routes.get('/health', (c) => {
    return c.json({ ok: true, name: NAME, version: VERSION });
  });
  return routes;
}
