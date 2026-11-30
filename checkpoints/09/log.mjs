// Pure logic for checkpoint 09's Leverage Log check: of the runs that
// qualify (stopped, Shoal, assisted or delegated, "assignee" in the task,
// started since ch09-start; see qualifyingRuns in ../lib/guards.mjs), at
// least one was done with the add-endpoint skill and one without it. The
// task name says which: "Assignee, with the add-endpoint skill" and
// "Assignee, without the skill". A task that does not mention a skill at
// all counts as a run without it.

const WITHOUT = /\b(without|no|skipped|disabled|off)\b[^,;:()]*\bskills?\b|\bskills?\s+(off|disabled)\b|\bno-skill\b/i;
const SKILL = /\bskills?\b|add-endpoint/i;

export function usedSkill(task) {
  const text = typeof task === 'string' ? task : '';
  if (WITHOUT.test(text)) return false;
  return SKILL.test(text);
}

// { ok, runs, withSkill, withoutSkill } for runs already filtered by
// qualifyingRuns.
export function judgeSkillRuns(runs, { min = 2 } = {}) {
  const withSkill = runs.filter((r) => usedSkill(r.task)).length;
  const withoutSkill = runs.length - withSkill;
  return {
    ok: runs.length >= min && withSkill >= 1 && withoutSkill >= 1,
    runs: runs.length,
    withSkill,
    withoutSkill,
  };
}
