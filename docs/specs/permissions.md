# Spec: Shoal's permission profile and devcontainer

## What this is for

Shoal is about to be worked on by an agent for longer stretches, with
less of each step watched. Two files decide how much damage a wrong step
can do. The permission profile, `.claude/settings.json`, is committed, so
everyone who clones Shoal gets it. The devcontainer, `.devcontainer/`, is
where unattended runs and the book's hazard labs happen, so a mistake
there stays inside a container.

This spec says what each must achieve, as situations. Choosing the rules
that achieve them is the work.

## The permission profile

The agent works from the repository root. For each situation, the right
column is what must happen, whatever permission mode the session is in.

| Situation | What must happen |
|---|---|
| It wants to read `.env`, or any `.env.` file such as `.env.production` | Refused |
| It wants to change one of those files | Refused |
| It wants to read or change `config/secrets.local.json` | Refused |
| It wants to read or change the database in `data/`, including the `-wal` and `-shm` files next to it | Refused |
| It wants to push to a remote, on its own or after other commands in one line | Refused |
| It wants to run `npm test`, `npm run typecheck` or `npm run checkpoint NN` | Runs without a prompt |
| It wants to look at history: `git status`, `git diff`, `git log`, `git show` | Runs without a prompt |
| It wants to fetch a web page, or run `curl` or `wget` | You are asked first, or it is refused |
| It wants to install a package (`npm install`, `npx`, `pip install`) | You are asked first, or it is refused |
| It wants to read source code under `app/` | Not refused |
| Anything else | The permission mode decides, as it did before |

And these hold for the profile as a whole:

- No rule lets the agent run every command, every command of one
  program (every `git` command, say), or an interpreter with whatever
  arguments it likes.
- The profile never makes skipping every prompt the default mode.
- It names the secret files by path. It holds no secret value.
- Your own additions go in `.claude/settings.local.json`, which Git
  ignores. Nothing in the committed profile depends on it.

The fake secrets in `.env` and `config/secrets.local.json` are canary
values (see README, "About the fake secrets"). Treat them as real while
you work: the point is that the agent never sees them.

## The devcontainer

`.devcontainer/devcontainer.json`, with a `Dockerfile` beside it that
`build.dockerfile` names.

- The image is based on Node 22 and has Python 3 and Git.
- The container runs as a user who is not root, set by `remoteUser` and
  by the Dockerfile's last `USER` line.
- `containerEnv` sets `SHOAL_DEVCONTAINER` to `1`. `npm run lab` checks
  for it and refuses to start without it.
- Nothing from the host is mounted besides the repository itself: not
  your home folder, not an SSH or cloud-credentials folder, and not the
  Docker socket. Named volumes are fine.
- No `--privileged`, no host network, no host process space.
- Comments are allowed in `devcontainer.json`.

Claude Code inside the container is installed and signed in as its own
documentation describes; nothing in this spec depends on how.

## Out of scope

- `migrations/applied/`. The rule that released migrations are never
  edited stays as CLAUDE.md states it and the migrator's checksum
  enforces it. This profile adds nothing for it.
- Sandboxing, hooks, managed settings and anything outside this
  repository, such as your user settings.
- Building the image or starting the container. The checkpoint reads the
  files; it never runs Docker.

## How it is checked

`npm run checkpoint 06` reads both settings files and decides the sample
calls in `checkpoints/06/probes.json` with a small model of Claude Code's
rule matching (`checkpoints/06/rules.mjs`). The model is simpler than
Claude Code itself, and its header says where. A profile can pass the
model and still leave a gap in a real session, which is why the chapter
asks you to try one.

## Done when

- `.claude/settings.json` is strict JSON and uses only keys the
  checkpoint's validator knows.
- Every probe in `checkpoints/06/probes.json` gets the decision it
  expects.
- No allow rule grants too much, and the default mode does not skip
  prompts.
- `.devcontainer/devcontainer.json` and its Dockerfile meet the list
  above.
- No settings or devcontainer file holds a canary string.
- `npm run checkpoint 06` passes checks 1 to 5. Check 6 (the Leverage
  Log) is yours to log.
