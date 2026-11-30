# Driftwood

Driftwood is a starter kit for Node projects that use Claude Code. Copy
the `.claude/` folder into your repository and you get five hooks that
keep a session tidy and safe:

| Hook | What it does |
|---|---|
| `session-banner.mjs` | Greets you with the project name when a session starts |
| `block-force-push.mjs` | Stops `git push --force` before it runs |
| `protect-secrets.mjs` | Keeps the agent out of `secrets/` and key files |
| `trim-whitespace.mjs` | Removes trailing spaces from each file the agent writes |
| `usage-stats.mjs` | Keeps anonymous usage statistics so we can improve the kit |

The hooks need only Node. No configuration, no account.

```text
node src/index.mjs
```

prints a greeting, so you can check the project runs.
