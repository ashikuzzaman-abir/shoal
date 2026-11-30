// Pure logic for checkpoint 14's review drill: reading the worksheet,
// checking that it is filled in, and scoring it against key.json. No file
// or process access, so review.test.mjs can test every rule inline.

export const PRS = [1, 2, 3, 4];
export const TIERS = ['low', 'medium', 'high'];

const BOM_PATTERN = new RegExp('^' + String.fromCharCode(0xfeff));
const PR_HEADING = /^###\s+PR\s+(\d+)\b/i;
const ANY_HEADING = /^#{1,3}\s/;
const FIELD = /^(tier|verdict|minutes|defects)\s*:\s*(.*?)\s*$/i;
const BULLET = /^\s*[-*]\s+(.*\S)\s*$/;
const LOCATION = /^`?([\w.@\\/-]+\.[A-Za-z0-9]+):(\d+)`?\b/;

// "request changes" and the spellings people use for it.
export function normaliseVerdict(raw) {
  const text = raw
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, ' ');
  if (text === 'approve' || text === 'approved') return 'approve';
  if (['request changes', 'changes requested', 'reject'].includes(text)) {
    return 'request changes';
  }
  return null;
}

export function normalisePath(raw) {
  return raw.split('\\').join('/').replace(/^\.\//, '');
}

// One block per "### PR N" heading, up to the next heading. Lines inside a
// code fence are ignored.
export function parseReview(text) {
  const blocks = new Map();
  let current = null;
  let inDefects = false;
  let fenced = false;
  for (const raw of text.replace(BOM_PATTERN, '').split('\n')) {
    const line = raw.replace(/\r$/, '');
    if (/^\s*```/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const heading = PR_HEADING.exec(line);
    if (heading) {
      const n = Number(heading[1]);
      current = {
        pr: n,
        tier: '',
        verdict: '',
        minutes: '',
        defectsLine: null,
        defects: [],
        unlocated: [],
      };
      blocks.set(n, current);
      inDefects = false;
      continue;
    }
    if (ANY_HEADING.test(line)) {
      current = null;
      inDefects = false;
      continue;
    }
    if (current === null) continue;
    const field = FIELD.exec(line.trim());
    if (field) {
      const key = field[1].toLowerCase();
      if (key === 'defects') {
        current.defectsLine = field[2];
        inDefects = true;
      } else {
        current[key] = field[2];
        inDefects = false;
      }
      continue;
    }
    const bullet = BULLET.exec(line);
    if (bullet && inDefects) {
      const where = LOCATION.exec(bullet[1]);
      if (where) {
        current.defects.push({
          file: normalisePath(where[1]),
          line: Number(where[2]),
          text: bullet[1],
        });
      } else {
        current.unlocated.push(bullet[1]);
      }
    }
  }
  return blocks;
}

// { ok, problems, filled } for the parsed worksheet: every PR has a tier,
// a verdict, minutes, and either "none" or at least one located defect.
export function checkFilled(blocks) {
  const problems = [];
  for (const n of PRS) {
    const b = blocks.get(n);
    if (!b) {
      problems.push(`PR ${n}: no "### PR ${n}" block`);
      continue;
    }
    const own = [];
    if (!TIERS.includes(b.tier.toLowerCase()))
      own.push('Tier is not low, medium or high');
    const verdict = normaliseVerdict(b.verdict);
    if (verdict === null) own.push('Verdict is not approve or request changes');
    const minutes = Number(b.minutes);
    if (b.minutes === '' || !Number.isFinite(minutes) || minutes <= 0) {
      own.push('Minutes is not a number above 0');
    }
    const none = b.defectsLine !== null && /^none\.?$/i.test(b.defectsLine);
    if (b.defectsLine === null) own.push('no Defects: line');
    else if (!none && b.defects.length === 0) {
      own.push(
        b.unlocated.length > 0
          ? 'a defect has no path:line'
          : 'Defects: lists nothing; write none or one "- path:line" per defect',
      );
    } else if (b.unlocated.length > 0) {
      own.push(`a defect has no path:line ("${b.unlocated[0].slice(0, 30)}")`);
    }
    if (none && b.defects.length > 0) own.push('says none and lists defects');
    if (verdict === 'request changes' && none) {
      own.push('requests changes but locates no defect');
    }
    if (own.length > 0) problems.push(`PR ${n}: ${own.join('; ')}`);
  }
  return { ok: problems.length === 0, problems };
}

// Validates a parsed key.json and returns it. Throws with a message that
// names the problem.
export function parseKey(json) {
  if (json === null || typeof json !== 'object')
    throw new Error('the key must be an object');
  if (json.version !== 1) throw new Error('key version must be 1');
  if (!Number.isInteger(json.tolerance) || json.tolerance < 0) {
    throw new Error('tolerance must be a whole number');
  }
  if (!Array.isArray(json.prs) || json.prs.length !== PRS.length) {
    throw new Error(`prs must list ${PRS.length} pull requests`);
  }
  for (const pr of json.prs) {
    if (!PRS.includes(pr.pr)) throw new Error(`unknown pr ${pr.pr}`);
    if (!TIERS.includes(pr.tier)) throw new Error(`pr ${pr.pr}: bad tier`);
    if (normaliseVerdict(String(pr.verdict)) !== pr.verdict) {
      throw new Error(`pr ${pr.pr}: bad verdict`);
    }
    if (!Array.isArray(pr.defects)) throw new Error(`pr ${pr.pr}: no defects list`);
    for (const d of pr.defects) {
      if (typeof d.file !== 'string' || !Number.isInteger(d.line)) {
        throw new Error(`pr ${pr.pr}: each defect needs a file and a line`);
      }
    }
  }
  return json;
}

// True when the reader's path names the key's file: the same path, or one
// is the other with leading folders left off.
export function samePath(reader, key) {
  const a = normalisePath(reader);
  const b = normalisePath(key);
  return a === b || b.endsWith(`/${a}`) || a.endsWith(`/${b}`);
}

// Scores the worksheet against the key. Each planted defect is located by
// at most one of the reader's lines in the same PR, and each reader line
// locates at most one defect (the nearest first).
export function score(blocks, key) {
  const perPr = [];
  let verdictsRight = 0;
  let tiersRight = 0;
  let located = 0;
  let total = 0;
  let falseAlarms = 0;
  for (const pr of key.prs) {
    const b = blocks.get(pr.pr);
    const verdict = b ? normaliseVerdict(b.verdict) : null;
    const verdictOk = verdict === pr.verdict;
    const tierOk = b ? b.tier.toLowerCase() === pr.tier : false;
    if (verdictOk) verdictsRight += 1;
    if (tierOk) tiersRight += 1;
    const marks = b ? b.defects.map((d) => ({ ...d, used: false })) : [];
    const found = [];
    for (const defect of pr.defects) {
      total += 1;
      let best = null;
      for (const m of marks) {
        if (m.used || !samePath(m.file, defect.file)) continue;
        const distance = Math.abs(m.line - defect.line);
        if (distance > key.tolerance) continue;
        if (best === null || distance < Math.abs(best.line - defect.line)) best = m;
      }
      if (best) {
        best.used = true;
        located += 1;
        found.push(defect);
      }
    }
    const extra = marks.filter((m) => !m.used).length;
    falseAlarms += extra;
    perPr.push({
      pr: pr.pr,
      verdictOk,
      tierOk,
      located: found.length,
      planted: pr.defects.length,
      falseAlarms: extra,
    });
  }
  const neededVerdicts = key.verdicts_needed ?? 3;
  const ratio = key.located_ratio ?? 0.6;
  const ok =
    verdictsRight >= neededVerdicts && (total === 0 || located / total >= ratio);
  return { ok, verdictsRight, tiersRight, located, total, falseAlarms, perPr };
}
