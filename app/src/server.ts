import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { openDatabase } from './db.ts';

const config = loadConfig();
const db = openDatabase(config.dbPath);
const app = createApp({
  db,
  tzOffset: config.tzOffset,
  rateLimit: config.rateLimit,
  webhookHosts: config.webhookHosts,
});

const server = serve(
  { fetch: app.fetch, port: config.port, hostname: config.host },
  (info) => {
    console.log(`shoal listening on http://${info.address}:${info.port}`);
  },
);

function shutdown(): void {
  server.close();
  db.close();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
