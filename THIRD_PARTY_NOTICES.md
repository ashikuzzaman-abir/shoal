# Third-party notices

Shoal itself is MIT licensed (`LICENSE`). It installs the packages below
from npm; none of their code is copied into this repository. Versions are
pinned in `package.json` and locked in `package-lock.json`.

## Runtime dependencies

| Package | Version | Licence | Used for |
|---|---|---|---|
| `hono` | 4.13.18 | MIT | the HTTP API and web view |
| `@hono/node-server` | 2.1.8 | MIT | serving Hono on Node |
| `better-sqlite3` | 13.2.0 | MIT | the SQLite database |
| `@modelcontextprotocol/sdk` | 1.32.2 | MIT | the MCP server and the contract client (Chapter 12) |
| `zod` | 4.6.7 | MIT | the MCP tools' input schemas (Chapter 12) |
| `ajv` | 8.20.0 | MIT | validating the audit report against its JSON schema (Chapter 15) |

## Development dependencies

| Package | Version | Licence |
|---|---|---|
| `typescript` | 7.0.2 | Apache-2.0 |
| `tsx` | 4.23.15 | MIT |
| `vitest` | 4.1.12 | MIT |
| `vite` | 7.3.8 | MIT |
| `@playwright/test` | 1.65.1 | Apache-2.0 |
| `prettier` | 3.10.1 | MIT |
| `yaml` | 2.9.1 | ISC |
| `@types/node`, `@types/better-sqlite3` | 22.20.5, 9.6.0 | MIT |

Vitest is held at 4.1.12 because a later major version pulled in a
package under the MPL-2.0.

## The whole installed tree

Every package in `package-lock.json`, direct or transitive, carries one of
MIT, ISC, BSD-2-Clause, BSD-3-Clause or Apache-2.0. Checked on 2026-11-30
at `ch12-start` (219 packages: 180 MIT, 25 Apache-2.0, 10 ISC,
3 BSD-3-Clause, 1 BSD-2-Clause). Re-run the check whenever the lock
changes:

```text
node -e "const l=require('./package-lock.json');const c={};for(const[p,v]of Object.entries(l.packages))if(p)c[v.license]=(c[v.license]||0)+1;console.log(c)"
```

The Python worker and the Leverage Log use the standard library only; the
worker's development tools (`worker/requirements-dev.txt`: pytest, MIT, and
ruff, MIT) are installed separately and are not shipped.

## The agents (Chapter 17 on)

`agents/ts/` is its own package with its own lock, installed only with
`npm install --prefix agents/ts --omit=optional`; `agents/py/` has the extra
`live`. Nothing in the root install, and no checkpoint, needs either.

| Package | Version | Licence | Where |
|---|---|---|---|
| `@anthropic-ai/claude-agent-sdk` | 0.3.332 | Anthropic's commercial terms (the one exception to the permissive rule) | `agents/ts` |
| `@anthropic-ai/claude-agent-sdk-<platform>` (eight, optional) | 0.3.332 | the same terms; the Windows one is about 400 MB, which is why it stays out | `agents/ts`, not installed by `--omit=optional` |
| `@anthropic-ai/sdk` | 1.14.0 | Apache-2.0 on npm (the Agent SDK's peer) | `agents/ts` |
| `claude-agent-sdk` (PyPI) | 0.2.189 | MIT in its metadata; it drives a bundled Claude Code under the commercial terms | `agents/py`, extra `live` |

Chapter 19 (`shoal-triage`, `agents/py/shoal_agents/triage/`) adds no
package: it uses the Python extra above and the standard library.

Chapter 20 (`shoal-evals`, `agents/py/shoal_agents/evals/`) adds no package
either: the judge's call to the Messages API uses `urllib` from the standard
library, and the live path reuses the Python extra above.

Chapter 21 (the triage service, `agents/py/shoal_agents/service/` and
`agents/ts/src/service/`) adds no package: the Python twin uses the standard
library (`sqlite3`, `http.server`) and Chapter 19's code, and the TypeScript
twin uses `better-sqlite3` (already a root dependency), `node:http` and, in
its live step only, the `@anthropic-ai/sdk` listed above. The container files
in `agents/` install nothing the root lock does not already hold.

The rest of the `agents/ts` lock (checked on 2026-12-04) is MIT, ISC,
BSD-2-Clause, BSD-3-Clause or Apache-2.0 apart from one package,
`fast-sha256` 1.3.0 (Unlicense, a public-domain dedication), which
`@anthropic-ai/sdk` pulls in through `standardwebhooks`. The Python
extra's tree adds `typing_extensions` (PSF-2.0), `pywin32` (PSF, Windows
only) and `cffi` (MIT-0). Those four, and the Agent SDK terms, were accepted
on 2026-12-04 by Claude under the author's delegation; a lawyer's review
before 1.0 is still open. The offline code path of both twins uses no
third-party package.

### Added at Chapter 18 (`ch18-start`)

| Package | Version | Licence | Where |
|---|---|---|---|
| `mcp` (PyPI) | 2.3.0 | MIT | `agents/py`, extra `mcp` (Python 3.10 or newer) |

The official MCP package's resolved tree (checked on 2026-12-04, Python 3.11
on Windows) is MIT, BSD-3-Clause or Apache-2.0 apart from the two PSF
packages named above (`typing_extensions`, and `pywin32` on Windows), which
the extra `live` already brings in. The TypeScript tools of Chapter 18 add
no package: `zod` is the root dependency of Chapter 12. The offline path
and the TypeScript half of the checkpoint need neither extra.
