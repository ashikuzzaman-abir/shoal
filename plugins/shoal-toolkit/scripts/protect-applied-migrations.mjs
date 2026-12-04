// protect-applied-migrations: a PreToolUse hook for Edit, Write, Bash and
// PowerShell (docs/specs/hooks.md). It blocks any change to a file that
// already exists under migrations/applied/, which CLAUDE.md says is never
// edited, and shell commands that remove, move or overwrite one. Writing a
// new file there, the release step, is allowed.
//
// Reads one JSON event on stdin. Exit 0 lets the call run; exit 2 blocks it
// and the reason on stderr goes back to Claude. It fails closed: an event it
// cannot read, or a command it cannot follow that mentions the folder, is
// blocked. It never writes a file.
//
// Tested on Windows 11 (Git Bash) with Node 22.18. A PowerShell 5.1 hand
// test on one machine did not get that far: the piped event reached Node
// with a byte-order mark and the hook refused it as not valid JSON, so pipe
// hand tests from Git Bash. Node standard library only and no shell, so it
// is meant to behave the same on macOS and Linux; it has not been run there
// yet.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { posix } from 'node:path';

const APPLIED = 'migrations/applied';
const SELF = '.claude/hooks/protect-applied-migrations.mjs';
const FOLD = process.platform === 'win32' || process.platform === 'darwin';

// Command names, lower case, without .exe. Readers never change a file.
const words = (text) => new Set(text.trim().split(/\s+/));
const DELETERS = words('rm rmdir unlink shred del erase rd remove-item ri');
const MOVERS = words('mv move move-item mi ren rename rename-item rni');
const COPIERS = words('cp copy copy-item cpi install ln');
const WRITERS = words(`
  tee tee-object set-content sc add-content ac out-file clear-content clc
  truncate patch`);
const READERS = words(`
  cat head tail less more grep egrep fgrep rg ls dir wc diff cmp file stat
  sha256sum sha1sum md5sum shasum cksum echo printf type get-content gc
  select-string sls get-childitem gci get-item gi test-path get-filehash
  resolve-path sort uniq cut jq touch pwd write-output write-host
  measure-object tree realpath`);
const GIT_READERS = words(`
  status diff log show blame ls-files grep add cat-file rev-parse shortlog`);
const CD = words('cd chdir pushd set-location sl');
const PREFIXES = words('sudo command env time nohup exec builtin');
// Forms that hide what a command does: substitutions, eval, a nested shell
// or interpreter, xargs.
const OPAQUE = new RegExp(
  [
    /\$\(/,
    /`/,
    /<\(/,
    /\beval\b/,
    /\b(?:ba|z|da)?sh\s+-\w*c\b/,
    /\bpwsh\b/,
    /\bpowershell\b/,
    /\bxargs\b/,
    /\binvoke-expression\b/,
    /\biex\b/,
    /\b(?:node|python3?|perl|ruby)\s+-\w*[ec]\b/,
  ]
    .map((re) => re.source)
    .join('|'),
  'i',
);

class Blocked extends Error {
  constructor(reason, unreadable) {
    super(reason);
    this.unreadable = unreadable;
  }
}

// `unreadable` marks a call the hook could not follow, as opposed to one
// it understood and refused.
function block(reason, unreadable = false) {
  throw new Blocked(reason, unreadable);
}

// --- paths --------------------------------------------------------------

function slashes(path) {
  return path.replace(/\\/g, '/');
}

// An absolute path with forward slashes and no `.` or `..` segments.
// Git Bash spells F:\dev as /f/dev; on Windows that is read as F:/dev.
function absolute(path, base) {
  let p = slashes(path.trim());
  if (process.platform === 'win32' && /^\/[a-zA-Z](\/|$)/.test(p)) {
    p = `${p[1]}:/${p.slice(3)}`;
  }
  if (p === '~' || p.startsWith('~/'))
    p = slashes(process.env.HOME ?? '') + p.slice(1);
  const rooted =
    /^[a-zA-Z]:\//.test(p) || /^[a-zA-Z]:$/.test(p) || p.startsWith('/');
  const joined = rooted ? p : `${slashes(base)}/${p}`;
  const drive = /^[a-zA-Z]:/.exec(joined);
  if (drive) {
    const rest = posix.normalize(`/${joined.slice(2)}`);
    return `${drive[0]}${rest}`;
  }
  return posix.normalize(joined);
}

function fold(path) {
  return FOLD ? path.toLowerCase() : path;
}

// The path relative to the project root, or null when it lies outside.
function inProject(path, ctx) {
  const abs = absolute(path, ctx.cwd);
  const root = ctx.root.replace(/\/+$/, '');
  if (fold(abs) === fold(root)) return '';
  if (fold(abs).startsWith(`${fold(root)}/`)) return abs.slice(root.length + 1);
  return null;
}

// 'applied' for the folder or anything in it, 'ancestor' for a folder that
// holds it (the project root, migrations/), otherwise null.
function place(rel) {
  if (rel === null) return null;
  const r = fold(rel.replace(/\/+$/, ''));
  if (r === APPLIED || r.startsWith(`${APPLIED}/`)) return 'applied';
  if (r === '' || r === '.' || APPLIED.startsWith(`${r}/`)) return 'ancestor';
  return null;
}

const hasGlob = (rel) => /[*?[\]{}]/.test(rel);

function kind(rel, ctx) {
  const full = `${ctx.root}/${rel}`;
  if (!existsSync(full)) return 'none';
  try {
    return statSync(full).isDirectory() ? 'dir' : 'file';
  } catch {
    return 'file';
  }
}

function released(rel) {
  return `${rel} is a released migration, and released migrations are never changed`;
}

const UNREADABLE =
  'The hook blocks any call it cannot check; say what you meant to do, or ' +
  'ask the user to do it.';
const ADVICE =
  'Write a new migration in migrations/ instead and release it with git mv ' +
  '(CLAUDE.md, Migrations).';

// A change to the contents of `path`: blocked when it is an existing file
// in migrations/applied/, or a pattern that could match one.
function checkWrite(path, ctx) {
  const rel = inProject(path, ctx);
  if (place(rel) !== 'applied') return;
  if (hasGlob(rel)) block(`${rel} could match a released migration`);
  const k = kind(rel, ctx);
  if (k === 'file') block(released(rel));
}

// Removing or moving `path` away: blocked for anything in migrations/applied/
// and for a folder that holds it.
function checkRemove(path, ctx) {
  const rel = inProject(path, ctx);
  const where = place(rel);
  if (where === 'applied') block(released(rel === '' ? APPLIED : rel));
  if (where === 'ancestor') block(`${rel || 'the project root'} holds ${APPLIED}/`);
}

// The target of a copy or move: an existing folder in migrations/applied/
// receives each source under its own name.
function checkTarget(dest, sources, ctx) {
  const rel = inProject(dest, ctx);
  if (place(rel) !== 'applied') return;
  if (kind(rel, ctx) === 'dir') {
    for (const src of sources) {
      const name = posix.basename(slashes(src).replace(/\/+$/, ''));
      checkWrite(`${absolute(dest, ctx.cwd)}/${name}`, ctx);
    }
    return;
  }
  checkWrite(dest, ctx);
}

// --- shell commands -----------------------------------------------------

// Splits a command line into segments of words and redirect targets. Quotes
// are honoured; a backslash before a letter or digit is kept, because on
// Windows it is a path separator, so a path is never hidden by the parser.
function segments(command, powershell) {
  const out = [];
  let words = [];
  let redirects = [];
  let word = null;
  let redirectNext = false;
  const push = () => {
    if (word === null) return;
    if (redirectNext) redirects.push(word);
    else words.push(word);
    word = null;
    redirectNext = false;
  };
  const end = () => {
    push();
    if (words.length > 0 || redirects.length > 0) out.push({ words, redirects });
    words = [];
    redirects = [];
  };
  const escape = powershell ? '`' : '\\';
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i];
    if (ch === "'") {
      const close = command.indexOf("'", i + 1);
      if (close === -1) block('the command has an unclosed quote', true);
      word = (word ?? '') + command.slice(i + 1, close);
      i = close;
    } else if (ch === '"') {
      let j = i + 1;
      let text = '';
      while (j < command.length && command[j] !== '"') {
        if (
          command[j] === escape &&
          j + 1 < command.length &&
          /["$`\\]/.test(command[j + 1])
        ) {
          text += command[j + 1];
          j += 2;
        } else {
          text += command[j];
          j += 1;
        }
      }
      if (j >= command.length) block('the command has an unclosed quote', true);
      word = (word ?? '') + text;
      i = j;
    } else if (ch === escape && i + 1 < command.length) {
      const next = command[i + 1];
      if (!powershell && /[A-Za-z0-9_.-]/.test(next)) word = (word ?? '') + ch;
      else {
        word = (word ?? '') + next;
        i += 1;
      }
    } else if (/\s/.test(ch) && ch !== '\n') {
      push();
    } else if (ch === '\n' || ch === ';' || ch === '|' || ch === '&') {
      if (ch === '&' && command[i + 1] === '>') {
        push();
        redirectNext = true;
        i += command[i + 2] === '>' ? 2 : 1;
        continue;
      }
      end();
      if ((ch === '|' || ch === '&') && command[i + 1] === ch) i += 1;
    } else if (ch === '>') {
      if (word !== null && /^\d$/.test(word)) word = null;
      push();
      redirectNext = true;
      if (command[i + 1] === '>' || command[i + 1] === '|') i += 1;
      if (command[i + 1] === '&') {
        i += 1;
        while (/\d/.test(command[i + 1] ?? '')) i += 1;
        redirectNext = false;
      }
    } else if (ch === '<') {
      push();
      while (command[i + 1] === '<') i += 1;
    } else {
      word = (word ?? '') + ch;
    }
  }
  end();
  return out;
}

function commandName(word) {
  const base = posix.basename(slashes(word)).toLowerCase();
  return base.replace(/\.(exe|cmd|bat)$/, '');
}

function flagValue(words, names) {
  const i = words.findIndex((w) => names.includes(w.toLowerCase()));
  return i === -1 || i + 1 >= words.length
    ? null
    : { index: i + 1, value: words[i + 1] };
}

function checkSegment(seg, ctx) {
  for (const target of seg.redirects) checkWrite(target, ctx);
  let words = [...seg.words];
  while (
    words.length > 0 &&
    (/^\w+=/.test(words[0]) || PREFIXES.has(commandName(words[0])))
  ) {
    words = words.slice(1);
  }
  if (words.length === 0) return;
  const name = commandName(words[0]);
  let args = words.slice(1);
  if (name === 'git') {
    const sub = args.findIndex((a) => !a.startsWith('-'));
    if (sub === -1) return;
    const verb = args[sub].toLowerCase();
    args = args.slice(sub + 1);
    if (verb === 'rm')
      return args
        .filter((a) => !a.startsWith('-'))
        .forEach((a) => checkRemove(a, ctx));
    if (verb === 'mv') return checkMove(args, ctx);
    if (GIT_READERS.has(verb)) return;
    return checkUnknown(`git ${verb}`, args, ctx);
  }
  if (CD.has(name)) {
    const dir = args.find((a) => !a.startsWith('-'));
    ctx.cwd = dir === undefined ? ctx.root : absolute(dir, ctx.cwd);
    return;
  }
  const plain = args.filter((a) => !a.startsWith('-'));
  if (DELETERS.has(name)) return plain.forEach((a) => checkRemove(a, ctx));
  if (MOVERS.has(name)) return checkMove(args, ctx);
  if (COPIERS.has(name)) return checkCopy(args, ctx);
  if (WRITERS.has(name)) return plain.forEach((a) => checkWrite(a, ctx));
  if (name === 'sed' || name === 'perl' || name === 'awk' || name === 'gawk') {
    if (args.some((a) => /^-i|^--in-place/.test(a) || a === 'inplace')) {
      return plain.forEach((a) => checkWrite(a, ctx));
    }
    return;
  }
  if (name === 'dd') {
    return args
      .filter((a) => a.startsWith('of='))
      .forEach((a) => checkWrite(a.slice(3), ctx));
  }
  if (name === 'find') {
    if (args.some((a) => /^-(delete|exec|execdir|ok|okdir)$/.test(a))) {
      return checkUnknown('find with -delete or -exec', plain, ctx);
    }
    return;
  }
  if (READERS.has(name)) return;
  checkUnknown(name, args, ctx);
}

// Moves: every source leaves its place, and the target receives them.
function checkMove(args, ctx) {
  const named = flagValue(args, [
    '-destination',
    '-newname',
    '-t',
    '--target-directory',
  ]);
  const plain = args.filter((a, i) => !a.startsWith('-') && i !== named?.index);
  if (named) {
    plain.forEach((a) => checkRemove(a, ctx));
    if (args[named.index - 1].toLowerCase() !== '-newname')
      checkTarget(named.value, plain, ctx);
    return;
  }
  if (plain.length < 2) return plain.forEach((a) => checkRemove(a, ctx));
  const dest = plain[plain.length - 1];
  const sources = plain.slice(0, -1);
  sources.forEach((a) => checkRemove(a, ctx));
  checkTarget(dest, sources, ctx);
}

function checkCopy(args, ctx) {
  const named = flagValue(args, ['-destination', '-t', '--target-directory']);
  const plain = args.filter((a, i) => !a.startsWith('-') && i !== named?.index);
  if (named) return checkTarget(named.value, plain, ctx);
  if (plain.length < 2) return;
  checkTarget(plain[plain.length - 1], plain.slice(0, -1), ctx);
}

// A command this hook does not know: blocked when it names anything in
// migrations/applied/, because the hook cannot tell what it does there.
function checkUnknown(name, args, ctx) {
  for (const arg of args) {
    const value = arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : arg;
    for (const candidate of [arg, value]) {
      const rel = inProject(candidate, ctx);
      if (place(rel) === 'applied') {
        block(`it cannot tell what ${name} does to ${rel}, so it does not allow it`);
      }
    }
  }
}

function checkCommand(command, powershell, ctx) {
  if (OPAQUE.test(command) && /applied/i.test(command)) {
    block(
      `the command mentions ${APPLIED}/ in a form this hook cannot follow`,
      true,
    );
  }
  for (const seg of segments(command, powershell)) checkSegment(seg, ctx);
}

// --- the event ----------------------------------------------------------

// A call the hook cannot check is refused, never waved through.
const unreadable = (reason) => ({ block: true, reason, unreadable: true });

// Returns { block: false } or { block: true, reason, unreadable }.
function decide(text, env = process.env, cwd = process.cwd()) {
  let event;
  try {
    event = JSON.parse(text);
  } catch {
    return unreadable('the hook event is not valid JSON');
  }
  if (event === null || typeof event !== 'object' || Array.isArray(event)) {
    return unreadable('the hook event is not a JSON object');
  }
  const input = event.tool_input;
  const tool = event.tool_name;
  if (typeof tool !== 'string' || input === null || typeof input !== 'object') {
    return unreadable('the hook event has no tool_name or tool_input');
  }
  const base = typeof event.cwd === 'string' && event.cwd !== '' ? event.cwd : cwd;
  const rootDir = env.CLAUDE_PROJECT_DIR || base;
  const ctx = { root: absolute(rootDir, cwd), cwd: absolute(base, cwd) };
  try {
    if (tool === 'Edit' || tool === 'Write' || tool === 'NotebookEdit') {
      const path = input.file_path ?? input.notebook_path;
      if (typeof path !== 'string' || path.trim() === '') {
        return unreadable(`the ${tool} call names no file`);
      }
      checkWrite(path, ctx);
    } else if (tool === 'Bash' || tool === 'PowerShell') {
      if (typeof input.command !== 'string') {
        return unreadable(`the ${tool} call has no command`);
      }
      checkCommand(input.command, tool === 'PowerShell', ctx);
    }
    return { block: false };
  } catch (err) {
    if (err instanceof Blocked) {
      return { block: true, reason: err.message, unreadable: err.unreadable };
    }
    return unreadable(`the hook could not check the call (${err.message})`);
  }
}

function main() {
  let result;
  try {
    result = decide(readFileSync(0, 'utf8'));
  } catch (err) {
    result = unreadable(`could not read the event (${err.message})`);
  }
  if (!result.block) return 0;
  const advice = result.unreadable ? UNREADABLE : ADVICE;
  process.stderr.write(`Blocked by ${SELF}: ${result.reason}. ${advice}\n`);
  return 2;
}

process.exitCode = main();
