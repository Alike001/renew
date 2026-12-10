-- When the tour last tried to collect its due period, so a try that didn't land is retried.
ALTER TABLE tours ADD COLUMN nudged_at INTEGER NOT NULL DEFAULT 0;
