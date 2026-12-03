// shoal-triage-service, the command line of docs/specs/triage-service.md.
//
// Provided: `config` (paths, limits, the settings file, the clock helpers).
// You write this file and whatever it needs (the spec suggests `store`,
// `verify`, `agent`, `bundle`, `server` and `live`).
process.stderr.write(
  'shoal-triage-service: not built yet: see docs/specs/triage-service.md\n',
);
process.exitCode = 2;
