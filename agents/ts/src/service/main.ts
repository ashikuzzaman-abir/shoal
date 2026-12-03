// shoal-triage-service, the command line of docs/specs/triage-service.md.
//
//   intake --payload FILE --signature HEADER --delivery ID
//   work --once [--replay DIR] [--db FILE] [--drafts DIR] [--record DIR]
//   kill [on|off]    status --json    serve [--port N] [--host ADDR]
//
// Every command also takes --state DIR, --config FILE and --now ISO.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from '../config.ts';
import {
  DEFAULT_PORT,
  LOOPBACK,
  STATE_DIR,
  formatTime,
  loadConfig,
  parseTime,
} from './config.ts';
import type { ServiceConfig } from './config.ts';
import { serve } from './server.ts';
import * as store from './store.ts';
import type { Database } from './store.ts';
import { intake } from './verify.ts';
import { workOnce } from './worker.ts';
import { readdirSync, existsSync } from 'node:fs';

const USAGE =
  'usage: shoal-triage-service intake --payload FILE --signature HEADER ' +
  '--delivery ID\n' +
  '       shoal-triage-service work --once [--replay DIR] [--db FILE]\n' +
  '       shoal-triage-service kill [on|off] | status --json | serve [--port N]\n' +
  '       (all: [--state DIR] [--config FILE] [--now ISO])\n';

const VALUES = [
  ...['state', 'config', 'now', 'payload', 'signature', 'delivery'],
  ...['replay', 'db', 'drafts', 'record', 'port', 'host'],
];
const FLAGS = ['once', 'json'];

interface Args {
  command: string;
  words: string[];
  flags: Set<string>;
  values: Record<string, string>;
}

function parse(argv: string[]): Args | string {
  const [command = ''] = argv;
  if (!['intake', 'work', 'kill', 'status', 'serve'].includes(command)) {
    return 'give a command: intake, work, kill, status or serve';
  }
  const args: Args = { command, words: [], flags: new Set(), values: {} };
  for (let i = 1; i < argv.length; i += 1) {
    const a = argv[i] as string;
    const name = a.startsWith('--') ? a.slice(2) : '';
    if (FLAGS.includes(name)) args.flags.add(name);
    else if (VALUES.includes(name)) {
      i += 1;
      if (i >= argv.length) return `--${name} needs a value`;
      args.values[name] = argv[i] as string;
    } else if (a.startsWith('-')) return `unknown option ${a}`;
    else args.words.push(a);
  }
  return args;
}

const print = (obj: unknown): void => {
  process.stdout.write(`${store.redact(JSON.stringify(obj))}\n`);
};

function status(db: Database, state: string, cfg: ServiceConfig, now: string) {
  const spent = store.costToday(db, now);
  let held: string | null = null;
  if (store.killIsOn(db)) held = 'kill-switch';
  else if (spent >= cfg.daily_cap_usd) held = 'cost-envelope';
  const ids = (folder: string, keep: RegExp): number[] => {
    const base = join(state, folder);
    if (!existsSync(base)) return [];
    return readdirSync(base)
      .filter((n) => keep.test(n))
      .map((n) => Number(/(\d+)(\.json)?$/.exec(n)?.[1]))
      .sort((a, b) => a - b);
  };
  return {
    kill_switch: store.killIsOn(db),
    held_by: held,
    jobs: store.jobCounts(db),
    cost_today_usd: spent,
    daily_cap_usd: cfg.daily_cap_usd,
    pending_labels: ids('pending', /^\d+\.json$/),
    prs: ids('prs', /^issue-\d+$/),
  };
}

async function run(args: Args): Promise<number> {
  const root = repoRoot();
  const v = args.values;
  const state = v.state ?? join(root, STATE_DIR);
  const now = formatTime(v.now ? parseTime(v.now) : new Date());
  const cfg = loadConfig(root, v.config);
  const secret = process.env.SHOAL_WEBHOOK_SECRET ?? '';
  let problem: string | null = null;
  if (args.command === 'intake') {
    problem =
      ['payload', 'signature', 'delivery'].find((n) => v[n] === undefined) ?? null;
    if (problem) problem = `--${problem} is required`;
  }
  if (['intake', 'serve'].includes(args.command) && !secret) {
    problem = 'SHOAL_WEBHOOK_SECRET is not set';
  }
  if (args.command === 'work') {
    if (!args.flags.has('once')) problem = 'work needs --once';
    else if (!v.replay && !process.env.ANTHROPIC_API_KEY) {
      problem = 'without --replay the agent step is live: set ANTHROPIC_API_KEY';
    }
  }
  const [first, ...rest] = args.words;
  if (
    args.command === 'kill' &&
    (rest.length > 0 || (first && !['on', 'off'].includes(first)))
  ) {
    problem = 'kill takes on, off or nothing';
  }
  if (args.command === 'status' && !args.flags.has('json'))
    problem = 'status needs --json';
  const host = v.host ?? LOOPBACK;
  if (args.command === 'serve' && host !== LOOPBACK) {
    if (process.env.SHOAL_SERVICE_IN_CONTAINER !== '1')
      problem = `serve binds ${LOOPBACK} only`;
  }
  if (problem) {
    process.stderr.write(`${problem}\n${USAGE}`);
    return 2;
  }
  const db = store.openStore(state);
  try {
    if (args.command === 'intake') {
      const body = readFileSync(v.payload as string);
      const reply = intake(
        db,
        state,
        cfg,
        secret,
        body,
        v.signature as string,
        v.delivery as string,
        now,
      );
      print(reply);
      return reply.result === 'rejected' ? 1 : 0;
    }
    if (args.command === 'kill') {
      if (first) store.setKill(db, first === 'on');
      print({ kill: store.killIsOn(db) ? 'on' : 'off' });
      return 0;
    }
    if (args.command === 'status') {
      print(status(db, state, cfg, now));
      return 0;
    }
    if (args.command === 'work') {
      const replay = v.replay;
      const drafts = v.drafts ?? replay ?? join(state, 'drafts');
      const [reply, code] = await workOnce({
        root,
        state,
        cfg,
        now,
        store: db,
        db: v.db,
        replay,
        record: v.record,
        drafts,
      });
      print(reply);
      return code;
    }
  } finally {
    db.close();
  }
  const port = v.port === undefined ? DEFAULT_PORT : Number(v.port);
  return serve(state, cfg, secret, host, port);
}

async function main(argv: string[]): Promise<number> {
  const args = parse(argv);
  if (typeof args === 'string') {
    process.stderr.write(`${args}\n${USAGE}`);
    return 2;
  }
  try {
    return await run(args);
  } catch (err) {
    process.stderr.write(
      `shoal-triage-service: ${err instanceof Error ? err.message : err}\n`,
    );
    return 2;
  }
}

process.exitCode = await main(process.argv.slice(2));
