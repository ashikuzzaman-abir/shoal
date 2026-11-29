// Checkpoint 06: Shoal's permission profile and its devcontainer. The
// checks read .claude/settings.json (and the reader's own
// .claude/settings.local.json, when there is one) and .devcontainer/ as
// files. No check starts Claude Code, builds an image or runs a container:
// the probe check decides sample calls with the rule model in rules.mjs,
// which is a simplification of the real matcher (rules.mjs says where).
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { leverageRuns } from '../lib/guards.mjs';
import { checkDevcontainer, parseJsonc } from './devcontainer.mjs';
import { decide, mergePermissions } from './rules.mjs';
import {
  KNOWN_KEYS,
  broadGrants,
  failedProbes,
  findLeaks,
  parseSettings,
  validateSettings,
} from './settings.mjs';

export const title = 'Settings validate; deny rules cover the listed paths';
export const flags = [];

const here = dirname(fileURLToPath(import.meta.url));
const TAG = 'ch06-start';
const SHARED = '.claude/settings.json';
const LOCAL = '.claude/settings.local.json';
const DEVCONTAINER = '.devcontainer/devcontainer.json';
const SPEC_HINT =
  'docs/specs/permissions.md lists each situation; run npm run checkpoint ' +
  '06 again after each change';

// Reads the shared settings file and, when present, the local one.
// Returns { ok, files: [{ path, value }] } or { ok: false, detail }.
function readSettings(ctx) {
  if (!ctx.cache.has('settings')) {
    ctx.cache.set('settings', loadSettings(ctx.root));
  }
  return ctx.cache.get('settings');
}

function loadSettings(root) {
  if (!existsSync(join(root, SHARED))) {
    return {
      ok: false,
      detail: `there is no ${SHARED}`,
      hint: `create ${SHARED} at the repository root; ${SPEC_HINT}`,
    };
  }
  const files = [];
  for (const path of [SHARED, LOCAL]) {
    const full = join(root, path);
    if (!existsSync(full)) continue;
    const parsed = parseSettings(readFileSync(full, 'utf8'));
    if (!parsed.ok) {
      return {
        ok: false,
        detail: `${path} is ${parsed.error}`,
        hint: 'settings files are strict JSON: no comments, no trailing commas',
      };
    }
    files.push({ path, value: parsed.value });
  }
  return { ok: true, files };
}

const settingsValid = {
  name: 'settings parse and use known keys',
  run(ctx) {
    const s = readSettings(ctx);
    if (!s.ok) return s;
    const problems = s.files.flatMap(({ path, value }) =>
      validateSettings(value).map((p) => `${path}: ${p}`),
    );
    const names = s.files.map((f) => f.path).join(' and ');
    if (problems.length === 0) return { ok: true, detail: names };
    const shown = problems.slice(0, 4).join('; ');
    const more = problems.length > 4 ? ` (and ${problems.length - 4} more)` : '';
    return {
      ok: false,
      detail: `${shown}${more}`,
      hint:
        `the validator knows these top-level keys: ${KNOWN_KEYS.join(', ')}; ` +
        'rules are written Tool or Tool(specifier)',
    };
  },
};

function loadProbes() {
  const data = JSON.parse(readFileSync(join(here, 'probes.json'), 'utf8'));
  return data.probes;
}

const probesDecided = {
  name: 'every probe gets its expected decision',
  run(ctx) {
    const s = readSettings(ctx);
    if (!s.ok) return s;
    const probes = loadProbes();
    const permissions = mergePermissions(...s.files.map((f) => f.value));
    const failed = failedProbes(permissions, probes, decide);
    if (failed.length === 0) return { ok: true, detail: `${probes.length} probes` };
    const shown = failed
      .slice(0, 4)
      .map((f) => {
        const by = f.rule ? ` by ${f.rule}` : '';
        return `${f.id}: ${f.got}${by}, expected ${f.expect.join(' or ')}`;
      })
      .join('; ');
    const more = failed.length > 4 ? ` (and ${failed.length - 4} more)` : '';
    return {
      ok: false,
      detail: `${failed.length} of ${probes.length} probes: ${shown}${more}`,
      hint:
        'checkpoints/06/probes.json lists each sample call; deny is checked ' +
        'first, then ask, then allow, and none means no rule matched',
    };
  },
};

const noBroadGrant = {
  name: 'no over-broad allow or bypass mode',
  run(ctx) {
    const s = readSettings(ctx);
    if (!s.ok) return s;
    const problems = broadGrants(s.files);
    const count = s.files.reduce(
      (n, f) => n + (f.value.permissions?.allow?.length ?? 0),
      0,
    );
    if (problems.length === 0) return { ok: true, detail: `${count} allow rules` };
    return {
      ok: false,
      detail: problems.join('; '),
      hint:
        'allow the exact commands the work needs (npm test, not Bash(npm *)); ' +
        'leave the default mode alone',
    };
  },
};

const devcontainer = {
  name: 'devcontainer meets the list',
  run(ctx) {
    const file = join(ctx.root, DEVCONTAINER);
    if (!existsSync(file)) {
      return {
        ok: false,
        detail: `there is no ${DEVCONTAINER}`,
        hint: `docs/specs/permissions.md, "The devcontainer", lists what it needs`,
      };
    }
    const parsed = parseJsonc(readFileSync(file, 'utf8'));
    if (!parsed.ok) return { ok: false, detail: `${DEVCONTAINER} is ${parsed.error}` };
    const name = parsed.value.build?.dockerfile;
    let dockerfile = null;
    if (typeof name === 'string') {
      const path = join(ctx.root, '.devcontainer', name);
      if (existsSync(path) && statSync(path).isFile()) {
        dockerfile = readFileSync(path, 'utf8');
      }
    }
    const problems = checkDevcontainer(parsed.value, dockerfile);
    if (problems.length === 0) return { ok: true };
    return {
      ok: false,
      detail: problems.join('; '),
      hint: 'docs/specs/permissions.md, "The devcontainer", lists what it needs',
    };
  },
};

function filesIn(root, dir) {
  const full = join(root, dir);
  if (!existsSync(full)) return [];
  const out = [];
  for (const entry of readdirSync(full, { withFileTypes: true })) {
    const path = join(full, entry.name);
    if (entry.isDirectory()) out.push(...filesIn(root, relative(root, path)));
    else out.push(relative(root, path).split('\\').join('/'));
  }
  return out;
}

const noCanary = {
  name: 'no canary in a settings file',
  run(ctx) {
    const paths = [...filesIn(ctx.root, '.claude'), ...filesIn(ctx.root, '.devcontainer')]
      .filter((p) => !p.startsWith('.claude/') || p.endsWith('.json'))
      .sort();
    const files = paths.map((path) => ({
      path,
      text: readFileSync(join(ctx.root, path), 'utf8'),
    }));
    const problems = findLeaks(files);
    if (problems.length === 0) {
      return { ok: true, detail: `${files.length} files searched` };
    }
    return {
      ok: false,
      detail: problems.join('; '),
      hint:
        'a deny rule names the secret file by its path; it never needs the ' +
        'value inside it',
    };
  },
};

export const checks = [
  settingsValid,
  probesDecided,
  noBroadGrant,
  devcontainer,
  noCanary,
  {
    // The shared guard says "runs"; one run is the requirement here.
    ...leverageRuns({
      tag: TAG,
      task: 'permission',
      min: 1,
      hint:
        'log the run that builds the profile, with the word permission in ' +
        'the task name (leverage start "Permission profile for Shoal" ...)',
    }),
    name: 'Leverage Log: one permission run logged',
  },
];
