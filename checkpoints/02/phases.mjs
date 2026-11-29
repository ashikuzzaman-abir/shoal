// Pure logic for checkpoint 02: reading the key, the transcript markers and
// the reader's worksheet, and comparing them. No file or process access, so
// phases.test.mjs can test every rule with small inline fixtures.

export const LABELS = ['Plan', 'Explore', 'Edit', 'Verify', 'Steer'];

// A UTF-8 byte-order mark, written without a literal character.
const BOM_PATTERN = new RegExp('^' + String.fromCharCode(0xfeff));

const MARKER = /^=== (B\d{2,3}) ===$/;
const BLOCK_ID = /^B\d{2,3}$/;
const ROW = /^\s*(?:[-*]\s+)?(B\d{2,3})\s*:\s*(.*?)\s*$/;
const HEADING = /^##\s+(\S+)\s*$/;

// Lines of a text file, tolerant of a BOM and of CRLF line endings.
function linesOf(text) {
  return text
    .replace(BOM_PATTERN, '')
    .split('\n')
    .map((line) => line.replace(/\r$/, ''));
}

// Ids of the marker lines, in file order.
export function blockIds(text) {
  const ids = [];
  for (const line of linesOf(text)) {
    const match = MARKER.exec(line);
    if (match) ids.push(match[1]);
  }
  return ids;
}

// True while the file is still the author's placeholder.
export function isPlaceholderTranscript(text) {
  return text.includes('[AUTHOR:') || blockIds(text).length === 0;
}

// Validates a parsed key.json and returns it. Throws with a message that
// names the problem.
export function parseKey(json) {
  if (json === null || typeof json !== 'object' || Array.isArray(json)) {
    throw new Error('the key must be a JSON object');
  }
  if (json.version !== 1) throw new Error('key version must be 1');
  if (json.status !== 'placeholder' && json.status !== 'ready') {
    throw new Error('key status must be "placeholder" or "ready"');
  }
  const labels = json.labels;
  const labelsOk =
    Array.isArray(labels) &&
    labels.length > 0 &&
    labels.every((l) => LABELS.includes(l)) &&
    new Set(labels).size === labels.length;
  if (!labelsOk) {
    throw new Error(`labels must be a non-empty list of: ${LABELS.join(', ')}`);
  }
  const ratio = json.pass_ratio;
  if (typeof ratio !== 'number' || !(ratio > 0 && ratio <= 1)) {
    throw new Error('pass_ratio must be a number above 0 and at most 1');
  }
  if (!Array.isArray(json.transcripts) || json.transcripts.length === 0) {
    throw new Error('transcripts must be a non-empty list');
  }
  const seen = new Set();
  for (const t of json.transcripts) {
    if (t === null || typeof t !== 'object') {
      throw new Error('each transcript entry must be an object');
    }
    if (typeof t.id !== 'string' || t.id === '' || /\s/.test(t.id)) {
      throw new Error('each transcript needs an id without spaces');
    }
    if (seen.has(t.id)) throw new Error(`duplicate transcript id: ${t.id}`);
    seen.add(t.id);
    if (typeof t.file !== 'string' || t.file === '') {
      throw new Error(`transcript ${t.id} needs a file`);
    }
    if (t.blocks === null || typeof t.blocks !== 'object') {
      throw new Error(`transcript ${t.id} needs a blocks object`);
    }
    for (const [block, accepted] of Object.entries(t.blocks)) {
      if (!BLOCK_ID.test(block)) {
        throw new Error(`bad block id in ${t.id}: ${block}`);
      }
      if (!Array.isArray(accepted) || accepted.length === 0) {
        throw new Error(`${t.id} ${block} needs at least one accepted label`);
      }
      for (const label of accepted) {
        if (!labels.includes(label)) {
          throw new Error(`${t.id} ${block} has an unknown label: ${label}`);
        }
      }
    }
  }
  if (json.status === 'ready') {
    const empty = json.transcripts.some(
      (t) => Object.keys(t.blocks).length === 0,
    );
    if (empty) throw new Error('a ready key needs blocks for every transcript');
  }
  return json;
}

// The label a worksheet value names: its first word, punctuation dropped.
function firstWord(value) {
  const word = value.split(/\s+/)[0] ?? '';
  return word.replace(/[.,;:!?)\]]+$/, '');
}

// Reads the reader's worksheet. Rows before any "## id" heading go under
// the section named '' (compare() maps it to the key's only transcript).
export function parseWorksheet(text) {
  const sections = { '': {} };
  const duplicates = [];
  let current = '';
  for (const line of linesOf(text)) {
    const heading = HEADING.exec(line);
    if (heading) {
      current = heading[1];
      sections[current] ??= {};
      continue;
    }
    const row = ROW.exec(line);
    if (!row) continue;
    const [, block, value] = row;
    const section = sections[current];
    if (Object.hasOwn(section, block)) {
      duplicates.push({ transcript: current, block });
      continue;
    }
    section[block] = firstWord(value);
  }
  if (Object.keys(sections['']).length === 0) delete sections[''];
  return { sections, duplicates };
}

function canonical(key, value) {
  return key.labels.find((l) => l.toLowerCase() === value.toLowerCase());
}

// The worksheet section that belongs to a key transcript, and the name it
// was filed under. The heading is matched ignoring case, so "## Session"
// finds the key's "session". With a single-transcript key, rows before any
// heading count, and so does the only named section whatever it is called:
// the reader cannot be wrong about which transcript they labelled.
function sectionFor(sections, id, single) {
  const names = Object.keys(sections);
  const same = names.find((n) => n !== '' && n.toLowerCase() === id.toLowerCase());
  if (same !== undefined) return { name: same, section: sections[same] };
  if (!single) return { name: id, section: {} };
  if (sections[''] !== undefined) return { name: '', section: sections[''] };
  const named = names.filter((n) => n !== '');
  if (named.length === 1) return { name: named[0], section: sections[named[0]] };
  return { name: '', section: {} };
}

// Compares the worksheet with the key, one result per key transcript.
export function compare(key, worksheet) {
  const single = key.transcripts.length === 1;
  const out = [];
  for (const t of key.transcripts) {
    const { name, section } = sectionFor(worksheet.sections, t.id, single);
    const ids = Object.keys(t.blocks);
    const result = {
      id: t.id,
      total: ids.length,
      correct: 0,
      needed: Math.ceil(ids.length * key.pass_ratio - 1e-9),
      missing: [],
      invalid: [],
      unknown: [],
      duplicates: worksheet.duplicates
        .filter((d) => d.transcript === name)
        .map((d) => d.block),
      wrong: [],
    };
    for (const block of ids) {
      const value = section[block];
      if (value === undefined || value === '') {
        result.missing.push(block);
        continue;
      }
      const label = canonical(key, value);
      if (label === undefined) {
        result.invalid.push({ block, value });
      } else if (t.blocks[block].includes(label)) {
        result.correct += 1;
      } else {
        result.wrong.push({ block, given: label, accepted: t.blocks[block] });
      }
    }
    result.unknown = Object.keys(section).filter((b) => !(b in t.blocks));
    out.push(result);
  }
  return out;
}
