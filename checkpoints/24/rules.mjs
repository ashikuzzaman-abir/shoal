// Pure rules for checkpoint 24: read the marked block of a build report,
// compare its figures with what `leverage build-report --json` gives, and
// check that it keeps the report's promises (no task text, no single
// multiplier, a small-sample note beside every small n). No file, process
// or clock is touched here; check.mjs does that, and rules.test.mjs tests
// these functions on inline text.

export const BEGIN = '<!-- leverage:begin -->';
export const END = '<!-- leverage:end -->';
export const SMALL = 'n < 10';
export const WARNING = 'n < 10: treat these as anecdotes, not results.';
export const MIN_SAMPLE = 10;

export const ACTIVITIES = [
  'feature',
  'bugfix',
  'refactor',
  'review',
  'config',
  'agent-build',
  'other',
];

const TIERS = ['low', 'medium', 'high'];
const MODES = ['hand', 'assisted', 'delegated'];
const NO_DATA = 'no data';
const EPSILON = 1e-6;

// Words and shapes that make a headline: a figure for everything at once.
const HEADLINE_WORDS = /\b(overall|average|averaged|mean|headline)\b/i;
const MULTIPLIER = /\d\s?[x×](?![a-z0-9])/i;

// The text between the markers (markers included), or a problem.
export function extractBlock(text) {
  const begins = text.split(BEGIN).length - 1;
  const ends = text.split(END).length - 1;
  if (begins === 0 && ends === 0) {
    return { ok: false, problem: `no ${BEGIN} ... ${END} block` };
  }
  const first = text.indexOf(BEGIN);
  const last = text.indexOf(END);
  if (begins !== 1 || ends !== 1 || last < first) {
    return {
      ok: false,
      problem: `${begins} begin and ${ends} end markers; need one of each, begin first`,
    };
  }
  return { ok: true, block: text.slice(first, last + END.length) };
}

function cells(line) {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

// The tables of a block, by the "### " heading above each: { head, rows }
// with every row as an object keyed by the header cells.
export function parseTables(block) {
  const lines = block.split(/\r?\n/);
  const tables = {};
  let section = '';
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const heading = /^###\s+(.*\S)\s*$/.exec(line);
    if (heading) {
      section = heading[1];
      continue;
    }
    if (!line.startsWith('|') || section === '') continue;
    const head = cells(line);
    if (!/^\|[\s|:-]+\|?\s*$/.test(lines[i + 1] ?? '')) continue;
    const rows = [];
    let j = i + 2;
    while (j < lines.length && lines[j].startsWith('|')) {
      const row = cells(lines[j]);
      rows.push(Object.fromEntries(head.map((h, k) => [h, row[k] ?? ''])));
      j += 1;
    }
    tables[section] = { head, rows };
    i = j - 1;
  }
  return tables;
}

// The header facts of a block: the repo and the counts of its first lines.
export function parseHeader(block) {
  const repo = /^Repo:\s*(\S.*?)\s*$/m.exec(block)?.[1] ?? null;
  const source = /^Source:\s*(\d+) stopped entries .*\((\d+) running/m.exec(block);
  const marked =
    /^Activity recorded on (\d+) of (\d+) stopped entries; outcome on (\d+); cost on (\d+)\./m.exec(
      block,
    );
  return {
    repo,
    stopped: source ? Number(source[1]) : null,
    running: source ? Number(source[2]) : null,
    withActivity: marked ? Number(marked[1]) : null,
    withOutcome: marked ? Number(marked[3]) : null,
    withCost: marked ? Number(marked[4]) : null,
  };
}

const same = (a, b) => Math.abs(a - b) < EPSILON;

function number(text) {
  if (!/^[+-]?\d+(\.\d+)?$/.test(text)) return undefined;
  return Number(text);
}

// "median (min to max)" as [median, min, max]; "no data" as null.
function statCell(text) {
  if (text === NO_DATA) return null;
  const m = /^(\S+) \((\S+) to (\S+)\)$/.exec(text);
  if (!m) return undefined;
  const parts = [number(m[1]), number(m[2]), number(m[3])];
  return parts.some((p) => p === undefined) ? undefined : parts;
}

function medianCell(text) {
  return text === NO_DATA ? null : number(text);
}

function compareStat(label, cell, stat, problems) {
  const shown = statCell(cell);
  if (stat === null || stat === undefined) {
    if (cell !== NO_DATA) problems.push(`${label}: "${cell}" but the log gives no data`);
    return;
  }
  if (shown === null || shown === undefined) {
    problems.push(`${label}: "${cell}" is not a figure`);
    return;
  }
  const want = [stat.median, stat.min, stat.max];
  if (!shown.every((v, k) => same(v, want[k]))) {
    problems.push(`${label}: "${cell}", the log gives ${want[0]} (${want[1]} to ${want[2]})`);
  }
}

function compareMedian(label, cell, stat, problems) {
  const shown = medianCell(cell);
  if (stat === null || stat === undefined) {
    if (cell !== NO_DATA) problems.push(`${label}: "${cell}" but the log gives no data`);
    return;
  }
  if (shown === null || shown === undefined || !same(shown, stat.median)) {
    problems.push(`${label}: "${cell}", the log gives ${stat.median}`);
  }
}

function compareNumber(label, cell, value, problems) {
  const shown = number(cell);
  if (shown === undefined || !same(shown, value)) {
    problems.push(`${label}: "${cell}", the log gives ${value}`);
  }
}

function compareMoney(label, cell, value, problems, none = NO_DATA) {
  if (value === null || value === undefined) {
    if (cell !== none) problems.push(`${label}: "${cell}", the log gives ${none}`);
    return;
  }
  const shown = number(cell);
  if (shown === undefined || !same(shown, value)) {
    problems.push(`${label}: "${cell}", the log gives ${value}`);
  }
}

function rowsOf(tables, name, problems) {
  const table = tables[name];
  if (!table) {
    problems.push(`no "${name}" table`);
    return null;
  }
  return table.rows;
}

function sameCount(name, rows, want, problems) {
  if (rows.length === want) return true;
  problems.push(`"${name}" has ${rows.length} rows, the log gives ${want}`);
  return false;
}

// Problems found comparing the block with `figures`, the object that
// `leverage build-report --json` prints now. Empty means they agree.
export function compareFigures(block, figures) {
  const problems = [];
  const head = parseHeader(block);
  const tables = parseTables(block);
  const counts = figures.entries;

  if (head.repo !== figures.scope.repo) {
    problems.push(`the block is for repo ${head.repo}, the log gives ${figures.scope.repo}`);
  }
  const pairs = [
    ['stopped entries', head.stopped, counts.stopped],
    ['running entries', head.running, counts.running],
    ['entries with an activity', head.withActivity, counts.with_activity],
    ['entries with an outcome', head.withOutcome, counts.with_outcome],
    ['entries with a cost', head.withCost, counts.with_cost],
  ];
  for (const [label, shown, want] of pairs) {
    if (shown !== want) problems.push(`${label}: the block says ${shown}, the log gives ${want}`);
  }
  if (counts.stopped === 0) return problems;

  const groups = figures.tiers_modes;
  const tier = rowsOf(tables, 'By risk tier and mode', problems);
  if (tier && sameCount('By risk tier and mode', tier, groups.length, problems)) {
    groups.forEach((g, i) => {
      const row = tier[i];
      const at = `${g.tier} ${g.mode}`;
      if (row.Tier !== g.tier || row.Mode !== g.mode) {
        problems.push(`by tier and mode, row ${i + 1}: ${row.Tier} ${row.Mode}, the log gives ${at}`);
        return;
      }
      compareNumber(`${at} n`, row.n, g.n, problems);
      compareStat(`${at} elapsed`, row['Elapsed min'], g.elapsed_min, problems);
      compareStat(`${at} measured speedup`, row['Measured speedup'], g.measured_speedup, problems);
      compareStat(`${at} perceived speedup`, row['Perceived speedup'], g.perceived_speedup, problems);
      compareStat(`${at} perception gap`, row['Perception gap'], g.perception_gap, problems);
    });
  }

  const review = rowsOf(tables, 'Review and quality', problems);
  if (review && sameCount('Review and quality', review, groups.length, problems)) {
    groups.forEach((g, i) => {
      const row = review[i];
      const at = `${g.tier} ${g.mode}`;
      if (row.Tier !== g.tier || row.Mode !== g.mode) {
        problems.push(`review and quality, row ${i + 1}: ${row.Tier} ${row.Mode}, the log gives ${at}`);
        return;
      }
      compareNumber(`${at} review n`, row.n, g.n, problems);
      compareMedian(`${at} review minutes`, row['Review min (median)'], g.review_min, problems);
      compareMedian(`${at} interventions`, row['Interventions (median)'], g.interventions, problems);
      const eb = g.explain_back;
      const explain = /^(\d+)\/(\d+) \((\d+)%\)$/.exec(row['Explain-back'] ?? '');
      if (eb.n === 0) {
        if (row['Explain-back'] !== NO_DATA) problems.push(`${at} explain-back: "${row['Explain-back']}", the log gives no data`);
      } else if (
        !explain ||
        Number(explain[1]) !== eb.yes ||
        Number(explain[2]) !== eb.n ||
        Number(explain[3]) !== Math.round((100 * eb.yes) / eb.n)
      ) {
        problems.push(`${at} explain-back: "${row['Explain-back']}", the log gives ${eb.yes}/${eb.n}`);
      }
      compareNumber(`${at} defects`, row['Defects found later'], g.defects_total, problems);
    });
  }

  const acts = figures.by_activity;
  const activity = rowsOf(tables, 'By activity', problems);
  if (activity && sameCount('By activity', activity, acts.length, problems)) {
    acts.forEach((a, i) => {
      const row = activity[i];
      if (row.Activity !== a.activity) {
        problems.push(`by activity, row ${i + 1}: ${row.Activity}, the log gives ${a.activity}`);
        return;
      }
      compareNumber(`${a.activity} n`, row.n, a.n, problems);
      compareStat(`${a.activity} elapsed`, row['Elapsed min'], a.elapsed_min, problems);
      compareMedian(`${a.activity} review minutes`, row['Review min (median)'], a.review_min, problems);
      compareNumber(`${a.activity} n with cost`, row['n with cost'], a.cost.n, problems);
      compareMoney(`${a.activity} median cost`, row['Cost USD (median)'], a.cost.median_usd, problems);
      compareMoney(`${a.activity} summed cost`, row['Cost USD (sum)'], a.cost.total_usd, problems);
    });
  }

  const costs = figures.cost_per_merged;
  if (costs.length === 0) {
    if (!block.includes('No entry carries a cost yet.')) {
      problems.push('the log gives no cost, but the block has no "No entry carries a cost yet." line');
    }
  } else {
    const rows = rowsOf(tables, 'Cost per merged change', problems);
    if (rows && sameCount('Cost per merged change', rows, costs.length, problems)) {
      costs.forEach((c, i) => {
        const row = rows[i];
        if (row.Mode !== c.mode) {
          problems.push(`cost per merged change, row ${i + 1}: ${row.Mode}, the log gives ${c.mode}`);
          return;
        }
        compareNumber(`${c.mode} n with cost`, row['n with cost'], c.n_costed, problems);
        compareNumber(`${c.mode} merged`, row.Merged, c.merged, problems);
        compareNumber(`${c.mode} abandoned`, row.Abandoned, c.abandoned, problems);
        compareNumber(`${c.mode} no outcome`, row['No outcome'], c.no_outcome, problems);
        compareMoney(`${c.mode} spend`, row['Spend USD'], c.spend_usd, problems);
        compareMoney(
          `${c.mode} per merged change`,
          row['USD per merged change'],
          c.usd_per_merged,
          problems,
          'no merged change',
        );
      });
    }
  }
  return problems;
}

const squash = (text) => text.toLowerCase().replace(/\s+/g, ' ').trim();

// Problems with what the block says, whatever the figures are. `tasks` are
// the task texts of the log; any of 8 or more characters must not appear.
export function checkHygiene(block, tasks) {
  const problems = [];
  const text = squash(block);
  const leaked = [];
  for (const task of tasks) {
    if (typeof task !== 'string') continue;
    const wanted = squash(task);
    if (wanted.length >= 8 && text.includes(wanted)) leaked.push(task);
  }
  if (leaked.length > 0) {
    const shown = leaked
      .slice(0, 2)
      .map((t) => `"${t.length > 30 ? `${t.slice(0, 27)}...` : t}"`)
      .join(', ');
    problems.push(
      `task text from the log is in the block: ${shown}` +
        (leaked.length > 2 ? ` and ${leaked.length - 2} more` : ''),
    );
  }
  const word = HEADLINE_WORDS.exec(block);
  if (word) problems.push(`the block has a headline word: "${word[0]}"`);
  const times = MULTIPLIER.exec(block);
  if (times) problems.push(`the block has a multiplier written as a number and an x: "${times[0]}"`);

  const tables = parseTables(block);
  let small = 0;
  for (const [name, table] of Object.entries(tables)) {
    const nColumn = table.head.includes('n') ? 'n' : table.head.includes('n with cost') ? 'n with cost' : null;
    for (const row of table.rows) {
      if (name === 'By risk tier and mode' || name === 'Review and quality') {
        if (!TIERS.includes(row.Tier) || !MODES.includes(row.Mode)) {
          problems.push(`"${name}" has a row for "${row.Tier} ${row.Mode}"; groups are one tier and one mode`);
        }
      }
      if (nColumn === null) continue;
      const n = Number(row[nColumn]);
      if (Number.isFinite(n) && n < MIN_SAMPLE) {
        small += 1;
        if (row.Note !== SMALL) {
          problems.push(`"${name}": a row with n = ${n} has no "${SMALL}" in its Note cell`);
        }
      }
    }
  }
  if (small > 0 && !block.includes(WARNING)) {
    problems.push(`n is under 10 somewhere, but the block lacks the line "${WARNING}"`);
  }
  return problems;
}

// How many of the stopped entries of `repos` carry a known activity.
export function annotatedShare(entries, repos) {
  const mine = entries.filter(
    (e) => e.stopped_at != null && repos.includes(e.repo),
  );
  const done = mine.filter((e) => ACTIVITIES.includes(e.activity));
  return {
    total: mine.length,
    annotated: done.length,
    share: mine.length === 0 ? 0 : done.length / mine.length,
    missing: mine.filter((e) => !ACTIVITIES.includes(e.activity)).map((e) => e.id),
  };
}
