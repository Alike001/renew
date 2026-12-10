-- A test inbox for webhooks: a business without a server of its own can point its webhook here and
-- see each delivery arrive, signature included. Only the latest 30 per inbox are kept.
CREATE TABLE IF NOT EXISTS hook_inbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  inbox TEXT NOT NULL,
  at INTEGER NOT NULL,
  type TEXT,
  signature TEXT NOT NULL,
  body TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS hook_inbox_key ON hook_inbox (inbox, id);
