// shoal-explain, the command line. Replay is the default; --live calls the
// model and needs ANTHROPIC_API_KEY. See docs/specs/explain.md.
import { existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DEFAULT_RECORDING, repoRoot, resolveModel } from './config.ts';
import { consume } from './consume.ts';
import { loadIssue } from './issues.ts';
import { buildOptions } from './options.ts';
import { buildPrompt } from './prompt.ts';
import { recordTo, replay } from './replay.ts';
import type { LiveModule, WireMessage } from './types.ts';

const USAGE =
  'usage: shoal-explain <issue-id> [--live] [--record FILE] [--replay FILE]\n' +
  '                     [--max-turns N] [--budget-usd X]\n';

interface Args {
  id: number;
  live: boolean;
  record?: string;
  replay?: string;
  maxTurns?: number;
  budgetUsd?: number;
}

function parse(argv: string[]): Args | string {
  const args: Args = { id: NaN, live: false };
  const words: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i] as string;
    const value = () => argv[(i += 1)];
    if (a === '--live') args.live = true;
    else if (a === '--record') args.record = value();
    else if (a === '--replay') args.replay = value();
    else if (a === '--max-turns') args.maxTurns = Number(value());
    else if (a === '--budget-usd') args.budgetUsd = Number(value());
    else if (a.startsWith('-')) return `unknown option ${a}`;
    else words.push(a);
  }
  if (words.length !== 1 || !/^\d+$/.test(words[0] as string)) {
    return 'give one issue id';
  }
  args.id = Number(words[0]);
  for (const key of ['record', 'replay'] as const) {
    if (key in args && !args[key]) return `--${key} needs a file`;
  }
  const nums = [args.maxTurns, args.budgetUsd];
  if (nums.some((n) => n !== undefined && !(n > 0))) {
    return '--max-turns and --budget-usd must be positive numbers';
  }
  return args;
}

function recordingFor(root: string, file: string, id: number): string | null {
  const meta = file.replace(/\.jsonl$/, '.meta.json');
  if (!existsSync(meta)) return null;
  const said = (JSON.parse(readFileSync(meta, 'utf8')) as { issue_id?: number })
    .issue_id;
  if (said === undefined || said === id) return null;
  return `${relative(root, file)} answers issue ${said}, not ${id}; use --live`;
}

async function main(argv: string[]): Promise<number> {
  const args = parse(argv);
  if (typeof args === 'string') {
    process.stderr.write(`${args}\n${USAGE}`);
    return 2;
  }
  const root = repoRoot();
  try {
    const issue = loadIssue(root, args.id);
    const options = buildOptions({
      model: resolveModel(root),
      cwd: root,
      maxTurns: args.maxTurns,
      maxBudgetUsd: args.budgetUsd,
    });
    const controller = new AbortController();
    let stream: AsyncIterable<WireMessage>;
    if (args.live) {
      if (!process.env.ANTHROPIC_API_KEY) {
        process.stderr.write('--live needs ANTHROPIC_API_KEY in the environment\n');
        return 2;
      }
      const url = pathToFileURL(join(import.meta.dirname, 'live.ts')).href;
      const live = (await import(url)) as LiveModule;
      stream = live.liveMessages(buildPrompt(issue), options, controller);
    } else {
      const file = resolve(root, args.replay ?? DEFAULT_RECORDING);
      const problem = recordingFor(root, file, args.id);
      if (problem) {
        process.stderr.write(`${problem}\n`);
        return 2;
      }
      stream = replay(file);
    }
    if (args.record) stream = recordTo(stream, args.record, root);
    const result = await consume(stream, {
      issueId: args.id,
      onAbort: () => controller.abort(),
    });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return result.status === 'ok' ? 0 : 1;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`shoal-explain: ${message}\n`);
    return 2;
  }
}

process.exitCode = await main(process.argv.slice(2));
