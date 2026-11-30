// docs/api/openapi.json is Shoal's API description, written by hand. These
// tests keep it honest: every route the app registers under /api has an
// entry, every entry has a route, the Issue schema lists exactly the fields
// an issue body has, and every $ref points at something. A new route or a
// new issue field fails here until the description says so.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { sendJson, testApp } from './testing.ts';

const FILE = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'docs',
  'api',
  'openapi.json',
);
const METHODS = ['get', 'put', 'post', 'patch', 'delete'];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

function description(): Json {
  return JSON.parse(readFileSync(FILE, 'utf8'));
}

// "METHOD /api/issues/{id}" for each route the app registers under /api.
function registered(): string[] {
  const { app } = testApp();
  const routes = app.routes
    .filter((r) => r.path.startsWith('/api/'))
    .filter((r) => METHODS.includes(r.method.toLowerCase()))
    .map((r) => `${r.method} ${r.path.replace(/:(\w+)/g, '{$1}')}`);
  return [...new Set(routes)].sort();
}

// The same form for each operation in the description.
function described(doc: Json): string[] {
  const out: string[] = [];
  for (const [path, item] of Object.entries(doc.paths ?? {})) {
    for (const method of METHODS) {
      if ((item as Json)[method]) out.push(`${method.toUpperCase()} ${path}`);
    }
  }
  return out.sort();
}

function refsIn(node: Json, found: string[] = []): string[] {
  if (Array.isArray(node)) {
    for (const item of node) refsIn(item, found);
  } else if (node !== null && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      if (key === '$ref' && typeof value === 'string') found.push(value);
      else refsIn(value, found);
    }
  }
  return found;
}

function resolve(doc: Json, ref: string): unknown {
  if (!ref.startsWith('#/')) return undefined;
  return ref
    .slice(2)
    .split('/')
    .reduce((node: Json, part) => (node == null ? undefined : node[part]), doc);
}

describe('docs/api/openapi.json', () => {
  it('is OpenAPI 3.1 with a responses object on every operation', () => {
    const doc = description();
    expect(doc.openapi).toMatch(/^3\.1\./);
    for (const [path, item] of Object.entries(doc.paths ?? {})) {
      for (const method of METHODS) {
        const op = (item as Json)[method];
        if (!op) continue;
        const codes = Object.keys(op.responses ?? {});
        expect(codes.length, `${method} ${path} has no responses`).toBeGreaterThan(
          0,
        );
      }
    }
  });

  it('describes every route the app registers under /api', () => {
    const missing = registered().filter(
      (r) => !described(description()).includes(r),
    );
    expect(missing, 'routes with no entry in docs/api/openapi.json').toEqual([]);
  });

  it('describes no route the app does not have', () => {
    const routes = registered();
    const extra = described(description()).filter((r) => !routes.includes(r));
    expect(extra, 'entries in docs/api/openapi.json with no route').toEqual([]);
  });

  it('lists exactly the fields of an issue body in the Issue schema', async () => {
    const { app } = testApp();
    const res = await sendJson(app, 'POST', '/api/issues', { title: 'Shape' });
    expect(res.status).toBe(201);
    const fields = Object.keys((await res.json()) as object).sort();
    const schema = description().components?.schemas?.Issue ?? {};
    expect(Object.keys(schema.properties ?? {}).sort()).toEqual(fields);
    expect([...(schema.required ?? [])].sort()).toEqual(fields);
  });

  it('has no $ref that points at nothing', () => {
    const doc = description();
    const broken = refsIn(doc).filter((ref) => resolve(doc, ref) === undefined);
    expect([...new Set(broken)]).toEqual([]);
  });
});
