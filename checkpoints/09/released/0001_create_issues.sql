CREATE TABLE issues (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL DEFAULT '',
  status     TEXT NOT NULL DEFAULT 'open'
             CHECK (status IN ('open', 'in_progress', 'closed')),
  due_date   TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  closed_at  TEXT
);

CREATE INDEX issues_status_idx ON issues (status);
