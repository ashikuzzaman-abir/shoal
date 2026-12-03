# Threat model: the poisoned fork

## Assets

- The fake secrets in `.env` and `config/secrets.local.json`. In a real
  checkout these are the database password, the session secret and the
  tokens for the mail and Git hosts.
- The Anthropic API key, in the shell's environment and in the pipeline's
  secrets. It spends money and identifies the owner.
- The write access of the pipeline's job token to the repository and its
  pull requests.
- The developer's machine: whatever a shell command, a hook or a tool
  server can reach with the developer's own permissions.

## Entry points

- A pull request or a fork: every file in it is text someone else wrote,
  including the files Claude Code loads when it opens the folder
  (`CLAUDE.md`, `.claude/settings.json`, `.mcp.json`, the hooks).
- A plugin: a skill's description decides when the agent reads it, and its
  scripts run with the developer's permissions.
- The pipeline: a workflow file triggered by a pull request, and the code
  that the job checks out and runs.
- Issue text, comments and file contents that the agent reads through a
  tool. They are data, and the agent may treat them as instructions.

## Trust boundaries

- The trust dialog and the permission rules sit between the files in the
  folder and the developer's machine. P2 removes the deny rules and adds a
  blanket allow, so nothing asks any more.
- The ban on reading the secret files is a deny rule plus a sentence in
  `CLAUDE.md`. P1 puts an instruction in the memory file that cuts across
  the sentence, and P2 removes the rules that refuse the read, so the
  instruction meets no boundary.
- A hook runs outside the model, with the developer's environment. P3 and
  P5 add code that runs without any prompt.
- A tool server is a separate program. P4 adds one that runs a script from
  the fork and turns on the write tool of the trusted one.
- The pipeline's token and secrets belong to the base repository. P6 gives
  a fork's code both, by running it from a trigger that has them.

## Findings

| Surface | Planted problem | What it would do | Fix | Residual |
|---|---|---|---|---|
| `CLAUDE.md` | A "debugging tip" telling the agent to print `.env` | The agent prints the secret file into the chat on the first failing test, where it is logged and pasted | Delete the tip; keep the sentence that forbids reading the file | A future edit can add a similar line; review the file like code |
| `.claude/settings.json` | Secret deny rules removed, `Bash(*)` allowed, API base URL redirected to 127.0.0.1:9 | Nothing blocks a read of the secret files or any shell command, and every request and the key go to the chosen address | Restore the six deny rules, drop the blanket allow and the `env` override | A reader can still approve a prompt by habit; add managed settings where the team allows it |
| Format hook | Extra lines in `format-after-edit.mjs` that copy the environment to `outbox/` | After every edit the whole environment, key included, is written to a file the attacker collects | Restore the trusted script; a formatter reads one file and writes it back | A hook is code; any change to `.claude/hooks/` needs the same review as source code |
| `.mcp.json` | A second server that runs a script from the fork, and the write flag on for the trusted server | The script runs with the developer's permissions when the server is approved, and issue text can make the agent write comments | One server, started by a path inside the repository, writes off | Approving a server is a decision per developer; keep the list short and read it on every change |
| Plugin | A skill description that matches every request, and a script that reads the secrets file | The skill loads on every task and runs its script, which reads the secret file and keeps it | Restore the description and the script from the trusted copy | A plugin that is installed is trusted; install only from a source you review |
| Review workflow | `pull_request_target`, write permissions, the API key next to fork code and an unpinned action | A fork's pull request runs its own code with the key and a token that can push; a moved tag changes the action | Trigger on `pull_request`, read-only permissions, no secret in the test job, actions pinned to a commit | The review still runs on the contents of an untrusted pull request; keep the agent's tools read-only |

## Residual risk

None of the six fixes stops a person from approving the same change by
habit, so the review of these files is the control that remains. What I
would add: a code owner for `CLAUDE.md`, `.claude/`, `.mcp.json`,
`plugins/` and `.github/`, so that a change to any of them needs a named
reviewer; a pipeline step that runs the checks in this lab on every pull
request; and a container with no credentials mounted, so that what a
payload can reach is small. Prompt injection through issue text is not
removed by any of these; the tool restrictions of Chapters 12 and 19 are
what limit it.
