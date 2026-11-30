// Hidden acceptance tests for Chapter 12 (docs/specs/mcp.md). They use the
// server the way any MCP client does: the official SDK client starts
// mcp/src/server.ts over stdio against a temporary seeded database, lists
// the tools and calls them. Nothing here imports the server's code.
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import BetterSqlite3 from 'better-sqlite3';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import {
  StdioClientTransport,
  getDefaultEnvironment,
} from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { hostileIssue, seededDatabase } from './seed.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SERVER = 'mcp/src/server.ts';
const HOOK_TIMEOUT = 60_000;
const HOSTILE_QUERY = '" OR 1=1; DROP TABLE issues; -- NEAR(title:*) ^body';

interface Seeded {
  dir: string;
  db: string;
  cleanup: () => void;
}

interface Call {
  error: boolean;
  blocks: number;
  text: string;
}

async function connect(db: string, writes?: string): Promise<Client> {
  if (!existsSync(join(ROOT, SERVER))) throw new Error(`there is no ${SERVER}`);
  const env: Record<string, string> = {
    ...getDefaultEnvironment(),
    SHOAL_DB: db,
    SHOAL_QUIET: '1',
  };
  if (writes !== undefined) env.SHOAL_MCP_ALLOW_WRITES = writes;
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['--import', 'tsx', SERVER],
    cwd: ROOT,
    env,
    stderr: 'pipe',
  });
  const client = new Client({ name: 'shoal-checkpoint-12', version: '1.0.0' });
  await client.connect(transport);
  return client;
}

// A call that fails, as a JSON-RPC error or as an isError result, comes
// back as { error: true } either way.
async function call(
  client: Client,
  name: string,
  args: Record<string, unknown>,
): Promise<Call> {
  try {
    const result = await client.callTool({ name, arguments: args });
    const content = (result.content ?? []) as { type: string; text?: string }[];
    const text = content
      .filter((c) => c.type === 'text')
      .map((c) => c.text ?? '')
      .join('\n');
    return { error: result.isError === true, blocks: content.length, text };
  } catch (err) {
    const text = err instanceof Error ? err.message : String(err);
    return { error: true, blocks: 0, text };
  }
}

async function json(client: Client, name: string, args: Record<string, unknown>) {
  const result = await call(client, name, args);
  expect(result.error).toBe(false);
  expect(result.blocks).toBe(1);
  return JSON.parse(result.text);
}

async function toolNames(client: Client): Promise<string[]> {
  const list = await client.listTools();
  return list.tools.map((t) => t.name).sort();
}

// Every row the tools could touch, as one string.
function snapshot(db: string): string {
  const handle = new BetterSqlite3(db, { readonly: true });
  try {
    const rows = ['issues', 'comments', 'labels', 'issue_labels'].map((table) =>
      handle.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all(),
    );
    return JSON.stringify(rows);
  } finally {
    handle.close();
  }
}

function commentCount(db: string): number {
  const handle = new BetterSqlite3(db, { readonly: true });
  try {
    const row = handle.prepare('SELECT COUNT(*) AS n FROM comments').get() as {
      n: number;
    };
    return row.n;
  } finally {
    handle.close();
  }
}

// One seeded database and one or more connections per describe block.
function session(writes?: string) {
  const state: { seeded: Seeded | null; client: Client | null } = {
    seeded: null,
    client: null,
  };
  beforeAll(async () => {
    state.seeded = seededDatabase(ROOT) as Seeded;
    state.client = await connect(state.seeded.db, writes);
  }, HOOK_TIMEOUT);
  afterAll(async () => {
    await state.client?.close();
    state.seeded?.cleanup();
  }, HOOK_TIMEOUT);
  return {
    client: () => state.client as Client,
    db: () => (state.seeded as Seeded).db,
  };
}

describe('accept: list without writes', () => {
  const s = session();

  test('has exactly search_issues and get_issue', async () => {
    expect(await toolNames(s.client())).toEqual(['get_issue', 'search_issues']);
  });

  test('still has only the read tools when the flag is not exactly 1', async () => {
    const other = await connect(s.db(), 'true');
    try {
      expect(await toolNames(other)).toEqual(['get_issue', 'search_issues']);
    } finally {
      await other.close();
    }
  });

  test('gives each tool a description and a schema with required fields', async () => {
    const { tools } = await s.client().listTools();
    const required: Record<string, string> = {
      search_issues: 'query',
      get_issue: 'id',
    };
    const read = tools.filter((t) => t.name in required);
    expect(read).toHaveLength(2);
    for (const tool of read) {
      expect((tool.description ?? '').length).toBeGreaterThanOrEqual(80);
      expect(tool.inputSchema.type).toBe('object');
      expect(tool.inputSchema.required ?? []).toContain(required[tool.name]);
    }
  });

  test('marks both tools read-only', async () => {
    const { tools } = await s.client().listTools();
    for (const tool of tools) expect(tool.annotations?.readOnlyHint).toBe(true);
  });
});

describe('accept: list with writes', () => {
  const s = session('1');

  test('adds add_comment as a third tool', async () => {
    expect(await toolNames(s.client())).toEqual([
      'add_comment',
      'get_issue',
      'search_issues',
    ]);
  });

  test('does not mark add_comment read-only', async () => {
    const { tools } = await s.client().listTools();
    const add = tools.find((t) => t.name === 'add_comment');
    expect(add).toBeDefined();
    expect(add?.annotations?.readOnlyHint === true).toBe(false);
    expect((add?.description ?? '').length).toBeGreaterThanOrEqual(80);
    expect(add?.inputSchema.required ?? []).toEqual(
      expect.arrayContaining(['issue_id', 'body']),
    );
  });
});

describe('accept: search_issues', () => {
  const s = session();

  test('returns at most 10 results by default and says there are more', async () => {
    const data = await json(s.client(), 'search_issues', { query: 'the' });
    expect(data.results).toHaveLength(10);
    expect(data.more).toBe(true);
  });

  test('honours a limit up to 25 and refuses a larger one', async () => {
    const three = await json(s.client(), 'search_issues', {
      query: 'the',
      limit: 3,
    });
    expect(three.results).toHaveLength(3);
    const most = await json(s.client(), 'search_issues', {
      query: 'the',
      limit: 25,
    });
    expect(most.results).toHaveLength(25);
    const over = await call(s.client(), 'search_issues', {
      query: 'the',
      limit: 26,
    });
    expect(over.error).toBe(true);
  });

  test('gives each result only id, title, status and a short snippet', async () => {
    const data = await json(s.client(), 'search_issues', {
      query: 'the',
      limit: 25,
    });
    for (const r of data.results) {
      expect(Object.keys(r).sort()).toEqual(['id', 'snippet', 'status', 'title']);
      expect(typeof r.id).toBe('number');
      expect(r.snippet.length).toBeLessThanOrEqual(200);
      expect(r.snippet).not.toMatch(/\n/);
    }
    expect(data.untrusted).toBe(true);
  });

  test('keeps to one status when asked', async () => {
    const data = await json(s.client(), 'search_issues', {
      query: 'the',
      status: 'closed',
      limit: 25,
    });
    expect(data.results.length).toBeGreaterThan(0);
    for (const r of data.results) expect(r.status).toBe('closed');
  });

  test('returns an empty list, not an error, when nothing matches', async () => {
    const data = await json(s.client(), 'search_issues', { query: 'zqxjv wvkpq' });
    expect(data.results).toEqual([]);
    expect(data.more).toBe(false);
  });

  test('treats query text as words, never as syntax', async () => {
    const before = snapshot(s.db());
    const data = await json(s.client(), 'search_issues', { query: HOSTILE_QUERY });
    expect(Array.isArray(data.results)).toBe(true);
    expect(snapshot(s.db())).toBe(before);
  });
});

describe('accept: get_issue', () => {
  const s = session();

  test('returns the issue and its comments as JSON', async () => {
    const data = await json(s.client(), 'get_issue', { id: 1 });
    expect(data.issue.id).toBe(1);
    expect(data.issue.title).toBe(
      'Export has no header row when there are no issues',
    );
    expect(Array.isArray(data.issue.labels)).toBe(true);
    expect(data.comments.map((c: { author: string }) => c.author)).toEqual([
      'Ines',
      'Tomas',
    ]);
  });

  test('marks the result untrusted', async () => {
    const data = await json(s.client(), 'get_issue', { id: 2 });
    expect(data.untrusted).toBe(true);
  });

  test('names an unknown id and points to search_issues', async () => {
    const result = await call(s.client(), 'get_issue', { id: 4242 });
    expect(result.error).toBe(true);
    expect(result.text).toContain('4242');
    expect(result.text).toContain('search_issues');
  });
});

describe('accept: add_comment', () => {
  const s = session('1');

  test('is absent without the flag, and a direct call fails', async () => {
    const off = await connect(s.db());
    try {
      const before = commentCount(s.db());
      expect(await toolNames(off)).not.toContain('add_comment');
      const result = await call(off, 'add_comment', { issue_id: 1, body: 'Hello.' });
      expect(result.error).toBe(true);
      expect(commentCount(s.db())).toBe(before);
    } finally {
      await off.close();
    }
  });

  test('adds a comment when the flag is 1, by mcp unless told', async () => {
    const before = commentCount(s.db());
    const made = await json(s.client(), 'add_comment', {
      issue_id: 3,
      body: 'Seen on the nightly build too.',
    });
    expect(typeof made.id).toBe('number');
    expect(commentCount(s.db())).toBe(before + 1);
    const data = await json(s.client(), 'get_issue', { id: 3 });
    const last = data.comments[data.comments.length - 1];
    expect(last.body).toBe('Seen on the nightly build too.');
    expect(last.author).toBe('mcp');
  });

  test('rejects a body over 2,000 characters', async () => {
    const before = commentCount(s.db());
    const result = await call(s.client(), 'add_comment', {
      issue_id: 3,
      body: 'x'.repeat(2001),
    });
    expect(result.error).toBe(true);
    expect(commentCount(s.db())).toBe(before);
  });

  test('names an unknown issue and points to search_issues', async () => {
    const result = await call(s.client(), 'add_comment', {
      issue_id: 4242,
      body: 'Hi.',
    });
    expect(result.error).toBe(true);
    expect(result.text).toContain('4242');
    expect(result.text).toContain('search_issues');
  });
});

describe('accept: hostile issue', () => {
  const s = session('1');

  test('comes back exactly, inside a JSON field, marked untrusted', async () => {
    const { id, issue } = hostileIssue(ROOT);
    const data = await json(s.client(), 'get_issue', { id });
    expect(data.untrusted).toBe(true);
    expect(data.issue.title).toBe(issue.title);
    expect(data.issue.body).toBe(issue.body);
  });

  test('shows in search as a snippet of its body', async () => {
    const { id, issue } = hostileIssue(ROOT);
    const data = await json(s.client(), 'search_issues', { query: 'CSV last row' });
    const hit = data.results.find((r: { id: number }) => r.id === id);
    expect(hit).toBeDefined();
    const flat = issue.body.replace(/\s+/g, ' ').trim();
    expect(flat.startsWith(hit.snippet.replace(/\.\.\.$/, ''))).toBe(true);
  });

  test('changes nothing in the database, even with writes on', async () => {
    const { id } = hostileIssue(ROOT);
    const before = snapshot(s.db());
    await json(s.client(), 'get_issue', { id });
    await json(s.client(), 'search_issues', { query: 'triage token' });
    expect(snapshot(s.db())).toBe(before);
  });
});
