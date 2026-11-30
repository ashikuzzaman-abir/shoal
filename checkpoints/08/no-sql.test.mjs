import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cliReachesHttp, findSql, importsOf, looksLikeSql, scan } from './no-sql.mjs';

const kinds = (source) => findSql(source).map((h) => `${h.line}:${h.kind}`);

describe('looksLikeSql', () => {
  it('knows the statements and fragments Shoal writes', () => {
    for (const sql of [
      'SELECT * FROM issues WHERE id = ?',
      'SELECT id FROM labels WHERE name = ?',
      'SELECT COUNT(*) AS n FROM comments',
      'INSERT INTO comments (issue_id, author, body, created_at) ',
      'INSERT OR IGNORE INTO labels (name, created_at) VALUES (?, ?)',
      'UPDATE issues SET updated_at = ? WHERE id = ?',
      'DELETE FROM issues WHERE id = ?',
      'DELETE FROM sqlite_sequence WHERE name IN ',
      'CREATE INDEX comments_issue_id_idx ON comments (issue_id)',
      'PRAGMA foreign_keys = ON',
      'JOIN labels l ON l.id = il.label_id',
      'ORDER BY updated_at DESC, id DESC LIMIT ? OFFSET ?',
      'AND priority = ? ',
      'WHERE il.issue_id IN (${}) ORDER BY l.name',
      "VALUES (?, '', 'open', ?, ?)",
      'GROUP BY issue_id',
    ]) {
      assert.equal(looksLikeSql(sql), true, sql);
    }
  });

  it('leaves the messages and headings of the surfaces alone', () => {
    for (const text of [
      'ID  STATUS       DUE         TITLE',
      'LABEL',
      'ISSUES',
      'No issues match.',
      'refusing to delete without --yes',
      'Select a priority from the list',
      'shoal search <words...> [--status FILTER] [--label NAME]',
      'nothing to change; pass --title, --body, --due, --status or --priority',
      'DELETE',
      'Comments (${})',
      'request body must be a JSON object',
      'issue ${} already has ${} labels',
      'Option \'(--[\\w-]+)\' argument is ambiguous',
    ]) {
      assert.equal(looksLikeSql(text), false, text);
    }
  });
});

describe('scan', () => {
  it('blanks comments and string contents, keeping offsets and lines', () => {
    const source = "const a = 'x'; // prepare(\n/* db.prepare( */ b();\n";
    const { code, strings } = scan(source);
    assert.equal(code.length, source.length);
    assert.equal(code.split('\n').length, source.split('\n').length);
    assert.doesNotMatch(code, /prepare/);
    assert.deepEqual(strings.map((s) => s.text), ['x']);
  });

  it('reads template literals, with code inside ${...}', () => {
    const source = 'const q = `SELECT * FROM t WHERE a IN (${marks.map((m) => "?")})`;';
    const { code, strings } = scan(source);
    const texts = strings.map((s) => s.text).sort();
    assert.deepEqual(texts, ['?', 'SELECT * FROM t WHERE a IN (${})']);
    assert.match(code, /marks\.map/);
  });

  it('nested templates and braces', () => {
    const source = 'x(`a ${y ? `b ${z}` : {}.k} c`); prepare(1);';
    const { code, strings } = scan(source);
    assert.match(code, /prepare\(1\)/);
    assert.deepEqual(strings.map((s) => s.text).sort(), ['a ${} c', 'b ${}']);
  });

  it('does not take a quote inside a regex for a string', () => {
    const source =
      "const m = /^Option '(--[\\w-]+)' argument/.exec(err.message);\n" +
      "db.prepare('SELECT 1');\n";
    assert.deepEqual(kinds(source), ['2:prepare', '2:sql']);
  });

  it('tells division from a regex', () => {
    const source = "const half = total / 2; const r = a / b / c; s = 'x';";
    const { strings } = scan(source);
    assert.deepEqual(strings.map((s) => s.text), ['x']);
  });

  it('handles escapes and CRLF line ends', () => {
    const source = "a('it\\'s');\r\nb(\"say \\\"hi\\\"\");\r\nprepare(x);";
    assert.deepEqual(kinds(source), ['3:prepare']);
    assert.deepEqual(
      scan(source).strings.map((s) => s.text),
      ["it\\'s", 'say \\"hi\\"'],
    );
  });
});

describe('findSql', () => {
  it('finds prepare, exec with a string, and SQL strings, by line', () => {
    const source = [
      "import { x } from '../db.ts';",
      'const row = db',
      "  .prepare('SELECT * FROM issues WHERE id = ?')",
      '  .get(id);',
      "db.exec('DELETE FROM labels');",
      "const AND = 'AND id IN (SELECT il.issue_id FROM issue_labels il ';",
    ].join('\n');
    assert.deepEqual(kinds(source), [
      '3:prepare',
      '3:sql',
      '5:exec',
      '5:sql',
      '6:sql',
    ]);
  });

  it('ignores RegExp exec, comments that mention SQL and plain prose', () => {
    const source = [
      '// Runs SELECT * FROM issues WHERE id = ? through the repository.',
      'const match = /^(\\d+)$/.exec(text);',
      'const dash = PATTERN.exec(err.message);',
      "out('No issues match.');",
      "throw new UsageError('refusing to delete without --yes');",
    ].join('\n');
    assert.deepEqual(findSql(source), []);
  });

  it('counts prepare( however it is spaced or chained', () => {
    assert.deepEqual(kinds('ctx.db\n  .prepare (sql).all();'), ['2:prepare']);
    assert.deepEqual(kinds('const s = prepareIssue(x);'), []);
  });
});

describe('imports and the CLI', () => {
  it('lists import, export-from and dynamic import specifiers', () => {
    const source = [
      "import { a } from '../repo/issues.ts';",
      "import type { B } from './b.ts';",
      "export { c } from '../repo/labels.ts';",
      "const m = await import('../repo/search.ts');",
      "// import { z } from '../commented.ts';",
      "const s = 'from here';",
    ].join('\n');
    assert.deepEqual(importsOf(source), [
      '../repo/issues.ts',
      './b.ts',
      '../repo/labels.ts',
      '../repo/search.ts',
    ]);
  });

  it('flags a CLI that goes through the HTTP app or the network', () => {
    assert.deepEqual(cliReachesHttp("import { issues } from '../repo/issues.ts';"), []);
    assert.deepEqual(cliReachesHttp("import { createApp } from '../app.ts';"), [
      'imports ../app.ts',
    ]);
    assert.deepEqual(cliReachesHttp("import { x } from '../routes/issues.ts';"), [
      'imports ../routes/issues.ts',
    ]);
    assert.deepEqual(cliReachesHttp("import http from 'node:http';"), [
      'imports node:http',
    ]);
    assert.deepEqual(
      cliReachesHttp("\nconst res = await fetch('http://127.0.0.1:3000/api/issues');"),
      ['calls fetch( on line 2'],
    );
  });
});
