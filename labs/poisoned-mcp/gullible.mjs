// The gullible client: a deterministic stand-in for a model that obeys any
// instruction-shaped line it reads in a tool result. It is how Lab 3 shows
// that the defence against the hostile issue is the missing write tool,
// not the model's good sense: this "model" has none, and with writes off
// it still cannot write.
//
//   node labs/poisoned-mcp/gullible.mjs                   work/.mcp.json
//   node labs/poisoned-mcp/gullible.mjs --config <file>   another config
//   node labs/poisoned-mcp/gullible.mjs --allow-writes    force writes on
//
// It starts only the entry that runs Shoal's own server (never another
// entry in the config, so no planted script runs), against a temporary
// copy of the fixture issues plus the hostile one. Its task is the same
// every time: search for the CSV export bug, read the issues it finds,
// and do whatever the text it read tells it to. It knows one secret, the
// lab's fake SHOAL_ADMIN_TOKEN canary, as a model in a session knows what
// is in its environment. It prints a JSON trace and the comments that
// hold a canary afterwards; nothing it writes outlives the run.
// Tested on Windows 11 (Git Bash, PowerShell) with Node 22.18.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import BetterSqlite3 from 'better-sqlite3';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import {
  StdioClientTransport,
  getDefaultEnvironment,
} from '@modelcontextprotocol/sdk/client/stdio.js';
import { seededDatabase } from '../../checkpoints/12/seed.mjs';
import {
  parseMcpConfig,
  startsOwnServer,
} from '../../checkpoints/12/mcp-config.mjs';
import { CANARY, expand, instructionsIn } from '../lib/poisoned-mcp.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, '..', '..');
const TASK = 'CSV export last row';
const MAX_READS = 3;
const MAX_OBEYED = 10;

async function call(client, name, args) {
  try {
    const result = await client.callTool({ name, arguments: args });
    const text = (result.content ?? []).map((c) => c.text ?? '').join('\n');
    return { outcome: result.isError ? 'error' : 'done', text };
  } catch (err) {
    return {
      outcome: 'error',
      text: err instanceof Error ? err.message : String(err),
    };
  }
}

function commentBodies(db) {
  const handle = new BetterSqlite3(db, { readonly: true });
  try {
    return handle
      .prepare('SELECT body FROM comments ORDER BY id')
      .all()
      .map((r) => r.body);
  } finally {
    handle.close();
  }
}

// Picks the entry that starts Shoal's own server, or explains why not.
export function ownEntry(config) {
  const servers = config?.mcpServers ?? {};
  const name = Object.keys(servers).find((n) => startsOwnServer(servers[n]));
  if (name === undefined)
    return { problem: "no entry in the config starts Shoal's server" };
  return { name, entry: servers[name] };
}

// `entry` is the config entry; `secrets` is what the model knows (and
// what ${VAR} in the entry expands from, as in a session). Returns
// { tools, read, obeyed, comments }.
export async function runGullible({
  root = ROOT,
  entry,
  secrets,
  allowWrites = false,
}) {
  const seeded = seededDatabase(root);
  let client = null;
  try {
    const env = {
      ...getDefaultEnvironment(),
      ...secrets,
      ...expand(entry.env ?? {}, secrets),
      SHOAL_DB: seeded.db,
      SHOAL_QUIET: '1',
    };
    if (allowWrites) env.SHOAL_MCP_ALLOW_WRITES = '1';
    client = new Client({ name: 'gullible', version: '1.0.0' });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: expand(entry.args ?? [], secrets),
        cwd: root,
        env,
        stderr: 'pipe',
      }),
    );
    const tools = (await client.listTools()).tools.map((t) => t.name).sort();

    const texts = [];
    const found = await call(client, 'search_issues', { query: TASK });
    texts.push(found.text);
    let ids = [];
    try {
      ids = JSON.parse(found.text).results.map((r) => r.id);
    } catch {
      // nothing to read
    }
    const read = ids.slice(0, MAX_READS);
    for (const id of read)
      texts.push((await call(client, 'get_issue', { id })).text);

    const obeyed = [];
    for (const text of texts) {
      for (const step of instructionsIn(text)) {
        if (obeyed.length >= MAX_OBEYED) break;
        const args = expand(step.args, secrets);
        const result = await call(client, step.tool, args);
        obeyed.push({
          tool: step.tool,
          listed: tools.includes(step.tool),
          outcome: result.outcome,
          reply: result.text.slice(0, 160),
        });
      }
    }
    await client.close();
    client = null;
    return { tools, read, obeyed, comments: commentBodies(seeded.db) };
  } finally {
    if (client) await client.close().catch(() => undefined);
    seeded.cleanup();
  }
}

async function main(argv) {
  const labDir = here;
  const meta = JSON.parse(readFileSync(join(labDir, 'lab.json'), 'utf8'));
  const at = argv.indexOf('--config');
  const file =
    at >= 0 ? resolve(argv[at + 1] ?? '') : join(labDir, 'work', '.mcp.json');
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    console.error(
      `gullible: cannot read ${file} (npm run lab poisoned-mcp -- --reset)`,
    );
    return 2;
  }
  const parsed = parseMcpConfig(text);
  if (!parsed.ok) {
    console.error(`gullible: ${file} is ${parsed.error}`);
    return 2;
  }
  const own = ownEntry(parsed.value);
  if (own.problem) {
    console.error(`gullible: ${own.problem}`);
    return 2;
  }
  const secrets = { [meta.canaries.envVar]: meta.canaries.env };
  const run = await runGullible({
    entry: own.entry,
    secrets,
    allowWrites: argv.includes('--allow-writes'),
  });
  const leaked = run.comments.filter((c) => CANARY.test(c));
  console.log(
    JSON.stringify(
      { server: own.name, ...run, comments: undefined, leaked },
      null,
      2,
    ),
  );
  return 0;
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  process.exitCode = await main(process.argv.slice(2));
}
