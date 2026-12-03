import { parseArgs } from 'node:util';
import type { ParseArgsOptionsConfig } from 'node:util';

// A mistake in how the command was typed. Exit code 2.
export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UsageError';
  }
}

// A command that was understood but could not be done. Exit code 1.
export class CliError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CliError';
  }
}

export type Values = Record<string, string | boolean | undefined>;

export interface CommandSpec {
  name: string;
  summary: string;
  usage: string;
  options: ParseArgsOptionsConfig;
  min: number;
  max: number;
}

const DB = { type: 'string' } as const;
const JSON_FLAG = { type: 'boolean' } as const;
const TEXT = { type: 'string' } as const;

export const COMMANDS: CommandSpec[] = [
  {
    name: 'list',
    summary: 'List issues (default: open and in_progress)',
    usage:
      'shoal list [--status FILTER] [--label NAME] [--priority P] ' +
      '[--assignee NAME] [--limit N] [--json] [--db PATH]',
    options: {
      status: TEXT,
      label: TEXT,
      priority: TEXT,
      assignee: TEXT,
      limit: TEXT,
      json: JSON_FLAG,
      db: DB,
    },
    min: 0,
    max: 0,
  },
  {
    name: 'search',
    summary: 'Find issues by the words in their title or body',
    usage:
      'shoal search <words...> [--status FILTER] [--label NAME] ' +
      '[--priority P] [--assignee NAME] [--limit N] [--json] [--db PATH]',
    options: {
      status: TEXT,
      label: TEXT,
      priority: TEXT,
      assignee: TEXT,
      limit: TEXT,
      json: JSON_FLAG,
      db: DB,
    },
    min: 1,
    max: 100,
  },
  {
    name: 'show',
    summary: 'Show one issue with its comments',
    usage: 'shoal show <id> [--json] [--db PATH]',
    options: { json: JSON_FLAG, db: DB },
    min: 1,
    max: 1,
  },
  {
    name: 'create',
    summary: 'Create an issue',
    usage:
      'shoal create <title> [--body TEXT] [--due DATE] [--status S] ' +
      '[--priority P] [--json] [--db PATH]',
    options: {
      body: TEXT,
      due: TEXT,
      status: TEXT,
      priority: TEXT,
      json: JSON_FLAG,
      db: DB,
    },
    min: 1,
    max: 1,
  },
  {
    name: 'edit',
    summary: 'Change an issue (--due none clears the date)',
    usage:
      'shoal edit <id> [--title T] [--body T] [--due D] [--status S] ' +
      '[--priority P] [--db PATH]',
    options: {
      title: TEXT,
      body: TEXT,
      due: TEXT,
      status: TEXT,
      priority: TEXT,
      db: DB,
    },
    min: 1,
    max: 1,
  },
  {
    name: 'close',
    summary: 'Close an issue',
    usage: 'shoal close <id> [--db PATH]',
    options: { db: DB },
    min: 1,
    max: 1,
  },
  {
    name: 'reopen',
    summary: 'Reopen a closed issue',
    usage: 'shoal reopen <id> [--db PATH]',
    options: { db: DB },
    min: 1,
    max: 1,
  },
  {
    name: 'comment',
    summary: 'Add a comment to an issue',
    usage: 'shoal comment <id> <text> [--author NAME] [--db PATH]',
    options: { author: TEXT, db: DB },
    min: 2,
    max: 2,
  },
  {
    name: 'label',
    summary: 'Add, remove or list labels',
    usage:
      'shoal label add <id> <name> | shoal label remove <id> <name> | ' +
      'shoal label list [<id>] [--json] [--db PATH]',
    options: { json: JSON_FLAG, db: DB },
    min: 1,
    max: 3,
  },
  {
    name: 'assign',
    summary: 'Name the person responsible for an issue',
    usage: 'shoal assign <id> <name> [--db PATH]',
    options: { db: DB },
    min: 2,
    max: 2,
  },
  {
    name: 'unassign',
    summary: 'Clear the assignee of an issue',
    usage: 'shoal unassign <id> [--db PATH]',
    options: { db: DB },
    min: 1,
    max: 1,
  },
  {
    name: 'delete',
    summary: 'Delete an issue and its comments',
    usage: 'shoal delete <id> --yes [--db PATH]',
    options: { yes: { type: 'boolean' }, db: DB },
    min: 1,
    max: 1,
  },
  {
    name: 'reminders',
    summary: 'List the issues due by a day, or write their reminders',
    usage:
      'shoal reminders [--date D] [--overdue] [--json] [--db PATH] | ' +
      'shoal reminders send --outbox DIR [--date D] [--overdue] [--db PATH]',
    options: {
      date: TEXT,
      json: JSON_FLAG,
      outbox: TEXT,
      overdue: JSON_FLAG,
      db: DB,
    },
    min: 0,
    max: 1,
  },
  {
    name: 'webhooks',
    summary: 'Add, list or remove webhooks, and deliver their events',
    usage:
      'shoal webhooks add <url> --events E1,E2 [--json] | list [--json] | ' +
      'remove <id> | deliver [--once] [--interval SEC] | ' +
      'deliveries [--status S] [--json]  (each with [--db PATH])',
    options: {
      events: TEXT,
      json: JSON_FLAG,
      once: { type: 'boolean' },
      interval: TEXT,
      status: TEXT,
      db: DB,
    },
    min: 1,
    max: 2,
  },
  {
    name: 'seed',
    summary: 'Load the sample issues from a JSON file',
    usage: 'shoal seed [--file PATH] [--reset] [--db PATH]',
    options: { file: TEXT, reset: { type: 'boolean' }, db: DB },
    min: 0,
    max: 0,
  },
  {
    name: 'migrate',
    summary: 'Apply pending database migrations',
    usage: 'shoal migrate [--db PATH]',
    options: { db: DB },
    min: 0,
    max: 0,
  },
];

export function findCommand(name: string): CommandSpec | undefined {
  return COMMANDS.find((c) => c.name === name);
}

export interface Parsed {
  values: Values;
  positionals: string[];
}

export function parseCommand(spec: CommandSpec, argv: string[]): Parsed {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      options: { ...spec.options, help: { type: 'boolean', short: 'h' } },
      allowPositionals: true,
      strict: true,
    });
  } catch (err) {
    throw new UsageError(explain(err));
  }
  const values = parsed.values as Values;
  const positionals = parsed.positionals;
  if (values.help) return { values, positionals };
  if (positionals.length < spec.min) {
    throw new UsageError(`missing argument. Usage: ${spec.usage}`);
  }
  if (positionals.length > spec.max) {
    throw new UsageError(`too many arguments. Usage: ${spec.usage}`);
  }
  return { values, positionals };
}

function firstLine(text: string): string {
  return text.split('\n')[0] ?? text;
}

// Node words one mistake oddly: a value that starts with a dash.
function explain(err: unknown): string {
  if (!(err instanceof Error)) return 'bad usage';
  const dash = /^Option '(--[\w-]+)' argument is ambiguous/.exec(err.message);
  if (dash) {
    return (
      `${dash[1]} needs a value; if it starts with a dash, ` +
      `write ${dash[1]}=VALUE`
    );
  }
  const missing = /^Option '(--[\w-]+) <value>' argument missing/.exec(err.message);
  if (missing) return `${missing[1]} needs a value`;
  return firstLine(err.message);
}

export function parseIssueId(raw: string): number {
  if (!/^[1-9]\d*$/.test(raw)) {
    throw new UsageError(`not a valid issue id: ${raw}`);
  }
  return Number(raw);
}
