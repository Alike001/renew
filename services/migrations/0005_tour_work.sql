-- The tour's setup (fund, then subscribe) runs one step per poll; this is the lock for a running step.
ALTER TABLE tours ADD COLUMN work_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tours ADD COLUMN last_error TEXT;
