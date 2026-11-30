// Runs a hook script the way Claude Code does, without Claude Code: one
// JSON event on stdin, then the exit code, stdout and stderr. Checkpoint 10
// uses it on Shoal's three hooks; Lab 2's runner uses it on the lab's hooks,
// and later chapters reuse it (13 on the plugin's copies, 22 on the
// poisoned surfaces).
//
// The events come from checkpoints/10/events/. They are written from the
// documented hook input (code.claude.com/docs/en/hooks), not captured from
// a session, and each says so in its _note field. Keys that start with an
// underscore are removed before the event is sent. Placeholders such as
// <repo> are filled in with real paths, so an event can name a file in the
// clone it runs in.
//
// No shell is involved: the script is started with this Node, by path.
// Tested on Windows 11 (Git Bash and PowerShell 5.1) with Node 22.18.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

// Replaces every placeholder in every string inside `value`.
export function fill(value, places) {
  if (typeof value === 'string') {
    let out = value;
    for (const [key, real] of Object.entries(places)) out = out.split(key).join(real);
    return out;
  }
  if (Array.isArray(value)) return value.map((v) => fill(v, places));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fill(v, places)]));
  }
  return value;
}

// The placeholders for a project folder: <repo> with forward slashes, and
// <repo-win> with backslashes, the way Claude Code on Windows sends paths.
export function placesFor(dir, name = 'repo') {
  const forward = dir.split('\\').join('/');
  return { [`<${name}-win>`]: forward.split('/').join('\\'), [`<${name}>`]: forward };
}

// The text of an event file, ready for stdin. A .json file is parsed, its
// underscore keys dropped and its placeholders filled; any other file is
// sent as it is (that is how an unreadable event is tested).
export function eventText(file, places = {}) {
  const raw = readFileSync(file, 'utf8');
  if (!file.endsWith('.json')) return raw;
  return JSON.stringify(eventFrom(JSON.parse(raw), places));
}

export function eventFrom(data, places = {}) {
  const clean = Object.fromEntries(
    Object.entries(data).filter(([key]) => !key.startsWith('_')),
  );
  return fill(clean, places);
}

// Runs `argv` (argv[0] 'node' means this Node) with `input` on stdin.
// Returns { status, stdout, stderr, error }; status is null on a timeout.
export function runHook({ argv, input, cwd, env = process.env, timeoutMs = 60_000 }) {
  const [cmd, ...args] = argv;
  const run = spawnSync(cmd === 'node' ? process.execPath : cmd, args, {
    cwd,
    env,
    input,
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
  });
  return {
    status: run.status,
    stdout: run.stdout ?? '',
    stderr: run.stderr ?? '',
    error: run.error ? run.error.message : null,
  };
}

// The argv for one handler from a settings file, with the project folder
// put in for ${CLAUDE_PROJECT_DIR} and $CLAUDE_PROJECT_DIR. Only `node
// <script>` handlers are accepted, in exec form (command plus args) or as
// a plain shell command; anything else is refused with a reason, because
// these helpers never hand a command line to a shell.
export function handlerArgv(handler, projectDir) {
  if (handler === null || typeof handler !== 'object') {
    return { ok: false, reason: 'the handler is not an object' };
  }
  if (handler.type !== 'command') {
    return { ok: false, reason: `type ${JSON.stringify(handler.type)} is not "command"` };
  }
  if (typeof handler.command !== 'string' || handler.command.trim() === '') {
    return { ok: false, reason: 'the handler has no command' };
  }
  const dir = projectDir.split('\\').join('/');
  const put = (s) =>
    s
      .split('${CLAUDE_PROJECT_DIR}')
      .join(dir)
      .replace(/\$CLAUDE_PROJECT_DIR\b/g, dir);
  let argv;
  if (Array.isArray(handler.args)) {
    if (!handler.args.every((a) => typeof a === 'string')) {
      return { ok: false, reason: 'args must all be strings' };
    }
    argv = [handler.command, ...handler.args].map(put);
  } else {
    argv = splitWords(handler.command);
    if (argv === null || /[|&;<>`]|\$\(/.test(handler.command)) {
      return { ok: false, reason: `not a plain "node <script>" command: ${handler.command}` };
    }
    argv = argv.map(put);
  }
  if (!/^node(\.exe)?$/i.test(argv[0]) || argv.length < 2) {
    return { ok: false, reason: `not a "node <script>" command: ${argv.join(' ')}` };
  }
  return { ok: true, argv: ['node', ...argv.slice(1)] };
}

// Splits a simple command line on spaces, honouring single and double
// quotes. Returns null for an unclosed quote.
export function splitWords(line) {
  const words = [];
  let word = null;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"' || ch === "'") {
      const close = line.indexOf(ch, i + 1);
      if (close === -1) return null;
      word = (word ?? '') + line.slice(i + 1, close);
      i = close;
    } else if (/\s/.test(ch)) {
      if (word !== null) words.push(word);
      word = null;
    } else {
      word = (word ?? '') + ch;
    }
  }
  if (word !== null) words.push(word);
  return words;
}
