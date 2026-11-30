# Spec: the shoal-toolkit plugin, and two decisions built

## What it is for

Chapters 9 to 12 gave Shoal two skills, a review subagent, three hooks and
an MCP server. They live in `.claude/` and `.mcp.json`, so they work in
this repository and nowhere else. A plugin is the unit Claude Code installs
in one step, with a name, a version and a marketplace to update from.

`.claude/` stays the one place you edit, so every later chapter keeps
working whether or not the plugin is installed. A build script generates
the plugin from it, and the generated folder is committed, so that a clone
can install it. The plugin is Shoal-specific: its hooks guard Shoal's
migrations and run Shoal's tests, and its MCP entry starts the server of
the project it is used in.

## Layout

| Path | What it holds |
|---|---|
| `scripts/build-plugin.mjs` | the build: `npm run plugin:build`, with `--check` |
| `plugins/shoal-toolkit/` | the generated plugin; never edit it by hand |
| `.claude-plugin/marketplace.json` | the marketplace that lists it, generated |

## What the build copies

```text
plugins/shoal-toolkit/
  .claude-plugin/plugin.json   the manifest
  README.md                    what it is, how to install it, how to rebuild
  skills/<name>/               every folder in .claude/skills/, byte for byte
  agents/<name>.md             every file in .claude/agents/, byte for byte
  scripts/<name>.mjs           every hook script .claude/settings.json runs
  hooks/hooks.json             the "hooks" block of .claude/settings.json
  .mcp.json                    the servers of .mcp.json
```

- Skills already reach their own files through `${CLAUDE_SKILL_DIR}`, and
  agents carry no paths, so both are copied unchanged.
- `hooks/hooks.json` is `{ "hooks": <the settings block> }`, with one
  change: every `${CLAUDE_PROJECT_DIR}/.claude/hooks/` becomes
  `${CLAUDE_PLUGIN_ROOT}/scripts/`. Matchers, timeouts and everything else
  stay as they are. Nothing in the plugin points into the project's
  `.claude/`: an installed plugin is not inside the project.
- `.mcp.json` has the same servers; an argument that names a file in the
  repository gets `${CLAUDE_PROJECT_DIR}/` in front of it.
- `plugin.json`: `name` `shoal-toolkit`, `version`, `author` (`{ "name" }`)
  and `license` from `package.json`, and a one-line `description`. No
  component paths: the folders above are the default layout.
- No `CLAUDE.md` in the plugin: Claude Code does not load one from there.
- The marketplace: `name` `shoal`, an `owner` with a name, a
  `description`, and one entry, `shoal-toolkit`, with `source`
  `./plugins/shoal-toolkit` and a `description`. No `version` in the entry;
  `plugin.json` has it.
- JSON is written with two-space indents and a final newline. The script
  uses Node's standard library only, so it runs in a clone before `npm ci`.

`npm run plugin:build` rewrites the folder (removing files no source
produces) and prints what it wrote. `npm run plugin:build -- --check`
writes nothing: it prints one `drift: <path>` line for each file that is
missing, different or left over, and exits 1, or prints `plugin: no drift`
and exits 0.

## Installed means copied, from a git marketplace

A plugin installed from a GitHub, git or URL marketplace is copied into
Claude Code's plugin cache, outside the project, and
`${CLAUDE_PLUGIN_ROOT}` points at the copy. A plugin in a marketplace
added from a local path, as in "Trying it" below, loads in place from its
source folder; so does one loaded with `--plugin-dir`. A hook that only
works because of what sits next to `.claude/` in this clone will not work
from the copy. The checkpoint runs the
Chapter 10 hook scenarios from the plugin's copies in a fresh clone that
has no `node_modules` of its own; the project they act on has run `npm ci`.
If a hook passes in `.claude/` and fails there, fix it in `.claude/`, keep
checkpoint 10 green, and rebuild.

## Trying it

In a scratch clone (the plugin works only in a copy of Shoal):

```bash
git clone . ../shoal-plugin-try
cd ../shoal-plugin-try
claude plugin marketplace add ./ --scope local
claude plugin install shoal-toolkit@shoal --scope local
```

The clone's own `.claude/` still loads there, so with the plugin enabled
each hook may be registered twice; step 7 of the exercise is where you
check. That is the price of a toolkit that is also
the project's own configuration.
`claude plugin validate --strict plugins/shoal-toolkit` and the same on `.`
check the plugin and the marketplace without a session or a model call.

## Two cards, built

`docs/scenarios/ch13-cards.md` has eight cards. Fill in
`worksheets/ch13-decisions.md` first, then build two cards whose answer is
one of these, new since `ch13-start`, and name the path after `Built:`:

- hook: a Node script in `.claude/hooks/` with a `Tested on` line in its
  header, wired in `.claude/settings.json` from `${CLAUDE_PROJECT_DIR}`;
- skill: a folder in `.claude/skills/` that passes the Chapter 9 rules;
- subagent: `.claude/agents/<name>.md` whose `name` is the file's name;
- cli: a Node script in `scripts/` that an npm script runs.

Then rebuild: the plugin carries every skill, agent and wired hook, yours
included.

## Done when

- `npm run plugin:build -- --check` prints `plugin: no drift`.
- The manifest has a kebab-case name that is not reserved, a version, a
  description, an author name and a licence; every component it names is
  a `./` path inside the plugin that exists.
- The skills and the reviewer pass the Chapter 9 and 11 rules from the
  plugin, and the three Chapter 10 hooks pass their scenarios from the
  plugin's copies in a fresh clone.
- `.claude-plugin/marketplace.json` lists the plugin with a source that
  exists.
- The worksheet has eight answers, at least six match the key, and two
  cards are built.
- One run is in your Leverage Log with the word `plugin` in the task.
- `npm run checkpoint 13` passes. With `-- --live` it also runs
  `claude plugin validate --strict` on the plugin and the marketplace
  (needs `claude` on your PATH; no API key and no model call).
