// serve: a thin HTTP wrapper over intake, on the loopback address only.
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { MAX_BODY, formatTime } from './config.ts';
import type { ServiceConfig } from './config.ts';
import { openStore } from './store.ts';
import { intake } from './verify.ts';

const STATUS: Record<string, number> = { queued: 202, duplicate: 200, ignored: 200 };

function send(res: ServerResponse, code: number, body: unknown): void {
  const data = Buffer.from(JSON.stringify(body));
  res.writeHead(code, {
    'content-type': 'application/json',
    'content-length': data.length,
  });
  res.end(data);
}

function readBody(req: IncomingMessage): Promise<Buffer | null> {
  return new Promise((resolve) => {
    const parts: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        resolve(null);
        req.destroy();
      } else parts.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(parts)));
    req.on('error', () => resolve(null));
  });
}

export function serve(
  state: string,
  cfg: ServiceConfig,
  secret: string,
  host: string,
  port: number,
): Promise<number> {
  const header = (req: IncomingMessage, name: string): string =>
    String(req.headers[name] ?? '');
  const server = createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/health')
      return send(res, 200, { ok: true });
    if (req.method !== 'POST' || req.url !== '/webhook')
      return send(res, 404, { error: 'not found' });
    if (Number(req.headers['content-length'] ?? 0) > MAX_BODY) {
      return send(res, 413, { error: 'body too large' });
    }
    const body = await readBody(req);
    if (body === null) return send(res, 413, { error: 'body too large' });
    const db = openStore(state);
    try {
      const now = formatTime(new Date());
      const sig = header(req, 'x-shoal-signature');
      const reply = intake(
        db,
        state,
        cfg,
        secret,
        body,
        sig,
        header(req, 'x-shoal-delivery'),
        now,
      );
      const bad = reply.reason === 'bad-signature' || reply.reason === 'stale';
      send(res, STATUS[reply.result] ?? (bad ? 401 : 400), reply);
    } finally {
      db.close();
    }
  });
  return new Promise((resolve) => {
    server.listen(port, host, () => {
      const address = server.address();
      const bound = typeof address === 'object' && address ? address.port : port;
      process.stdout.write(`${JSON.stringify({ listening: `${host}:${bound}` })}\n`);
    });
    server.on('close', () => resolve(0));
    process.on('SIGINT', () => server.close());
  });
}
