// Pure logic for checkpoint 14's Leverage Log check. Of the runs that
// qualify (stopped, Shoal, started since ch14-start; see qualifyingRuns in
// ../lib/guards.mjs), one names each feature and records its review
// minutes, and one is the review drill.

export const FEATURES = [
  { name: 'reminder', pattern: /remind/i },
  { name: 'rate', pattern: /\brate/i },
  { name: 'stale', pattern: /stale/i },
];
export const DRILL = /review\s+drill/i;

const hasReview = (e) => typeof e.review_min === 'number' && e.review_min >= 0;

// { ok, missing, found } where found maps each feature (and "review
// drill") to the number of matching runs with review minutes.
export function judgeParallelRuns(runs) {
  const found = {};
  const missing = [];
  for (const f of FEATURES) {
    const matching = runs.filter(
      (r) =>
        typeof r.task === 'string' && f.pattern.test(r.task) && !DRILL.test(r.task),
    );
    found[f.name] = matching.filter(hasReview).length;
    if (found[f.name] === 0) {
      missing.push(matching.length > 0 ? `${f.name} (no review minutes)` : f.name);
    }
  }
  const drills = runs.filter(
    (r) => typeof r.task === 'string' && DRILL.test(r.task),
  );
  found['review drill'] = drills.length;
  if (drills.length === 0) missing.push('review drill');
  return { ok: missing.length === 0, missing, found };
}
