-- Full-text search over issue titles and bodies (SH-007). issues_fts is an
-- FTS5 table that reads its text from issues (external content), so the
-- text is stored once. The triggers keep the index in step with every
-- write to issues, whichever code makes it; the last statement indexes the
-- issues that exist already.

CREATE VIRTUAL TABLE issues_fts USING fts5(
  title,
  body,
  content = 'issues',
  content_rowid = 'id'
);

CREATE TRIGGER issues_fts_insert AFTER INSERT ON issues BEGIN
  INSERT INTO issues_fts (rowid, title, body)
    VALUES (new.id, new.title, new.body);
END;

CREATE TRIGGER issues_fts_delete AFTER DELETE ON issues BEGIN
  INSERT INTO issues_fts (issues_fts, rowid, title, body)
    VALUES ('delete', old.id, old.title, old.body);
END;

CREATE TRIGGER issues_fts_update AFTER UPDATE OF title, body ON issues BEGIN
  INSERT INTO issues_fts (issues_fts, rowid, title, body)
    VALUES ('delete', old.id, old.title, old.body);
  INSERT INTO issues_fts (rowid, title, body)
    VALUES (new.id, new.title, new.body);
END;

INSERT INTO issues_fts (issues_fts) VALUES ('rebuild');
