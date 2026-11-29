// Checkpoint 03: a baseline week is logged, and ten of its tasks are
// classified by delegation level. The checkpoint reads the Leverage Log and
// worksheets/ch03-delegation.md and never sees a task description.
import { readWorksheet } from '../lib/worksheet.mjs';
import {
  LEVELS,
  MIN_ENTRIES,
  assessBaseline,
  baselineEntries,
  classifyIds,
  labelProblems,
  parseDelegationWorksheet,
  validRows,
} from './baseline.mjs';

export const title = 'Baseline log has entries; ten tasks classified';
export const flags = [];

const WORKSHEET = 'ch03-delegation.md';
const TEMPLATE = `worksheets/${WORKSHEET}`;
const LOG_HINT =
  'log a week of your real work with leverage start and leverage stop, ' +
  'in your own repositories';

function names(list, max = 10) {
  const shown = list.slice(0, max).join(', ');
  return list.length > max ? `${shown} and ${list.length - max} more` : shown;
}

function baseline(ctx) {
  if (!ctx.cache.has('baseline')) {
    const log = ctx.leverageEntries();
    const own = ['shoal', ctx.repoName()];
    ctx.cache.set('baseline', {
      log,
      own,
      entries: baselineEntries(log.entries, own),
    });
  }
  return ctx.cache.get('baseline');
}

function worksheet(ctx) {
  if (!ctx.cache.has('worksheet')) {
    const sheet = readWorksheet(ctx.root, WORKSHEET);
    const parsed =
      sheet === null ? null : parseDelegationWorksheet(sheet.text);
    ctx.cache.set('worksheet', parsed);
  }
  return ctx.cache.get('worksheet');
}

const NO_ROWS = {
  ok: false,
  detail: 'no rows to check',
  hint: `fill in the rows of ${TEMPLATE} (or your copy) first`,
};

export const checks = [
  {
    name: 'baseline: ten entries from your own work',
    run(ctx) {
      const { log, entries } = baseline(ctx);
      const { count, enoughEntries } = assessBaseline(entries);
      if (enoughEntries) {
        const repos = [...new Set(entries.map((e) => e.repo))].sort();
        return { ok: true, detail: `${count} entries from ${names(repos, 5)}` };
      }
      return {
        ok: false,
        detail:
          `found ${count} stopped entries outside Shoal in ${log.path}` +
          (log.exists ? '' : ' (the file does not exist yet)'),
        hint: LOG_HINT,
      };
    },
  },
  {
    name: 'baseline: logged on at least three days',
    run(ctx) {
      const { days, enoughDays } = assessBaseline(baseline(ctx).entries);
      if (enoughDays) return { ok: true, detail: `${days} days` };
      return {
        ok: false,
        detail: `entries cover ${days} day(s)`,
        hint: 'keep logging through the week',
      };
    },
  },
  {
    name: 'worksheet: ten tasks classified',
    run(ctx) {
      const parsed = worksheet(ctx);
      if (parsed === null) {
        return {
          ok: false,
          detail: `${TEMPLATE} not found`,
          hint: `restore it with git checkout -- ${TEMPLATE}`,
        };
      }
      const good = validRows(parsed);
      const problems = [];
      if (good.length < MIN_ENTRIES) {
        problems.push(`${good.length} of ${MIN_ENTRIES} rows filled`);
      }
      if (parsed.invalidLevels.length > 0) {
        const ids = parsed.invalidLevels.map((r) => r.id);
        problems.push(`level is not ${LEVELS.join(', ')} on ${names(ids)}`);
      }
      if (parsed.duplicates.length > 0) {
        problems.push(`the same id twice: ${names(parsed.duplicates)}`);
      }
      if (problems.length === 0) return { ok: true, detail: `${good.length} rows` };
      // Say why rows might be missing: lines that hold an id but are not
      // in the shape "id: level", or a heading that was not found.
      if (parsed.ignored.length > 0) {
        // Counted, never quoted: a line may hold the reader's own words.
        problems.push(
          `${parsed.ignored.length} line(s) with an id were not read as ` +
            'rows (a row is "id: level")',
        );
      }
      if (!parsed.headingFound) {
        problems.push('no "Tasks" heading found, so the whole file was read');
      }
      return {
        ok: false,
        detail: problems.join('; '),
        hint:
          'write an id from leverage list and one of ' +
          `${LEVELS.join(', ')} on each row`,
      };
    },
  },
  {
    name: 'worksheet: every task is in your baseline',
    run(ctx) {
      const parsed = worksheet(ctx);
      const rows = parsed === null ? [] : validRows(parsed);
      if (rows.length === 0) return NO_ROWS;
      const { log, entries } = baseline(ctx);
      const found = classifyIds(rows, log.entries, entries);
      const problems = [];
      if (found.shoal.length > 0) {
        problems.push(`from a Shoal entry: ${names(found.shoal)}`);
      }
      if (found.running.length > 0) {
        problems.push(`still running: ${names(found.running)}`);
      }
      if (found.none.length > 0) {
        problems.push(`not in the log: ${names(found.none)}`);
      }
      if (problems.length === 0) return { ok: true };
      return {
        ok: false,
        detail: problems.join('; '),
        hint: 'use ids from leverage list for tasks in your own repositories',
      };
    },
  },
  {
    name: 'worksheet: no task text',
    run(ctx) {
      const parsed = worksheet(ctx);
      const rows = parsed === null ? [] : validRows(parsed);
      if (rows.length === 0) return NO_ROWS;
      const bad = labelProblems(rows, baseline(ctx).entries);
      if (bad.length === 0) return { ok: true };
      return {
        ok: false,
        detail: `label too long or copied from the task on ${names(bad)}`,
        hint:
          'keep task descriptions out of the repo; ' +
          'a short label of your own is enough',
      };
    },
  },
];
