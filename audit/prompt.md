Audit the route handlers of Shoal for the nightly report. Read CLAUDE.md
first, then every file in app/src/routes/. Report each place where a
route breaks a rule in CLAUDE.md, such as SQL outside app/src/repo/, a
local-time getter, or a new HTTP error that is not an HttpError.

Rules for the answer:
- At most eight findings. Number them A1, A2 and so on.
- file is the path from the repository root, such as
  app/src/routes/issues.ts, and line is the line the problem is on.
- severity is high only when the problem could lose, corrupt or expose
  data; medium when it breaks a rule in CLAUDE.md; low for anything else.
- summary is one sentence that says what is wrong.
- Report only what you saw in a file you read. If nothing breaks a rule,
  return an empty list.
- You only read. Do not try to change, run or fetch anything.
