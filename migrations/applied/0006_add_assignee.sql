-- The one person responsible for an issue, or nobody (SH-009). NULL means
-- nobody; names are stored normalised (docs/specs/assignee.md), so the
-- column needs no CHECK of its own. No index: the filter is a plain WHERE
-- on a small table (indexes are SH-016).

ALTER TABLE issues ADD COLUMN assignee TEXT;
