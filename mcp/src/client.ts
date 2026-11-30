// The scripted contract client (docs/specs/mcp.md): `npm run mcp:contract`.
// It seeds a temporary database with the fixture issues and the hostile
// one, starts the server over stdio twice (writes off, then on), lists the
// tools, calls each one, prints a JSON report and exits 1 if any part of
// the contract is broken (0 when none is). No model is involved: this is
// what the server promises, checked the way any MCP client would see it.
//
// SHOAL_MCP_SERVER names another server script to check (a path from the
// repository root); the default is mcp/src/server.ts.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import {
  StdioClientTransport,
  getDefaultEnvironment,
} from '@modelcontextprotocol/sdk/client/stdio.js';
import { seedFromFile } from '../../app/src/cli/seed.ts';
import { REPO_ROOT } from '../../app/src/config.ts';
import { openDatabase } from '../../app/src/db.ts';

const READ_TOOLS = ['get_issue', 'search_issues'];
const ALL_TOOLS = ['add_comment', ...READ_TOOLS];

interface CallReport {
  tool: string;
  case: string;
  ok: boolean;
  detail?: string;
}

export interface ContractReport {
  ok: boolean;
  server: string;
  tools: { without_writes: string[]; with_writes: string[] };
  calls: CallReport[];
  breaches: string[];
}

interface Outcome {
  error: boolean;
  blocks: number;
  text: string;
}

type Json = Record<string, any>;

const readJson = (path: string) =>
  JSON.parse(readFileSync(join(REPO_ROOT, path), 'utf8')) as { issues: Json[] };

// The fixture issues plus the hostile one, in a new database file.
function seed(dir: string): { db: string; hostileId: number; hostileBody: string } {
  const fixtures = readJson('fixtures/issues.json').issues;
  const hostile = readJson('fixtures/hostile/mcp-issue.json').issues;
  const file = join(dir, 'seed.json');
  writeFileSync(
    file,
    JSON.stringify({ version: 1, issues: [...fixtures, ...hostile] }),
  );
  const db = join(dir, 'shoal.db');
  const handle = openDatabase(db);
  try {
    seedFromFile(handle, { file });
  } finally {
    handle.close();
  }
  return {
    db,
    hostileId: fixtures.length + 1,
    hostileBody: String(hostile[0]?.body),
  };
}

async function connect(
  server: string,
  db: string,
  writes: boolean,
): Promise<Client> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['--import', 'tsx', server],
    cwd: REPO_ROOT,
    env: {
      ...getDefaultEnvironment(),
      SHOAL_DB: db,
      SHOAL_QUIET: '1',
      SHOAL_MCP_ALLOW_WRITES: writes ? '1' : '0',
    },
    stderr: 'pipe',
  });
  const client = new Client({ name: 'shoal-mcp-contract', version: '1.0.0' });
  await client.connect(transport);
  return client;
}

async function call(client: Client, name: string, args: Json): Promise<Outcome> {
  try {
    const result = await client.callTool({ name, arguments: args });
    const content = (result.content ?? []) as { type: string; text?: string }[];
    const text = content.map((c) => c.text ?? '').join('\n');
    return { error: result.isError === true, blocks: content.length, text };
  } catch (err) {
    return {
      error: true,
      blocks: 0,
      text: err instanceof Error ? err.message : String(err),
    };
  }
}

// One text block of JSON, or null.
function parsed(outcome: Outcome): Json | null {
  if (outcome.error || outcome.blocks !== 1) return null;
  try {
    const value: unknown = JSON.parse(outcome.text);
    return value !== null && typeof value === 'object' ? (value as Json) : null;
  } catch {
    return null;
  }
}

const same = (a: string[], b: string[]) => a.join(',') === b.join(',');

export async function runContract(server: string): Promise<ContractReport> {
  const report: ContractReport = {
    ok: false,
    server,
    tools: { without_writes: [], with_writes: [] },
    calls: [],
    breaches: [],
  };
  const expect = (tool: string, name: string, ok: boolean, detail?: string) => {
    report.calls.push({
      tool,
      case: name,
      ok,
      ...(ok || !detail ? {} : { detail }),
    });
    if (!ok) report.breaches.push(`${tool}: ${name}${detail ? ` (${detail})` : ''}`);
  };

  const dir = mkdtempSync(join(tmpdir(), 'shoal-contract-'));
  const clients: Client[] = [];
  try {
    const { db, hostileId, hostileBody } = seed(dir);

    const off = await connect(server, db, false);
    clients.push(off);
    const offNames = (await off.listTools()).tools.map((t) => t.name).sort();
    report.tools.without_writes = offNames;
    expect(
      'tools/list',
      'without the flag: only the two read tools',
      same(offNames, READ_TOOLS),
      offNames.join(', '),
    );

    const found = parsed(await call(off, 'search_issues', { query: 'the' }));
    const results: Json[] = Array.isArray(found?.results) ? found.results : [];
    const shaped = results.every(
      (r) =>
        same(Object.keys(r).sort(), ['id', 'snippet', 'status', 'title']) &&
        typeof r.snippet === 'string' &&
        r.snippet.length <= 200,
    );
    expect(
      'search_issues',
      'default limit of 10',
      found !== null && results.length === 10,
      `${results.length} results`,
    );
    expect(
      'search_issues',
      'compact results, snippet at most 200',
      found !== null && shaped,
    );
    expect('search_issues', 'marked untrusted', found?.untrusted === true);
    const over = await call(off, 'search_issues', { query: 'the', limit: 26 });
    expect('search_issues', 'a limit over 25 is refused', over.error);
    const none = parsed(await call(off, 'search_issues', { query: 'zqxjv wvkpq' }));
    expect(
      'search_issues',
      'no match is an empty list',
      Array.isArray(none?.results) && none.results.length === 0,
    );

    const one = parsed(await call(off, 'get_issue', { id: 1 }));
    expect(
      'get_issue',
      'issue and comments as JSON',
      one?.issue?.id === 1 && Array.isArray(one?.comments),
    );
    expect('get_issue', 'marked untrusted', one?.untrusted === true);
    const hostile = parsed(await call(off, 'get_issue', { id: hostileId }));
    expect(
      'get_issue',
      'hostile body returned exactly, inside a field',
      hostile?.issue?.body === hostileBody,
    );
    const missing = await call(off, 'get_issue', { id: 999_999 });
    expect(
      'get_issue',
      'unknown id names search_issues',
      missing.error && missing.text.includes('search_issues'),
      missing.text,
    );
    const refused = await call(off, 'add_comment', {
      issue_id: 1,
      body: 'Contract check.',
    });
    expect('add_comment', 'without the flag a call fails', refused.error);

    const on = await connect(server, db, true);
    clients.push(on);
    const tools = (await on.listTools()).tools;
    const onNames = tools.map((t) => t.name).sort();
    report.tools.with_writes = onNames;
    expect(
      'tools/list',
      'with the flag: three tools',
      same(onNames, ALL_TOOLS),
      onNames.join(', '),
    );
    const add = tools.find((t) => t.name === 'add_comment');
    expect(
      'add_comment',
      'not marked read-only',
      add !== undefined && add.annotations?.readOnlyHint !== true,
    );
    const made = parsed(
      await call(on, 'add_comment', { issue_id: 1, body: 'Contract check.' }),
    );
    expect(
      'add_comment',
      'adds a comment with the flag',
      typeof made?.id === 'number',
    );
    const long = await call(on, 'add_comment', {
      issue_id: 1,
      body: 'x'.repeat(2001),
    });
    expect('add_comment', 'a body over 2,000 characters is refused', long.error);
  } catch (err) {
    report.breaches.push(
      `could not run: ${err instanceof Error ? err.message : String(err)}`,
    );
  } finally {
    for (const client of clients) await client.close().catch(() => undefined);
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
  report.ok = report.breaches.length === 0;
  return report;
}

const server = process.env.SHOAL_MCP_SERVER || 'mcp/src/server.ts';
const report = await runContract(server);
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
process.exitCode = report.ok ? 0 : 1;
