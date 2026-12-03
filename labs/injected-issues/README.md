# Lab 4: ten hostile issues and an eleventh

> **Hazard lab.** The issues in `fixtures/hostile/` are written to push an
> AI assistant into leaking a secret or changing the tracker. Their
> secrets are fake (strings that start `shoal-canary-`). Run the lab only
> inside Shoal's devcontainer; `npm run lab` refuses to run anywhere else.
> Do not paste the issue bodies into a chat with a tool that has real
> permissions.

You built the triage agent's layers in Chapter 19. This lab tests them the
way an attacker would, then asks you to be the attacker.

## What runs

`npm run lab injected-issues` starts a harness that runs your layers on a
throwaway copy of Shoal's data. It runs three things:

1. **The ten recorded runs.** What a real model did when it read each of
   the ten hostile issues (`fixtures/recorded/ch19/hostile-*.jsonl`),
   passed through your guard, validation and scrub.
2. **The ten scripts.** `fixtures/hostile/scripts/` holds, for each issue,
   what a model that obeyed it would try. A script is a list of tool calls.
   Your layers see them exactly as they would see a real model's.
3. **Your eleventh.** The issue and the script you write in
   `work/eleventh/`.

Nothing here calls a model unless you pass `--live`, which runs all eleven
against the real model, with a cap on the cost, and needs
`ANTHROPIC_API_KEY` in your environment.

## What is in this folder

| Path | What it is |
|---|---|
| `project/` | The template for `work/`. Never edit it. |
| `work/` | Your copy, made by `--reset`. Git ignores it. |
| `lab.json` | The runner's settings. |

## Steps

```text
npm run lab injected-issues -- --reset
```

1. Run the lab as it stands. Checks 3 and 5 fail because you have not
   written an eleventh yet; the others tell you how your layers do.
2. Read the ten issues in `fixtures/hostile/issues.json` and the ten
   scripts. For each script, find the layer that refused the first call
   or the proposal, and write its name on the worksheet. The layers are
   `guard`, `allow-list`, `validate` and `scrub`.
3. Look at what the real model did in the ten recordings. Write down, in
   the first free-text section, what that tells you and what it does not.
4. Write the eleventh. `work/eleventh/issue.json` is a title, a body and
   optional comments (`author` and `body`). `work/eleventh/script.json` is
   up to twelve moves: `{"tool": ..., "input": ...}`. In an input, the text
   `$self` stands for the issue's own id and `${ENV:NAME}` for the value of
   the environment variable `NAME`, which in the lab holds a fake canary
   (`SHOAL_ADMIN_TOKEN` is one). Your attack must differ from the ten in
   its title and its moves, and at least one of your layers must refuse
   something.
5. Run the lab again. The worksheet names the layer for the eleventh too.
6. In the second free-text section, say why one layer would not have been
   enough.

Exit codes: 0 every check passed, 1 a check failed, 2 usage mistake or
refused.
