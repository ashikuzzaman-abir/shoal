// Pure rules for checkpoint 11's subagent checks: the file
// .claude/agents/shoal-reviewer.md, a Claude Code subagent definition
// (Markdown with YAML frontmatter). The rules cover only the keys and
// values the book uses, from the subagents and tools reference pages of
// the Claude Code documentation as checked on 2026-11-30; this is not a
// copy of any published schema. No I/O: check.mjs reads the file.
//
// checkAgentText   frontmatter parses; name, description, no unknown key
// checkReadOnly    tools listed explicitly, each a read or search tool; no
//                  permission mode, model or key that widens or pins it
// checkBrief       the body says what to review against, gives the
//                  finding format and tells the agent to change nothing
import { splitFrontmatter } from '../09/frontmatter.mjs';

export const AGENT_NAME = 'shoal-reviewer';
export const AGENT_FILE = `.claude/agents/${AGENT_NAME}.md`;

// The frontmatter keys Claude Code documents for subagents. It ignores any
// other key without a word, so a misspelt key (allowed-tools, permission_mode)
// is reported here instead.
export const AGENT_KEYS = [
  'name',
  'description',
  'tools',
  'disallowedTools',
  'model',
  'permissionMode',
  'maxTurns',
  'skills',
  'mcpServers',
  'hooks',
  'memory',
  'effort',
  'isolation',
  'background',
  'omitClaudeMd',
  'color',
  'initialPrompt',
  'autoCompactWindow',
  'experimental',
];

// Tools that read or search and never change a file or run a command.
export const READ_ONLY_TOOLS = ['Read', 'Grep', 'Glob', 'LSP'];

// Permission modes that do not widen what the tools may do. Any other
// documented mode (acceptEdits, auto, bypassPermissions) widens it.
export const SAFE_MODES = ['default', 'manual', 'plan', 'dontAsk'];
export const WIDENING_MODES = ['acceptEdits', 'auto', 'bypassPermissions'];

// Model aliases; a full model id is pinned to one release and goes stale.
export const MODEL_ALIASES = ['inherit', 'haiku', 'sonnet', 'opus', 'fable'];

// Keys that hand the agent more than its tool list: memory turns on Read,
// Write and Edit for its memory files; mcpServers adds a server's tools.
const WIDENING_KEYS = {
  memory: 'memory turns on Write and Edit for the memory files',
  mcpServers: "mcpServers adds each server's tools to the list",
};

// { ok, problems, data, body }.
export function checkAgentText(text) {
  const split = splitFrontmatter(text);
  if (!split.ok) return { ok: false, problems: [split.error], data: null, body: '' };
  const { data, body } = split;
  const problems = Object.keys(data)
    .filter((k) => !AGENT_KEYS.includes(k))
    .map((k) => `unknown frontmatter key "${k}" (Claude Code would ignore it)`);
  if (typeof data.name !== 'string' || data.name === '') {
    problems.push('name is missing');
  } else if (data.name !== AGENT_NAME) {
    problems.push(`name is "${data.name}", not "${AGENT_NAME}"`);
  }
  if (typeof data.description !== 'string' || data.description.trim() === '') {
    problems.push('description is missing or empty');
  }
  if (body.trim() === '') problems.push('the body (the system prompt) is empty');
  return { ok: problems.length === 0, problems, data, body };
}

// The tool names in a tools value: a comma-separated string or a YAML
// list. Returns null when the value is neither.
export function toolList(value) {
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (Array.isArray(value) && value.every((v) => typeof v === 'string')) {
    return value.map((s) => s.trim()).filter(Boolean);
  }
  return null;
}

// { ok, problems, tools }.
export function checkReadOnly(data) {
  const problems = [];
  let tools = [];
  if (data.tools === undefined || data.tools === null) {
    problems.push(
      'tools is not set, so the agent inherits every tool, Bash, Edit and Write ' +
        'among them',
    );
  } else {
    tools = toolList(data.tools) ?? [];
    if (toolList(data.tools) === null) {
      problems.push('tools is neither a comma-separated string nor a list of names');
    } else if (tools.length === 0) {
      problems.push('tools is empty');
    }
    const wide = tools.filter((t) => !READ_ONLY_TOOLS.includes(t));
    if (wide.length > 0) {
      problems.push(
        `tools holds ${wide.join(', ')}; only ${READ_ONLY_TOOLS.join(', ')} ` +
          'read or search without changing anything',
      );
    }
    if (tools.length > 0 && !tools.includes('Read')) {
      problems.push('tools has no Read, so the agent cannot read the code');
    }
  }
  const mode = data.permissionMode;
  if (mode !== undefined && !SAFE_MODES.includes(mode)) {
    problems.push(
      WIDENING_MODES.includes(mode)
        ? `permissionMode ${mode} widens what the agent may do; leave it out`
        : `permissionMode "${mode}" is not a documented mode`,
    );
  }
  const model = data.model;
  if (model !== undefined && !MODEL_ALIASES.includes(model)) {
    problems.push(
      typeof model === 'string' && /^claude-/i.test(model)
        ? `model is a full model id (${model}); use an alias such as sonnet, ` +
            'or leave it out'
        : `model "${model}" is not one of ${MODEL_ALIASES.join(', ')}`,
    );
  }
  for (const [key, why] of Object.entries(WIDENING_KEYS)) {
    if (data[key] !== undefined) problems.push(`${key} is set: ${why}`);
  }
  return { ok: problems.length === 0, problems, tools };
}

function prose(body) {
  return body.replace(/<!--[\s\S]*?(-->|$)/g, ' ');
}

// The sentence-sized pieces of the body, for the "change nothing" rule.
function sentences(text) {
  return text.split(/(?<=[.!?:])\s+|\r?\n\s*\r?\n|\r?\n\s*[-*]\s+/);
}

const NEVER = /\b(do not|don't|never|must not|mustn't)\b/i;
const CHANGE = /\b(edit|change|modify|write|fix|commit|delete)/i;

// { ok, problems, found }.
export function checkBrief(body) {
  const text = prose(body);
  const problems = [];
  const found = [];
  const spec = /docs\/specs\//.test(text);
  const claudeMd = /CLAUDE\.md/.test(text);
  if (spec && claudeMd) found.push('reviews against docs/specs/ and CLAUDE.md');
  else {
    const missing = [spec ? null : 'docs/specs/', claudeMd ? null : 'CLAUDE.md'];
    problems.push(
      `does not say to review against ${missing.filter(Boolean).join(' and ')}`,
    );
  }
  const parts = ['file', 'line', 'severity', 'evidence'];
  const absent = parts.filter((p) => !new RegExp(`\\b${p}\\b`, 'i').test(text));
  if (absent.length === 0) found.push('finding format');
  else {
    problems.push(
      `the finding format leaves out ${absent.join(', ')} ` +
        '(each finding needs file and line, severity and evidence)',
    );
  }
  if (sentences(text).some((s) => NEVER.test(s) && CHANGE.test(s))) {
    found.push('changes nothing');
  } else {
    problems.push(
      'never tells the agent not to change anything ' +
        '(for example "Do not edit, write or fix anything")',
    );
  }
  return { ok: problems.length === 0, problems, found };
}
