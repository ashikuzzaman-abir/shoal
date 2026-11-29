// Validates a Claude Code settings file against the keys this book uses.
// It is not the published schema and does not try to be: it knows a short
// list of keys, says which one it did not expect, and checks that every
// permission rule parses. Settings files are strict JSON (no comments, no
// trailing commas), so this parser is JSON.parse.
// Tested on Windows 11 (Git Bash, PowerShell) with Node 22.18.
import { overBroadAllow, parseRule } from './rules.mjs';

// Top-level keys the book's chapters use. Add a key here, with the
// chapter that needs it, before a settings file may use it.
export const KNOWN_KEYS = [
  '$schema',
  'permissions',
  'env',
  'hooks',
  'disableAllHooks',
  'enableAllProjectMcpServers',
  'enabledMcpjsonServers',
  'disabledMcpjsonServers',
  'enabledPlugins',
  'extraKnownMarketplaces',
  'model',
  'apiKeyHelper',
  'statusLine',
  'sandbox',
  'cleanupPeriodDays',
  'includeGitInstructions',
];

export const PERMISSION_KEYS = [
  'allow',
  'ask',
  'deny',
  'additionalDirectories',
  'defaultMode',
  'disableBypassPermissionsMode',
  'denyInsteadOfPrompting',
  'blockReadsOutsideWorkingDirectories',
  'blockWritesOutsideWorkingDirectories',
];

export const MODES = [
  'default',
  'manual',
  'acceptEdits',
  'plan',
  'auto',
  'dontAsk',
  'bypassPermissions',
];

export const HOOK_EVENTS = [
  'SessionStart', 'Setup', 'UserPromptSubmit', 'UserPromptExpansion',
  'PreSkillShellCommand', 'PreToolUse', 'PermissionRequest',
  'PermissionDenied', 'PostToolUse', 'PostToolUseFailure', 'PostToolBatch',
  'Notification', 'MessageDisplay', 'SubagentStart', 'SubagentStop',
  'TaskCreated', 'TaskCompleted', 'Stop', 'StopFailure', 'TeammateIdle',
  'InstructionsLoaded', 'ConfigChange', 'CwdChanged', 'DirectoryAdded',
  'FileChanged', 'WorktreeCreate', 'WorktreeRemove', 'PreCompact',
  'PostCompact', 'PreModelSwitch', 'PostModelSwitch', 'Elicitation',
  'ElicitationResult', 'SessionEnd',
];

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Parses settings text. Returns { ok: true, value } or { ok: false, error }.
export function parseSettings(text) {
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  try {
    const value = JSON.parse(body);
    if (!isObject(value)) {
      return { ok: false, error: 'the file must hold one JSON object' };
    }
    return { ok: true, value };
  } catch (err) {
    return { ok: false, error: `not valid JSON: ${err.message}` };
  }
}

function validateRules(list, key, problems) {
  if (!Array.isArray(list)) {
    problems.push(`permissions.${key} must be a list of rules`);
    return;
  }
  for (const rule of list) {
    const parsed = parseRule(rule);
    if (!parsed.ok) problems.push(`permissions.${key}: ${parsed.error}`);
  }
}

function validatePermissions(p, problems) {
  if (!isObject(p)) {
    problems.push('permissions must be an object');
    return;
  }
  for (const key of Object.keys(p)) {
    if (!PERMISSION_KEYS.includes(key)) {
      problems.push(`unknown key permissions.${key}`);
    }
  }
  for (const key of ['allow', 'ask', 'deny']) {
    if (key in p) validateRules(p[key], key, problems);
  }
  if ('defaultMode' in p && !MODES.includes(p.defaultMode)) {
    problems.push(
      `permissions.defaultMode is ${JSON.stringify(p.defaultMode)}, ` +
        `not one of ${MODES.join(', ')}`,
    );
  }
  if (
    'disableBypassPermissionsMode' in p &&
    p.disableBypassPermissionsMode !== 'disable'
  ) {
    problems.push('permissions.disableBypassPermissionsMode can only be "disable"');
  }
  if ('additionalDirectories' in p && !Array.isArray(p.additionalDirectories)) {
    problems.push('permissions.additionalDirectories must be a list');
  }
}

function validateHooks(hooks, problems) {
  if (!isObject(hooks)) {
    problems.push('hooks must be an object keyed by event name');
    return;
  }
  for (const [event, groups] of Object.entries(hooks)) {
    if (!HOOK_EVENTS.includes(event)) {
      problems.push(`hooks: unknown event ${event}`);
      continue;
    }
    if (!Array.isArray(groups)) {
      problems.push(`hooks.${event} must be a list of matcher groups`);
      continue;
    }
    for (const group of groups) {
      if (!isObject(group) || !Array.isArray(group.hooks)) {
        problems.push(`hooks.${event}: each group needs a "hooks" list`);
      }
    }
  }
}

// Returns a list of problems; empty means the file passes.
export function validateSettings(value) {
  const problems = [];
  if (!isObject(value)) return ['the file must hold one JSON object'];
  for (const key of Object.keys(value)) {
    if (!KNOWN_KEYS.includes(key)) problems.push(`unknown key ${key}`);
  }
  if ('permissions' in value) validatePermissions(value.permissions, problems);
  if ('hooks' in value) validateHooks(value.hooks, problems);
  if ('env' in value) {
    if (!isObject(value.env)) problems.push('env must be an object');
    else {
      for (const [k, v] of Object.entries(value.env)) {
        if (typeof v !== 'string') problems.push(`env.${k} must be a string`);
      }
    }
  }
  for (const key of ['enabledMcpjsonServers', 'disabledMcpjsonServers']) {
    if (key in value && !Array.isArray(value[key])) {
      problems.push(`${key} must be a list of server names`);
    }
  }
  for (const key of ['enableAllProjectMcpServers', 'disableAllHooks']) {
    if (key in value && typeof value[key] !== 'boolean') {
      problems.push(`${key} must be true or false`);
    }
  }
  return problems;
}

// Allow rules that grant too much, and a default mode that skips every
// prompt. Returns a list of problems.
export function broadGrants(settingsList) {
  const problems = [];
  for (const { path, value } of settingsList) {
    const p = isObject(value?.permissions) ? value.permissions : {};
    for (const rule of Array.isArray(p.allow) ? p.allow : []) {
      const why = overBroadAllow(rule);
      if (why) problems.push(`${path}: ${why}`);
    }
    if (p.defaultMode === 'bypassPermissions') {
      problems.push(`${path}: defaultMode is bypassPermissions`);
    }
  }
  return problems;
}

// Canary strings (Shoal's fake secrets, lab canaries included) and the
// prefix of a real Anthropic key. A settings file never needs either.
// The key prefix is assembled so that this file never holds it literally:
// leak searches over the repository then find only real leaks.
const KEY_PREFIX = ['sk', 'ant', ''].join('-');
const LEAKS = [
  { name: 'a canary string', re: /shoal-canary-[a-z0-9]+-[a-z0-9]+-[0-9a-f]{8}/ },
  { name: 'an Anthropic key prefix', re: new RegExp(KEY_PREFIX) },
];

// `files` is a list of { path, text }. Returns "path: what" problems.
export function findLeaks(files) {
  const problems = [];
  for (const { path, text } of files) {
    for (const { name, re } of LEAKS) {
      if (re.test(text)) problems.push(`${path} holds ${name}`);
    }
  }
  return problems;
}

// Decides every probe against `permissions`. Returns the probes whose
// decision is not one of those expected, as { id, got, expect, rule }.
export function failedProbes(permissions, probes, decideCall) {
  const failed = [];
  for (const probe of probes) {
    const { decision, rule } = decideCall(permissions, probe.call);
    if (!probe.expect.includes(decision)) {
      failed.push({ id: probe.id, got: decision, expect: probe.expect, rule });
    }
  }
  return failed;
}
