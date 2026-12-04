#!/usr/bin/env node
// Prints a skeleton for one Shoal route: the rules module, the route and
// its colocated API test, plus the OpenAPI entry to add. It writes no
// files; copy what it prints into place and adapt it.
//
//   node new-route.mjs <name> <METHOD> <path>
//   node new-route.mjs assignee PUT /api/issues/:id/assignee
//
// Node's standard library only, so it runs the same in PowerShell, Git
// Bash and a POSIX shell.

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const USAGE = 'usage: node new-route.mjs <name> <METHOD> <path>';

function fail(message) {
  process.stderr.write(`new-route: ${message}\n${USAGE}\n`);
  process.exit(2);
}

function pascal(name) {
  return name
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join('');
}

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  process.stdout.write(`${USAGE}\n`);
  process.exit(0);
}
if (args.length !== 3) fail('expected three arguments');

// Git Bash rewrites an argument that starts with / into a Windows path
// (C:/Program Files/Git/api/...), so take the path from its /api/ part.
// A path given as api/... works in every shell.
function apiPath(raw) {
  const p = raw.replace(/\\/g, '/');
  const at = p.indexOf('/api/');
  if (at >= 0) return p.slice(at);
  return p.startsWith('api/') ? `/${p}` : p;
}

const [name, rawMethod, rawPath] = args;
const method = rawMethod.toUpperCase();
const path = apiPath(rawPath);
if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(name)) {
  fail(`name must be lowercase words joined by hyphens, not ${name}`);
}
if (!METHODS.includes(method)) fail(`METHOD must be one of ${METHODS.join(', ')}`);
if (!path.startsWith('/api/')) fail('the path must start with /api/');

const Type = pascal(name);
const camel = Type.charAt(0).toLowerCase() + Type.slice(1);
const sub = path.slice('/api'.length);
const openApiPath = path.replace(/:(\w+)/g, '{$1}');
const lower = method.toLowerCase();
const hasId = /:id\b/.test(path);
const readsBody = ['POST', 'PUT', 'PATCH'].includes(method);
const sample = path.replace(':id', '${id}');
const upper = name.replace(/-/g, '_').toUpperCase();
const contextImport = readsBody ? "import type { Context } from 'hono';\n" : '';

const rules = `// app/src/${name}.ts
// ${Type}: the rules every surface (API, CLI, web) shares.

export const ${upper}_REQUIRED = '${name} is required';

export class ${Type}Error extends Error {
  constructor(message: string) {
    super(message);
    this.name = '${Type}Error';
  }
}

// Trims and normalises a value, then checks it; returns the stored form.
export function normalise${Type}(raw: string): string {
  const value = raw.trim();
  if (value === '') throw new ${Type}Error(\`invalid ${name}: \${value}\`);
  return value;
}
`;

const route = `// app/src/routes/${name}.ts, registered in app/src/app.ts with
//   app.route('/api', ${camel}Routes(db, now));
import { Hono } from 'hono';
${contextImport}import type { Database } from '../db.ts';
import { HttpError, NotFoundError } from '../errors.ts';
import { ${Type}Error, normalise${Type} } from '../${name}.ts';
// The SQL lives in a function in app/src/repo/, never here.
import { findIssue } from '../repo/issues.ts';
${
  readsBody
    ? `
async function readJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return null;
  }
}
`
    : ''
}
export function ${camel}Routes(db: Database, now: () => Date): Hono {
  const routes = new Hono();

  routes.${lower}('${sub}', ${readsBody ? 'async ' : ''}(c) => {
${
  hasId
    ? `    const raw = c.req.param('id');
    const issue = /^[1-9]\\d*$/.test(raw) ? findIssue(db, Number(raw)) : null;
    if (!issue) throw new NotFoundError(\`issue \${raw} not found\`);
`
    : ''
}${
  readsBody
    ? `    const input = await readJson(c);
    if (input === null || typeof input !== 'object' || Array.isArray(input)) {
      throw new HttpError(
        400,
        'invalid_request',
        'request body must be a JSON object',
      );
    }
    const given = (input as { ${camel}?: unknown }).${camel};
    if (typeof given !== 'string' || given.trim() === '') {
      throw new HttpError(400, 'invalid_request', '${name} is required');
    }
    let value: string;
    try {
      value = normalise${Type}(given);
    } catch (err) {
      if (err instanceof ${Type}Error) {
        throw new HttpError(400, 'invalid_${name.replace(/-/g, '_')}', err.message);
      }
      throw err;
    }
`
    : ''
}    // Call the repo function here, stamped with now().toISOString().
    return c.json({});
  });

  return routes;
}
`;

const test = `// app/src/${name}-api.test.ts
import { describe, expect, it } from 'vitest';
import { NOW, addIssue, sendJson, testApp } from './testing.ts';

describe('${method} ${path}', () => {
  it('succeeds and returns what the spec says', async () => {
    const t = testApp();
    const id = addIssue(t.db);
    const res = await sendJson(t.app, '${method}', \`${sample}\`${
      readsBody
        ? `, {
      ${camel}: 'value',
    }`
        : ''
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id, updated_at: NOW.toISOString() });
  });

  it('answers 404 in the coded shape for a missing issue', async () => {
    const t = testApp();
    const res = await sendJson(t.app, '${method}', '${path.replace(':id', '999')}'${
      readsBody
        ? `, {
      ${camel}: 'value',
    }`
        : ''
    });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: { code: 'not_found', message: 'issue 999 not found' },
    });
  });

  // One test per error code and message in the spec, and one for
  // whether updated_at moves when nothing changes.
});
`;

const operation = {
  summary: `TODO: what ${method} ${path} does`,
  ...(readsBody
    ? {
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: { [camel]: { type: 'string' } },
                required: [camel],
              },
            },
          },
        },
      }
    : {}),
  responses: {
    200: { $ref: '#/components/responses/OneIssue' },
    ...(readsBody
      ? { 400: { $ref: '#/components/responses/CodedBadRequest' } }
      : {}),
    ...(hasId ? { 404: { $ref: '#/components/responses/NotFound' } } : {}),
  },
};
const openApi =
  `// docs/api/openapi.json: under "paths", in "${openApiPath}"` +
  (hasId ? ' (with the IssueId parameter)' : '') +
  `, add "${lower}":\n${JSON.stringify(operation, null, 2)}\n` +
  '// Add any new issue field to components.schemas.Issue (properties and\n' +
  '// required), and any CodedBadRequest response the entry uses.\n';

const rule = '-'.repeat(72);
process.stdout.write(
  [rules, route, test, openApi].map((part) => `${rule}\n${part}`).join('\n'),
);
