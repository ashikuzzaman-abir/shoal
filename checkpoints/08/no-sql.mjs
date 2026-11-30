// Pure logic for checkpoint 08's "no SQL" checks. It reads TypeScript
// source as text, with no parser and no dependency, and finds three kinds
// of database code:
//
//   prepare   a call to prepare(...)
//   exec      a call to exec(...) whose first argument is a string literal
//             (so RegExp's exec, as in /x/.exec(text), is not counted)
//   sql       a string or template literal that reads as SQL
//
// Comments are ignored, and so is everything inside a string or a regular
// expression literal except for the "sql" test, so a comment that says
// SELECT is fine and a regex that contains a quote cannot confuse it.
// Shoal's SQL is written with upper-case keywords and lower-case names, so
// the SQL test is case-sensitive; "Select" or "from" in a message is prose.

// After one of these characters (or a keyword below), a slash starts a
// regular expression; anywhere else it divides.
const REGEX_BEFORE = new Set([...'(,=:[!&|?{};+-*%<>~^']);
const REGEX_AFTER_WORDS = new Set([
  'return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete',
  'void', 'throw', 'yield', 'await',
]);

// Patterns only SQL matches in Shoal's code. Each one needs two keywords,
// or a keyword and a name or placeholder, so prose rarely trips it.
export const SQL_PATTERNS = [
  /\bSELECT\s+(\*|DISTINCT\b|COUNT\s*\(|1\b|[a-z_]+(\.[a-z_*]+)?\b)/,
  /\bINSERT\s+(OR\s+[A-Z]+\s+)?INTO\b/,
  /\bUPDATE\s+[a-z_]+\s+SET\b/,
  /\bDELETE\s+FROM\b/,
  /\b(CREATE|DROP)\s+(TABLE|INDEX|VIEW|TRIGGER|VIRTUAL\s+TABLE)\b/,
  /\bALTER\s+TABLE\b/,
  /\bPRAGMA\s+[a-z_]/,
  /\bWHERE\s+[a-z_][\w.]*\s*(=|<|>|!=|\bIN\b|\bIS\b|\bLIKE\b|\bNOT\b|\bMATCH\b)/,
  /\bJOIN\s+[a-z_]\w*(\s+[a-z_]\w*)?\s+ON\b/,
  /\b(ORDER|GROUP)\s+BY\b/,
  /\bLIMIT\s+(\?|\d)/,
  /\bVALUES\s*\(/,
  /[\w)]\s*(=|<>|!=|<=|>=)\s*\?/,
  /\bIN\s*\(\s*(\?|SELECT\b)/,
  /\b(AND|OR)\s+[a-z_][\w.]*\s*(=|<|>|\bIN\b|\bIS\b|\bLIKE\b)/,
];

export function looksLikeSql(text) {
  return SQL_PATTERNS.some((p) => p.test(text));
}

// Splits source into `code`, the same text with comments, string contents
// and regex bodies blanked to spaces (newlines kept, so offsets and line
// numbers still match), and `strings`, every string and template literal
// with the line it starts on and the offset of its opening quote in
// `code`. Code inside a template's ${...} is scanned
// as code; the literal text around it is one string, with ${} in its place.
export function scan(source) {
  const text = source.replace(/\r\n/g, '\n');
  const out = [];
  const strings = [];
  const templates = []; // for each open ${...}: its string and brace depth
  let i = 0;
  let line = 1;
  let depth = 0;
  let last = ''; // the last significant code character ('a' for a word)
  let word = ''; // the word that `last` ends, if any

  const put = (ch) => {
    out.push(ch);
    if (ch === '\n') line += 1;
  };
  const hide = (ch) => put(ch === '\n' ? '\n' : ' ');

  // Copies an escape (backslash and the next character) as blanks.
  function escape() {
    hide(text[i]);
    if (i + 1 < text.length) hide(text[i + 1]);
    const pair = text.slice(i, i + 2);
    i += 2;
    return pair;
  }

  function quoted(quote) {
    const string = { text: '', line, at: out.length };
    put(quote);
    i += 1;
    while (i < text.length && text[i] !== quote && text[i] !== '\n') {
      if (text[i] === '\\') string.text += escape();
      else {
        string.text += text[i];
        hide(text[i]);
        i += 1;
      }
    }
    if (text[i] === quote) {
      put(quote);
      i += 1;
    }
    strings.push(string);
  }

  // Reads template text up to the closing backtick or the next ${.
  function templateText(string) {
    while (i < text.length) {
      const ch = text[i];
      if (ch === '\\') {
        string.text += escape();
      } else if (ch === '`') {
        put('`');
        i += 1;
        strings.push(string);
        last = 'a';
        word = '';
        return;
      } else if (ch === '$' && text[i + 1] === '{') {
        string.text += '${}';
        put('$');
        put('{');
        i += 2;
        templates.push({ string, depth });
        depth = 0;
        last = '{';
        word = '';
        return;
      } else {
        string.text += ch;
        hide(ch);
        i += 1;
      }
    }
    strings.push(string);
  }

  function regex() {
    put('/');
    i += 1;
    let inClass = false;
    while (i < text.length && text[i] !== '\n') {
      const ch = text[i];
      if (ch === '\\') {
        escape();
        continue;
      }
      if (ch === '/' && !inClass) {
        put('/');
        i += 1;
        while (i < text.length && /[a-z]/i.test(text[i])) put(text[i++]);
        break;
      }
      if (ch === '[') inClass = true;
      if (ch === ']') inClass = false;
      hide(ch);
      i += 1;
    }
    last = 'a';
    word = '';
  }

  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];
    if (ch === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') hide(text[i++]);
    } else if (ch === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      const stop = end === -1 ? text.length : end + 2;
      while (i < stop) hide(text[i++]);
    } else if (ch === "'" || ch === '"') {
      quoted(ch);
      last = 'a';
      word = '';
    } else if (ch === '`') {
      const string = { text: '', line, at: out.length };
      put('`');
      i += 1;
      templateText(string);
    } else if (ch === '}' && templates.length > 0 && depth === 0) {
      const open = templates.pop();
      depth = open.depth;
      put('}');
      i += 1;
      templateText(open.string);
    } else if (
      ch === '/' &&
      (last === '' || REGEX_BEFORE.has(last) || REGEX_AFTER_WORDS.has(word))
    ) {
      regex();
    } else {
      if (ch === '{') depth += 1;
      if (ch === '}') depth -= 1;
      put(ch);
      i += 1;
      if (/[\w$]/.test(ch)) {
        word = last === 'a' && /[\w$]/.test(text[i - 2] ?? '') ? word + ch : ch;
        last = 'a';
      } else if (!/\s/.test(ch)) {
        last = ch;
        word = '';
      }
    }
  }
  return { code: out.join(''), strings };
}

function lineAt(text, index) {
  let n = 1;
  for (let k = 0; k < index; k += 1) if (text[k] === '\n') n += 1;
  return n;
}

function shorten(text) {
  const one = text.replace(/\s+/g, ' ').trim();
  return one.length > 50 ? `${one.slice(0, 47)}...` : one;
}

// Every piece of database code in one file's source, in line order:
// [{ line, kind: 'prepare' | 'exec' | 'sql', snippet }].
export function findSql(source) {
  const { code, strings } = scan(source);
  const hits = [];
  for (const m of code.matchAll(/\bprepare\s*\(/g)) {
    hits.push({ line: lineAt(code, m.index), kind: 'prepare', snippet: 'prepare(' });
  }
  for (const m of code.matchAll(/\bexec\s*\(\s*['"`]/g)) {
    hits.push({ line: lineAt(code, m.index), kind: 'exec', snippet: 'exec(' });
  }
  for (const s of strings) {
    if (looksLikeSql(s.text)) {
      hits.push({ line: s.line, kind: 'sql', snippet: shorten(s.text) });
    }
  }
  return hits.sort((a, b) => a.line - b.line);
}

// The module specifiers one file imports or re-exports, in order:
// import ... from '...', export ... from '...', import '...', import('...').
export function importsOf(source) {
  const { code, strings } = scan(source);
  const found = [];
  const re = /\b(?:from|import)\s*\(?\s*['"`]/g;
  for (const m of code.matchAll(re)) {
    const quote = m.index + m[0].length - 1;
    const s = strings.find((x) => x.at === quote);
    if (s) found.push(s.text);
  }
  return found;
}

// What a CLI file must not do to reach the data: go through the HTTP app
// or the network. Returns one reason per problem.
export function cliReachesHttp(source) {
  const problems = [];
  for (const spec of importsOf(source)) {
    if (/(^|\/)(app|server)(\.ts)?$/.test(spec) || /(^|\/)routes\//.test(spec)) {
      problems.push(`imports ${spec}`);
    } else if (/^(node:)?(http|https|net)$/.test(spec)) {
      problems.push(`imports ${spec}`);
    }
  }
  const { code } = scan(source);
  for (const m of code.matchAll(/\bfetch\s*\(/g)) {
    problems.push(`calls fetch( on line ${lineAt(code, m.index)}`);
  }
  return problems;
}
