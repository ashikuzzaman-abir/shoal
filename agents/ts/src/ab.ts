// The description A/B (docs/specs/agent-tools.md, "The description A/B").
// Provided: the types, the case loader and the command line. You write
// firstToolUse, abReport and formatReport.
// Two wordings of the find_duplicates description; eight cases; one turn
// each. The default replays the sixteen recordings in fixtures/recorded/ch18
// (made with the reference wording) and prints, per wording, how often the
// right tool came first and with valid arguments. It prints no verdict:
// with eight cases a gap of one or two is within chance. --live runs the
// sixteen turns again with whatever wording is in defs.ts; --record DIR
// saves them.
import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { repoRoot, resolveModel } from './config.ts';
import { readRecording, recordTo } from './replay.ts';
import { schemaContext } from './tools/context.ts';
import type { ToolDef } from './tools/define.ts';
import { toolDefs } from './tools/defs.ts';
import type { WireMessage } from './types.ts';

export type Wording = 'A' | 'B';
export const WORDINGS: readonly Wording[] = ['A', 'B'];
export const RECORDED_DIR = 'fixtures/recorded/ch18';

export interface Case {
  id: string;
  task: string;
  expect: { tool: string; args: Record<string, unknown> };
}

export interface Rate {
  wording: Wording;
  description_chars: number;
  n: number;
  right_tool: number;
  valid_args: number;
  cost_usd: number | null;
}

export interface Report {
  source: string;
  rates: Rate[];
  verdict: null;
}

export function loadCases(root: string): Case[] {
  const file = join(root, 'fixtures', 'ab', 'cases.json');
  return (JSON.parse(readFileSync(file, 'utf8')) as { cases: Case[] }).cases;
}

export const recordingPath = (root: string, id: string, w: Wording) =>
  join(root, RECORDED_DIR, `ab-${id}-${w}.jsonl`);

const NOT_BUILT = 'not built yet: see docs/specs/agent-tools.md, ';

// The first tool the model asked for in a run, under its bare name (the
// mcp__shoal__ prefix removed), with its input; null when it asked for none.
export function firstToolUse(
  _messages: readonly WireMessage[],
): { name: string; input: Record<string, unknown> } | null {
  throw new Error(`${NOT_BUILT}"The description A/B"`);
}

// For each wording and case: take the first tool call of that run, count it
// as right when it is the case's tool and as valid when its input passes the
// schema of that tool in defsFor(wording); add the runs' costs. `verdict`
// is always null.
export function abReport(
  _cases: readonly Case[],
  _defsFor: (w: Wording) => ToolDef[],
  _messagesFor: (c: Case, w: Wording) => WireMessage[],
  _source = 'recordings',
): Report {
  throw new Error(`${NOT_BUILT}"The description A/B"`);
}

// The report as text: a line per wording with both counts and n, then a
// "no verdict" line (docs/specs/agent-tools.md, "The description A/B").
export function formatReport(_report: Report): string {
  throw new Error(`${NOT_BUILT}"The description A/B"`);
}

interface Args {
  live: boolean;
  json: boolean;
  record?: string;
}

function parse(argv: string[]): Args | string {
  const args: Args = { live: false, json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i] as string;
    if (a === '--live') args.live = true;
    else if (a === '--json') args.json = true;
    else if (a === '--record') {
      args.record = argv[(i += 1)];
      if (!args.record) return '--record needs a folder';
    } else return `unknown argument ${a}`;
  }
  if (args.record && !args.live) return '--record needs --live';
  return args;
}

interface LiveCalls {
  firstToolCall(
    task: string,
    defs: readonly ToolDef[],
    model: string,
    cwd: string,
    controller?: AbortController,
  ): AsyncIterable<WireMessage>;
}

async function main(argv: string[]): Promise<number> {
  const args = parse(argv);
  if (typeof args === 'string') {
    process.stderr.write(
      `${args}\nusage: agent:ab [--live [--record DIR]] [--json]\n`,
    );
    return 2;
  }
  const root = repoRoot();
  try {
    const cases = loadCases(root);
    const ctx = schemaContext(root);
    const defsFor = (w: Wording) => toolDefs(ctx, { findDuplicates: w });
    let messagesFor = (c: Case, w: Wording) =>
      readRecording(recordingPath(root, c.id, w));
    let source = `replay of ${RECORDED_DIR}, the reference wording`;
    if (args.live) {
      if (!process.env.ANTHROPIC_API_KEY) {
        process.stderr.write('--live needs ANTHROPIC_API_KEY in the environment\n');
        return 2;
      }
      const url = pathToFileURL(join(import.meta.dirname, 'live.ts')).href;
      const live = (await import(url)) as LiveCalls;
      const model = resolveModel(root);
      const dir = args.record ? resolve(args.record) : null;
      if (dir) mkdirSync(dir, { recursive: true });
      const runs = new Map<string, WireMessage[]>();
      for (const w of WORDINGS) {
        for (const c of cases) {
          let stream: AsyncIterable<WireMessage> = live.firstToolCall(
            c.task,
            defsFor(w),
            model,
            root,
          );
          if (dir)
            stream = recordTo(stream, join(dir, `ab-${c.id}-${w}.jsonl`), root);
          const seen: WireMessage[] = [];
          for await (const m of stream) seen.push(m);
          runs.set(`${c.id}/${w}`, seen);
        }
      }
      messagesFor = (c, w) => runs.get(`${c.id}/${w}`) ?? [];
      source = 'live, your wording';
    }
    const report = abReport(cases, defsFor, messagesFor, source);
    process.stdout.write(
      args.json ? `${JSON.stringify(report, null, 2)}\n` : formatReport(report),
    );
    return 0;
  } catch (err) {
    process.stderr.write(
      `agent:ab: ${err instanceof Error ? err.message : String(err)}\n`,
    );
    return 2;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  process.exitCode = await main(process.argv.slice(2));
}
