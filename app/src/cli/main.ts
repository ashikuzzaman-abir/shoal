import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defaultDbPath } from '../config.ts';
import { openDatabase } from '../db.ts';
import { VERSION } from '../version.ts';
import { COMMANDS, UsageError, findCommand, parseCommand } from './args.ts';
import type { CommandSpec } from './args.ts';
import * as commands from './commands.ts';
import type { CliIO, Ctx } from './commands.ts';
import { webhooks } from './webhooks.ts';

export type { CliIO };

type Handler = (ctx: Ctx) => void | Promise<void>;

const HANDLERS: Record<string, Handler> = {
  list: commands.list,
  search: commands.search,
  show: commands.show,
  create: commands.create,
  edit: commands.edit,
  close: commands.close,
  reopen: commands.reopen,
  comment: commands.comment,
  label: commands.label,
  assign: commands.assign,
  unassign: commands.unassign,
  delete: commands.remove,
  reminders: commands.reminders,
  webhooks,
  seed: commands.seed,
  migrate: commands.runMigrate,
};

function usageText(): string {
  const width = Math.max(...COMMANDS.map((c) => c.name.length));
  const rows = COMMANDS.map((c) => `  ${c.name.padEnd(width)}  ${c.summary}`);
  return [
    `shoal ${VERSION} - a small issue tracker`,
    '',
    'Usage: shoal <command> [options]',
    '',
    'Commands:',
    ...rows,
    '',
    'Run "shoal <command> --help" for the options of one command.',
    'The database is --db PATH, else $SHOAL_DB, else data/shoal.db.',
    '',
  ].join('\n');
}

function commandHelp(spec: CommandSpec): string {
  return `${spec.summary}\n\nUsage: ${spec.usage}\n`;
}

function defaultIO(): CliIO {
  return {
    stdout: (s) => void process.stdout.write(s),
    stderr: (s) => void process.stderr.write(s),
    env: process.env,
    now: () => new Date(),
  };
}

// Runs one command line and returns the exit code: 0 done, 1 could not
// do it, 2 usage mistake.
export async function run(
  argv: string[],
  overrides: Partial<CliIO> = {},
): Promise<number> {
  const io: CliIO = { ...defaultIO(), ...overrides };
  const [name, ...rest] = argv;
  if (name === undefined) {
    io.stderr(usageText());
    return 2;
  }
  if (name === '--version' || name === '-v') {
    io.stdout(`shoal ${VERSION}\n`);
    return 0;
  }
  if (name === 'help' || name === '--help' || name === '-h') {
    io.stdout(usageText());
    return 0;
  }

  let db = io.db;
  const opened = db === undefined;
  try {
    const spec = findCommand(name);
    if (!spec) {
      throw new UsageError(`unknown command: ${name} (try "shoal help")`);
    }
    const { values, positionals } = parseCommand(spec, rest);
    if (values.help) {
      io.stdout(commandHelp(spec));
      return 0;
    }
    const dbLabel =
      (typeof values.db === 'string' ? values.db : undefined) ??
      io.env.SHOAL_DB ??
      defaultDbPath();
    db ??= openDatabase(dbLabel, { apply: name !== 'migrate' });
    const handler = HANDLERS[name] as Handler;
    await handler({ db, io, values, args: positionals, dbLabel });
    return 0;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    io.stderr(`shoal: ${message}\n`);
    return err instanceof UsageError ? 2 : 1;
  } finally {
    if (opened && db) db.close();
  }
}

function isEntryPoint(): boolean {
  const script = process.argv[1];
  if (!script) return false;
  try {
    return realpathSync(script) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  process.exitCode = await run(process.argv.slice(2));
}
