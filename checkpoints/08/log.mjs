// Pure logic for checkpoint 08's Leverage Log check: of the runs that
// qualify (stopped, Shoal, assisted or delegated, "repository" in the task,
// started since ch08-start; see qualifyingRuns in ../lib/guards.mjs), how
// many carry a cost. A cost counts when it is an object whose usd is a
// number of 0 or more, as leverage cost import and leverage stop
// --cost-usd write it (Leverage Log 0.2.0).

export function hasCost(entry) {
  const cost = entry?.cost;
  if (!cost || typeof cost !== 'object') return false;
  return typeof cost.usd === 'number' && Number.isFinite(cost.usd) && cost.usd >= 0;
}

// { ok, runs, costed } for `runs` already filtered by qualifyingRuns.
export function judgeRuns(runs, { min = 2, withCost = 1 } = {}) {
  const costed = runs.filter(hasCost).length;
  return { ok: runs.length >= min && costed >= withCost, runs: runs.length, costed };
}
