// Pure logic for checkpoint 11's Leverage Log check. Of the runs that
// qualify (stopped, Shoal, "concurrency" in the task, started since
// ch11-start; see qualifyingRuns in ../lib/guards.mjs), at least one was
// delegated (run A) and at least one was done by hand or assisted (run B).

// { ok, runs, delegated, own } for runs already filtered by qualifyingRuns.
export function judgeDrillRuns(runs) {
  const delegated = runs.filter((r) => r.mode === 'delegated').length;
  const own = runs.filter((r) => r.mode === 'hand' || r.mode === 'assisted').length;
  return { ok: delegated >= 1 && own >= 1, runs: runs.length, delegated, own };
}
