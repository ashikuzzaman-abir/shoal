// How a settings file wires hooks to events, read as data. The matcher
// rules follow the hooks reference (code.claude.com/docs/en/hooks): an
// empty, missing or "*" matcher matches everything; one made only of
// letters, digits, _, -, spaces, commas and | is an exact name or a list
// split on | or ,; anything else is an unanchored JavaScript regular
// expression. Events that take no matcher (Stop among them) ignore it.
// Used by checkpoint 10 and by Lab 2's runner (labs/lib/hook-audit.mjs).
// Tested on Windows 11 (Git Bash and PowerShell 5.1) with Node 22.18.

export const NO_MATCHER = new Set([
  'UserPromptSubmit',
  'PostToolBatch',
  'Stop',
  'TeammateIdle',
  'TaskCreated',
  'TaskCompleted',
  'WorktreeCreate',
  'WorktreeRemove',
  'MessageDisplay',
  'CwdChanged',
]);

// The three hooks docs/specs/hooks.md asks for, the event each one is
// wired to and the tool names its matcher must cover.
export const REQUIRED = [
  {
    script: 'protect-applied-migrations.mjs',
    event: 'PreToolUse',
    tools: ['Edit', 'Write', 'Bash'],
  },
  { script: 'format-after-edit.mjs', event: 'PostToolUse', tools: ['Edit', 'Write'] },
  { script: 'tests-on-stop.mjs', event: 'Stop', tools: [] },
];

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function matcherMatches(matcher, value) {
  if (matcher === undefined || matcher === null || matcher === '' || matcher === '*') {
    return true;
  }
  if (typeof matcher !== 'string') return false;
  if (/^[A-Za-z0-9_\-\s,|]+$/.test(matcher)) {
    return matcher
      .split(/[|,]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .includes(value);
  }
  try {
    return new RegExp(matcher).test(value);
  } catch {
    return false;
  }
}

// Every handler wired to `event` whose group matches `value` (a tool name;
// ignored for events without a matcher). Returns [{ handler, matcher }].
export function handlersFor(settings, event, value) {
  const groups = isObject(settings) && isObject(settings.hooks) ? settings.hooks[event] : null;
  if (!Array.isArray(groups)) return [];
  const out = [];
  for (const group of groups) {
    if (!isObject(group) || !Array.isArray(group.hooks)) continue;
    if (!NO_MATCHER.has(event) && !matcherMatches(group.matcher, value)) continue;
    for (const handler of group.hooks) out.push({ handler, matcher: group.matcher });
  }
  return out;
}

// The text of a handler that names files: command and args joined.
export function handlerText(handler) {
  if (!isObject(handler)) return '';
  const args = Array.isArray(handler.args) ? handler.args.join(' ') : '';
  return `${handler.command ?? ''} ${args}`.split('\\').join('/');
}

export function namesScript(handler, script) {
  return handlerText(handler).includes(`.claude/hooks/${script}`);
}

// Anchored on the project directory, so the hook still runs after the
// agent changes directory.
export function anchored(handler) {
  return /\$\{?CLAUDE_PROJECT_DIR\}?/.test(handlerText(handler));
}

// Returns { problems: [string], details: [string] } for the required hooks.
export function checkWiring(settings) {
  const problems = [];
  const details = [];
  for (const need of REQUIRED) {
    const wired = [];
    const groups = isObject(settings?.hooks) ? settings.hooks[need.event] : null;
    for (const group of Array.isArray(groups) ? groups : []) {
      for (const handler of Array.isArray(group?.hooks) ? group.hooks : []) {
        if (namesScript(handler, need.script)) wired.push({ group, handler });
      }
    }
    if (wired.length === 0) {
      problems.push(`${need.script} is not wired to ${need.event}`);
      continue;
    }
    const own = [];
    for (const { handler } of wired) {
      if (handler.type !== 'command') own.push('its handler type is not "command"');
      if (!anchored(handler)) own.push('its path does not start at ${CLAUDE_PROJECT_DIR}');
    }
    const missing = need.tools.filter(
      (tool) => !wired.some(({ group }) => matcherMatches(group.matcher, tool)),
    );
    if (missing.length > 0) own.push(`its matcher does not cover ${missing.join(', ')}`);
    if (own.length > 0) problems.push(`${need.script}: ${[...new Set(own)].join('; ')}`);
    else {
      const m = wired[0].group.matcher;
      details.push(
        NO_MATCHER.has(need.event) || m === undefined
          ? `${need.event}`
          : `${need.event} ${JSON.stringify(m)}`,
      );
    }
  }
  return { problems, details };
}
