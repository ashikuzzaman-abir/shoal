// Checkpoint 02: the phase-labelling worksheet matches the answer key.
// While the transcript or the key is a placeholder, every check SKIPs (exit 3).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  LABELS,
  blockIds,
  compare,
  isPlaceholderTranscript,
  parseKey,
  parseWorksheet,
} from './phases.mjs';
import { readWorksheet } from '../lib/worksheet.mjs';

export const title = 'Phase-labelling worksheet matches the key';
export const flags = [];

const BOM_PATTERN = new RegExp('^' + String.fromCharCode(0xfeff));
const KEY_FILE = 'checkpoints/02/key.json';
const WORKSHEET = 'ch02-phases.md';
const NOT_FAULT = 'this is a fault in Shoal, not in your work';

function read(ctx, path) {
  const file = join(ctx.root, path);
  return existsSync(file) ? readFileSync(file, 'utf8') : null;
}

function names(list, max = 10) {
  const shown = list.slice(0, max).join(', ');
  return list.length > max ? `${shown} and ${list.length - max} more` : shown;
}

// Reads the key and the transcripts once. Returns { state, ... } where
// state is 'ready', 'skip' or 'fail'.
function load(ctx) {
  if (ctx.cache.has('phases')) return ctx.cache.get('phases');
  let loaded;
  try {
    const raw = read(ctx, KEY_FILE);
    if (raw === null) throw new Error(`${KEY_FILE} is missing`);
    const key = parseKey(JSON.parse(raw.replace(BOM_PATTERN, '')));
    const unavailable = key.transcripts.filter((t) => {
      const text = read(ctx, t.file);
      return text === null || isPlaceholderTranscript(text);
    });
    if (key.status !== 'ready' || unavailable.length > 0) {
      const where = (unavailable[0] ?? key.transcripts[0]).file;
      loaded = {
        state: 'skip',
        detail:
          `transcript not provided yet: ${where} is a placeholder until ` +
          'the author adds a real session',
      };
    } else {
      const bad = key.transcripts.filter((t) => {
        const ids = blockIds(read(ctx, t.file));
        const expected = Object.keys(t.blocks);
        const same = ids.length === expected.length;
        return !same || ids.some((b, i) => b !== expected[i]);
      });
      if (bad.length > 0) {
        loaded = {
          state: 'fail',
          detail:
            'answer key and transcript disagree ' +
            `(${bad.map((t) => t.id).join(', ')})`,
          hint: NOT_FAULT,
        };
      } else {
        const blocks = key.transcripts.reduce(
          (n, t) => n + Object.keys(t.blocks).length,
          0,
        );
        loaded = { state: 'ready', key, blocks };
      }
    }
  } catch (err) {
    loaded = {
      state: 'fail',
      detail: `answer key is not usable: ${err.message}`,
      hint: NOT_FAULT,
    };
  }
  ctx.cache.set('phases', loaded);
  return loaded;
}

function needsTranscript(ctx) {
  const loaded = load(ctx);
  if (loaded.state === 'ready') return null;
  return { ok: false, skip: true, detail: 'needs the transcript' };
}

function compared(ctx) {
  if (ctx.cache.has('compared')) return ctx.cache.get('compared');
  const { key } = load(ctx);
  const sheet = readWorksheet(ctx.root, WORKSHEET);
  const value =
    sheet === null ? null : compare(key, parseWorksheet(sheet.text));
  ctx.cache.set('compared', value);
  return value;
}

const MISSING_FILE = {
  ok: false,
  detail: `worksheets/${WORKSHEET} not found`,
  hint: `restore it with git checkout -- worksheets/${WORKSHEET}`,
};

export const checks = [
  {
    name: 'transcript provided',
    run(ctx) {
      const loaded = load(ctx);
      if (loaded.state === 'skip') {
        return { ok: false, skip: true, detail: loaded.detail };
      }
      if (loaded.state === 'fail') {
        return { ok: false, detail: loaded.detail, hint: loaded.hint };
      }
      return { ok: true, detail: `${loaded.blocks} blocks` };
    },
  },
  {
    name: 'worksheet: every block labelled',
    run(ctx) {
      const waiting = needsTranscript(ctx);
      if (waiting) return waiting;
      const results = compared(ctx);
      if (results === null) return MISSING_FILE;
      const problems = [];
      for (const r of results) {
        const prefix = results.length > 1 ? `${r.id} ` : '';
        for (const b of r.missing) problems.push(`${prefix}${b} has no label`);
        for (const i of r.invalid) {
          problems.push(`${prefix}${i.block} says "${i.value}"`);
        }
        for (const b of r.unknown) {
          problems.push(`${prefix}${b} is not in the transcript`);
        }
        for (const b of r.duplicates) {
          problems.push(`${prefix}${b} appears twice`);
        }
      }
      if (problems.length === 0) return { ok: true };
      return {
        ok: false,
        detail: names(problems),
        hint:
          `write one of ${LABELS.slice(0, -1).join(', ')} or ` +
          `${LABELS.at(-1)} after each block id`,
      };
    },
  },
  {
    name: 'worksheet: matches the key',
    run(ctx) {
      const waiting = needsTranscript(ctx);
      if (waiting) return waiting;
      const results = compared(ctx);
      if (results === null) return MISSING_FILE;
      const short = results.filter((r) => r.correct < r.needed);
      if (short.length === 0) {
        const done = results.reduce((n, r) => n + r.correct, 0);
        const total = results.reduce((n, r) => n + r.total, 0);
        return { ok: true, detail: `${done}/${total}` };
      }
      const lines = [];
      for (const r of short) {
        const prefix = results.length > 1 ? `${r.id} ` : '';
        for (const w of r.wrong) {
          const key = w.accepted[0];
          lines.push(`${prefix}${w.block} (you: ${w.given}, key: ${key})`);
        }
      }
      const score = short
        .map((r) => `${r.correct}/${r.total}, need ${r.needed}`)
        .join('; ');
      return {
        ok: false,
        detail: lines.length > 0 ? `${names(lines)}; ${score}` : score,
        hint:
          'reread those blocks: what did the agent do there, ' +
          'and with which tool?',
      };
    },
  },
];
