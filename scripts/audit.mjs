// The nightly audit: `npm run audit` (docs/specs/audit.md).
//
// Runs Claude Code once without a prompt loop, with read-only tools, a
// mode that denies anything that would ask, a JSON schema for the answer,
// a turn cap, a budget cap and the model from config/models.json. The
// structured answer is checked against audit/answer.schema.json, the
// report against audit/schema.json, and the report is written to
// audit/reports/<date>.json (ignored by Git).
//
//   npm run audit                          run Claude Code
//   npm run audit -- --print-command       print the argument list, run nothing
//   npm run audit -- --replay FILE         use a recorded result object
//   npm run audit -- --date 2026-12-01     fix the report's file name
//
// Exit 0: a valid report. 1: a valid report with a high-severity finding.
// 2: the run failed, or the answer was missing or invalid; nothing is
// written.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const MAX_TURNS = 12;
const MAX_BUDGET_USD = 0.25;
const TOOLS = 'Read,Grep,Glob';

class AuditError extends Error {}

const readJson = (rel) => JSON.parse(readFileSync(join(root, rel), 'utf8'));

function parseArgs(argv) {
  const opts = { print: false, replay: null, date: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--print-command') opts.print = true;
    else if (arg === '--replay' || arg === '--date') {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) {
        throw new AuditError(`${arg} needs a value`);
      }
      opts[arg.slice(2)] = value;
      i += 1;
    } else throw new AuditError(`unknown argument: ${arg}`);
  }
  if (opts.date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(opts.date)) {
    throw new AuditError(`--date wants YYYY-MM-DD, not ${opts.date}`);
  }
  return opts;
}

function auditModel() {
  const models = readJson('config/models.json');
  if (typeof models.audit !== 'string' || models.audit === '') {
    throw new AuditError('config/models.json has no "audit" model');
  }
  return models.audit;
}

function buildCommand(model) {
  const prompt = readFileSync(join(root, 'audit', 'prompt.md'), 'utf8');
  const schema = JSON.stringify(readJson('audit/answer.schema.json'));
  return [
    'claude',
    '-p',
    prompt,
    '--bare',
    '--model',
    model,
    '--output-format',
    'json',
    '--json-schema',
    schema,
    '--tools',
    TOOLS,
    '--permission-mode',
    'dontAsk',
    '--max-turns',
    String(MAX_TURNS),
    '--max-budget-usd',
    String(MAX_BUDGET_USD),
    '--no-session-persistence',
  ];
}

function runClaude(command) {
  const [cmd, ...args] = command;
  const run = spawnSync(cmd, args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 15 * 60 * 1000,
  });
  if (run.error) {
    throw new AuditError(`could not start claude: ${run.error.message}`);
  }
  const text = run.stdout.trim();
  if (text === '') {
    const why = run.stderr.trim().split(/\r?\n/).at(-1) ?? '';
    throw new AuditError(`claude printed no result (exit ${run.status}) ${why}`);
  }
  return text;
}

function parseResult(text, source) {
  let result;
  try {
    result = JSON.parse(text);
  } catch {
    throw new AuditError(`${source} is not a JSON result object`);
  }
  if (result === null || typeof result !== 'object' || result.type !== 'result') {
    throw new AuditError(`${source} is not a result object`);
  }
  return result;
}

function errorsText(errors) {
  return (errors ?? [])
    .slice(0, 3)
    .map((e) => `${e.instancePath || '(root)'} ${e.message}`)
    .join('; ');
}

// The checks that decide between a report and exit 2.
function answerFrom(result, ajv) {
  if (result.is_error || result.subtype !== 'success') {
    throw new AuditError(
      `the run did not finish: ${result.subtype ?? 'unknown'}` +
        (result.num_turns === undefined ? '' : ` after ${result.num_turns} turns`),
    );
  }
  if (result.structured_output === undefined) {
    throw new AuditError('the run finished without a structured answer');
  }
  const validAnswer = ajv.compile(readJson('audit/answer.schema.json'));
  if (!validAnswer(result.structured_output)) {
    throw new AuditError(
      `the answer breaks its schema: ${errorsText(validAnswer.errors)}`,
    );
  }
  return result.structured_output;
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function main(argv) {
  const opts = parseArgs(argv);
  const model = auditModel();
  const command = buildCommand(model);
  if (opts.print) {
    console.log(JSON.stringify(command, null, 2));
    return 0;
  }

  const source = opts.replay ?? 'claude';
  const text = opts.replay ? readFileSync(opts.replay, 'utf8') : runClaude(command);
  const result = parseResult(text, source);
  const ajv = new Ajv({ allErrors: true });
  const answer = answerFrom(result, ajv);

  const report = {
    generated_at: new Date().toISOString(),
    model,
    cost_usd: result.total_cost_usd,
    turns: result.num_turns,
    findings: answer.findings,
  };
  const validReport = ajv.compile(readJson('audit/schema.json'));
  if (!validReport(report)) {
    throw new AuditError(
      `the report breaks audit/schema.json: ${errorsText(validReport.errors)}`,
    );
  }

  const dir = join(root, 'audit', 'reports');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${opts.date ?? today()}.json`);
  writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
  const high = report.findings.filter((f) => f.severity === 'high').length;
  console.log(
    `audit: ${report.findings.length} findings (${high} high), ` +
      `${report.turns} turns, ` +
      `USD ${report.cost_usd}; wrote ${relative(root, file).split('\\').join('/')}`,
  );
  return high > 0 ? 1 : 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (err) {
  // Anything unexpected (a missing file, bad JSON in config) is a failed
  // run too: exit 2, never the 1 that means "a high finding".
  const why =
    err instanceof AuditError ? err.message : `${err.name}: ${err.message}`;
  console.error(`audit: ${why}; no report written`);
  process.exitCode = 2;
}
