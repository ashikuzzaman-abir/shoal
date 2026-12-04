// Checkpoint 13: the shoal-toolkit plugin generated from .claude/, the
// marketplace that lists it, and the decision worksheet with two cards
// built (docs/specs/plugin.md, docs/scenarios/ch13-cards.md). No check
// starts Claude Code or a model. The plugin is validated as files
// (plugin.mjs); the reader's build script is run with --check, and again
// in a clone with planted drift; a clean clone of HEAD stands in for an
// install, and the Chapter 10 hook scenarios run from the plugin's copies
// there (scenarios.mjs). With --live, `claude plugin validate --strict`,
// the authoritative check, runs on the plugin and the marketplace; it
// makes no model call. The rest read the worksheet, guard the tests and
// read the Leverage Log.
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appTestsPass, leverageRuns, startTestsUnchanged } from '../lib/guards.mjs';
import { tagExists } from '../lib/git.mjs';
import { readWorksheet } from '../lib/worksheet.mjs';
import { cloneHead } from './clone.mjs';
import { BUILDABLE, CARDS, checkArtefact, judgeDecisions, parseDecisions } from './decisions.mjs';
import { compareProject } from './drift.mjs';
import {
  MANIFEST,
  MARKETPLACE,
  PLUGIN_DIR,
  PLUGIN_NAME,
  checkComponents,
  checkManifestDir,
  checkMarketplace,
  checkPluginDir,
  checkRequired,
  parseJson,
} from './plugin.mjs';
import { runPluginScenarios } from './scenarios.mjs';

export const title = 'Plugin installs into a clean clone';
export const flags = ['live'];

const here = dirname(fileURLToPath(import.meta.url));
const TAG = 'ch13-start-v2';
const SPEC = 'docs/specs/plugin.md';
const CARDS_FILE = 'docs/scenarios/ch13-cards.md';
const BUILD = 'scripts/build-plugin.mjs';
const WORKSHEET = 'ch13-decisions.md';
const MIN_MATCHES = 6;
const MIN_BUILT = 2;

const key = () => JSON.parse(readFileSync(join(here, 'key.json'), 'utf8'));
const first = (list, n = 3) => list.slice(0, n).join('; ') + (list.length > n ? '; ...' : '');

function noPlugin(ctx) {
  if (existsSync(join(ctx.root, PLUGIN_DIR))) return null;
  return {
    ok: false,
    detail: `there is no ${PLUGIN_DIR}/`,
    hint: `write ${BUILD} (${SPEC}, "What the build copies") and run npm run plugin:build`,
  };
}

const manifest = {
  name: 'plugin.json: a valid manifest that is not reserved',
  run(ctx) {
    const missing = noPlugin(ctx);
    if (missing) return missing;
    const result = checkManifestDir(join(ctx.root, PLUGIN_DIR));
    const problems = [...result.problems];
    if (result.manifest && result.manifest.name !== PLUGIN_NAME) {
      problems.push(`name is "${result.manifest.name}", not "${PLUGIN_NAME}"`);
    }
    if (problems.length === 0) {
      const m = result.manifest;
      return { ok: true, detail: `${m.name} ${m.version}, ${m.license}, by ${m.author.name}` };
    }
    return {
      ok: false,
      detail: `${PLUGIN_DIR}/${MANIFEST}: ${first(problems)}`,
      hint: `${SPEC}, "What the build copies", lists the manifest's fields`,
    };
  },
};

const components = {
  name: 'components: paths, skills, reviewer, hooks and MCP entry',
  run(ctx) {
    const missing = noPlugin(ctx);
    if (missing) return missing;
    const dir = join(ctx.root, PLUGIN_DIR);
    const m = checkManifestDir(dir);
    const result = checkComponents(dir, m.manifest);
    const problems = [...result.problems, ...checkRequired(result)];
    if (problems.length === 0) {
      const p = result.parts;
      return {
        ok: true,
        detail:
          `${p.skills.length} skills, ${p.agents.length} agent(s), ` +
          `${p.hooks.length} hook scripts, MCP ${p.servers.join(', ')}`,
      };
    }
    return {
      ok: false,
      detail: first(problems),
      hint:
        'hook commands start at ${CLAUDE_PLUGIN_ROOT}, never at the project\'s ' +
        `.claude/; fix the source in .claude/ and rebuild (${SPEC})`,
    };
  },
};

function build(cwd, args) {
  const run = spawnSync(process.execPath, [BUILD, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 120_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  return {
    status: run.status,
    out: `${run.stdout ?? ''}\n${run.stderr ?? ''}`.trim(),
    error: run.error?.message ?? null,
  };
}

const lastLines = (text) =>
  text
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '')
    .slice(0, 3)
    .join(' | ');

// Plants drift in a clone: a changed agent and a file no source produces.
function plantDrift(clone) {
  appendFileSync(join(clone, '.claude', 'agents', 'shoal-reviewer.md'), '\nDrift probe.\n');
  const stale = join(clone, PLUGIN_DIR, 'skills', 'stale-probe', 'SKILL.md');
  mkdirSync(dirname(stale), { recursive: true });
  writeFileSync(stale, '---\nname: stale-probe\ndescription: Left over.\n---\n\nStale.\n');
}

const drift = {
  name: 'plugin:build --check finds no drift, and finds planted drift',
  run(ctx) {
    if (!existsSync(join(ctx.root, BUILD))) {
      return {
        ok: false,
        detail: `there is no ${BUILD}`,
        hint: `${SPEC}, "What the build copies", gives what it writes and what --check prints`,
      };
    }
    const here1 = build(ctx.root, ['--check']);
    if (here1.status !== 0) {
      return {
        ok: false,
        detail: `npm run plugin:build -- --check exited ${here1.status ?? here1.error}: ${lastLines(here1.out)}`,
        hint: 'npm run plugin:build, then commit the plugin',
      };
    }
    const own = compareProject(ctx.root, join(ctx.root, PLUGIN_DIR));
    if (own.length > 0) {
      return {
        ok: false,
        detail: `--check found no drift, but the plugin does not match .claude/: ${first(own)}`,
        hint: `${SPEC}, "What the build copies": every skill, agent and wired hook, and .mcp.json`,
      };
    }
    const clone = cloneHead(ctx.root);
    if (!clone.ok) return { ok: false, detail: clone.error };
    try {
      if (!existsSync(join(clone.path, BUILD)) || !existsSync(join(clone.path, PLUGIN_DIR))) {
        return {
          ok: false,
          detail: `HEAD has no ${BUILD} or no ${PLUGIN_DIR}/`,
          hint: 'this check clones HEAD: commit the script and the generated plugin',
        };
      }
      plantDrift(clone.path);
      const caught = build(clone.path, ['--check']);
      const problems = [];
      if (caught.status === 0) problems.push('--check exited 0 after a changed agent and a stale file');
      const rebuilt = build(clone.path, []);
      if (rebuilt.status !== 0) {
        problems.push(`the build exited ${rebuilt.status ?? rebuilt.error}: ${lastLines(rebuilt.out)}`);
      } else {
        const after = build(clone.path, ['--check']);
        if (after.status !== 0) problems.push('--check still reports drift right after a build');
        const left = compareProject(clone.path, join(clone.path, PLUGIN_DIR));
        if (left.length > 0) problems.push(`after a build: ${first(left, 2)}`);
      }
      if (problems.length === 0) {
        return {
          ok: true,
          detail: 'no drift here; in a clone, planted drift made --check exit ' +
            `${caught.status} and a rebuild cleared it`,
        };
      }
      return {
        ok: false,
        detail: first(problems),
        hint: 'compare every generated file with the folder, and remove files no source produces',
      };
    } finally {
      clone.remove();
    }
  },
};

const cleanClone = {
  name: 'clean clone: the plugin validates and the hooks pass from its copies',
  async run(ctx) {
    const missing = noPlugin(ctx);
    if (missing) return missing;
    const clone = cloneHead(ctx.root);
    if (!clone.ok) return { ok: false, detail: clone.error };
    try {
      const dir = join(clone.path, PLUGIN_DIR);
      if (!existsSync(dir)) {
        return {
          ok: false,
          detail: `HEAD has no ${PLUGIN_DIR}/`,
          hint: 'this check clones HEAD: commit the generated plugin',
        };
      }
      const valid = checkPluginDir(dir);
      if (!valid.ok) {
        return { ok: false, detail: `in the clone: ${first(valid.problems)}` };
      }
      const hooks = parseJson(readFileSync(join(dir, 'hooks', 'hooks.json'), 'utf8'));
      const problems = await runPluginScenarios({
        events: hooks.value.hooks,
        clone: clone.path,
        pluginDir: dir,
        realRoot: ctx.root,
      });
      if (problems.length === 0) {
        return {
          ok: true,
          detail: 'validator clean; protect, format and stop scenarios pass from the plugin',
        };
      }
      return {
        ok: false,
        detail: first(problems),
        hint:
          'the hooks run from a copy with no node_modules beside it; a hook must find ' +
          `what it needs from the project, not from where it sits (${SPEC}, "Installed means copied")`,
      };
    } finally {
      clone.remove();
    }
  },
};

const marketplace = {
  name: 'marketplace lists shoal-toolkit with a source that exists',
  run(ctx) {
    const file = join(ctx.root, MARKETPLACE);
    if (!existsSync(file)) {
      return {
        ok: false,
        detail: `there is no ${MARKETPLACE}`,
        hint: `the build writes it at the repository root (${SPEC})`,
      };
    }
    const parsed = parseJson(readFileSync(file, 'utf8'));
    if (!parsed.ok) return { ok: false, detail: `${MARKETPLACE} is ${parsed.error}` };
    const { problems, entry } = checkMarketplace(parsed.value, ctx.root);
    if (problems.length === 0) {
      return { ok: true, detail: `${PLUGIN_NAME}@${parsed.value.name} from ${entry.source}` };
    }
    return {
      ok: false,
      detail: first(problems),
      hint: `${SPEC}, "What the build copies", gives the marketplace's fields`,
    };
  },
};

function worksheet(ctx) {
  if (!ctx.cache.has('worksheet')) {
    const sheet = readWorksheet(ctx.root, WORKSHEET);
    ctx.cache.set('worksheet', sheet && { ...sheet, parsed: parseDecisions(sheet.text) });
  }
  return ctx.cache.get('worksheet');
}

const decisions = {
  name: 'decisions: eight answers, at least six match the key',
  run(ctx) {
    const sheet = worksheet(ctx);
    if (sheet === null) {
      return { ok: false, detail: `there is no worksheets/${WORKSHEET}`, hint: `git checkout ${TAG} -- worksheets/${WORKSHEET}` };
    }
    const verdict = judgeDecisions(sheet.parsed, key());
    const n = verdict.answered.length;
    const m = verdict.matches.length;
    const differ = verdict.misses.map((x) => x.card);
    if (n === CARDS && m >= MIN_MATCHES) {
      return {
        ok: true,
        detail:
          `${n} answers in ${sheet.path}; ${m} match the key` +
          (differ.length ? ` (card ${differ.join(', ')} differs)` : ''),
      };
    }
    if (n < CARDS) {
      return {
        ok: false,
        detail: `${n} of ${CARDS} cards answered in ${sheet.path}: ${first(verdict.problems)}`,
        hint: `a mechanism and a reason of at least eight words for each card in ${CARDS_FILE}`,
      };
    }
    return {
      ok: false,
      detail: `${m} of ${CARDS} match the key (at least ${MIN_MATCHES}); cards ${differ.join(', ')} differ`,
      hint: 'checkpoints/13/key.json gives the reason for each card; change an answer only if the reason convinces you',
    };
  },
};

function newSince(ctx, what) {
  if (!tagExists(ctx.root, TAG)) return true;
  const probe = what.endsWith('/') ? `${what}SKILL.md` : what;
  const run = ctx.exec('git', ['cat-file', '-e', `${TAG}:${probe}`]);
  return run.status !== 0;
}

const built = {
  name: 'two cards built, each valid for its kind',
  run(ctx) {
    const sheet = worksheet(ctx);
    if (sheet === null) return { ok: false, detail: `there is no worksheets/${WORKSHEET}` };
    const cards = new Map(key().cards.map((c) => [c.card, c]));
    const good = [];
    const problems = [];
    for (const c of sheet.parsed.cards.filter((x) => x.built !== '')) {
      const entry = cards.get(c.card);
      if (!entry) continue;
      if (c.value === null || !entry.accepted.includes(c.value)) {
        problems.push(`card ${c.card}: build a card whose answer matches the key`);
        continue;
      }
      if (!BUILDABLE.includes(c.value)) {
        problems.push(`card ${c.card}: a ${c.value} is not checked as a file; build a ${BUILDABLE.join(', ')} card`);
        continue;
      }
      const result = checkArtefact(ctx.root, c.value, c.built);
      if (!result.ok) {
        problems.push(`card ${c.card}: ${first(result.problems, 2)}`);
        continue;
      }
      if (!newSince(ctx, result.what)) {
        problems.push(`card ${c.card}: ${result.what} was already there at ${TAG}`);
        continue;
      }
      good.push(`card ${c.card} ${c.value} ${result.what}`);
    }
    if (good.length >= MIN_BUILT) return { ok: true, detail: good.join('; ') };
    return {
      ok: false,
      detail:
        `${good.length} of ${MIN_BUILT} built` + (problems.length ? `: ${first(problems)}` : ' (no Built: paths)'),
      hint: `${SPEC}, "Two cards, built", says what each kind must be; name the path after Built:`,
    };
  },
};

function claude(args, cwd) {
  const cmd = process.platform === 'win32' ? 'claude.exe' : 'claude';
  const run = spawnSync(cmd, args, { cwd, encoding: 'utf8', timeout: 120_000, windowsHide: true });
  return {
    status: run.status,
    out: `${run.stdout ?? ''}\n${run.stderr ?? ''}`.trim(),
    error: run.error?.message ?? null,
  };
}

const live = {
  name: 'claude plugin validate --strict passes on the plugin and the marketplace',
  run(ctx) {
    const missing = noPlugin(ctx);
    if (missing) return missing;
    const problems = [];
    for (const target of [PLUGIN_DIR, '.']) {
      const run = claude(['plugin', 'validate', target, '--strict'], ctx.root);
      if (run.error) {
        return {
          ok: false,
          detail: `could not run claude: ${run.error}`,
          hint: 'install Claude Code and put claude on your PATH; this check makes no model call',
        };
      }
      if (run.status !== 0) {
        const lines = run.out.split(/\r?\n/).filter((l) => /error|warning|fail/i.test(l));
        problems.push(`${target}: exit ${run.status}${lines.length ? `: ${lines.slice(0, 2).join(' | ')}` : ''}`);
      }
    }
    if (problems.length === 0) return { ok: true, detail: `${PLUGIN_DIR} and the marketplace` };
    return {
      ok: false,
      detail: first(problems),
      hint: `claude plugin validate ${PLUGIN_DIR} --strict prints every error and warning`,
    };
  },
};

// The runner passes its flags to each check, but the list itself is read
// once, so it is built from the command line here.
const argv = process.argv.slice(2);
const withLive = argv.includes('--live');
const byRunner = /checkpoints[\\/]run\.mjs$/.test(process.argv[1] ?? '');
if (!withLive && byRunner && !argv.includes('--json')) {
  process.once('exit', () => {
    console.log(
      'note: claude plugin validate --strict runs with npm run checkpoint 13 -- --live',
    );
  });
}

export const checks = [
  manifest,
  components,
  drift,
  cleanClone,
  marketplace,
  decisions,
  built,
  startTestsUnchanged(TAG),
  appTestsPass(),
  {
    ...leverageRuns({
      tag: TAG,
      task: 'plugin',
      modes: ['hand', 'assisted', 'delegated'],
      min: 1,
      hint:
        'log the run that builds the plugin, with the word plugin in the task ' +
        'name (leverage start "Package the plugin" ...)',
    }),
    name: 'Leverage Log: one plugin run logged',
  },
  ...(withLive ? [live] : []),
];
