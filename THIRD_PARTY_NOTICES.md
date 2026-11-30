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
