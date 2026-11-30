-- One row per reminder written to the outbox (SH-010): the issue and the
-- day it was reminded for. The primary key is what makes a second run on
-- the same day send nothing. Rows go with their issue.

CREATE TABLE reminders_sent (
  issue_id INTEGER NOT NULL REFERENCES issues (id) ON DELETE CASCADE,
  day      TEXT NOT NULL,
  sent_at  TEXT NOT NULL,
  PRIMARY KEY (issue_id, day)
);
