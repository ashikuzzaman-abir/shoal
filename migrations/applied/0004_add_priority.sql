ALTER TABLE issues ADD COLUMN priority TEXT NOT NULL DEFAULT 'normal'
  CHECK (priority IN ('low', 'normal', 'high', 'urgent'));

DROP INDEX issues_status_idx;

CREATE INDEX issues_status_priority_idx ON issues (status, priority);
