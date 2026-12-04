# GitHub Actions and the Claude Code action

Checked against the Claude Code GitHub Actions page as read on 2026-12-04.
Release v1.0.290 of `anthropics/claude-code-action` exists, published
2026-11-25. The action was not run in GitHub.

| Item | Fact |
|---|---|
| Action | `anthropics/claude-code-action@v1` |
| Plain prompt | Runs with no shell or GitHub API access until tools are granted |
| Authentication | `id-token: write` is needed for the default GitHub App authentication |
| Fork pull requests | The Claude Code page does not say what token or secrets a fork's workflow receives. Read GitHub's own documentation for that before you rely on a secret in a fork run. |
