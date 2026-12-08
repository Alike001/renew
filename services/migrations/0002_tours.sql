-- Wallet-free tour on /try: one throwaway testnet wallet per visitor, driven by the server.
CREATE TABLE IF NOT EXISTS tours (
  id TEXT PRIMARY KEY,
  pk TEXT NOT NULL,              -- throwaway testnet key, never returned by the API
  address TEXT NOT NULL,
  sub_id INTEGER,
  ip TEXT,
  nudged_period INTEGER NOT NULL DEFAULT -1,
  steps TEXT NOT NULL DEFAULT '[]', -- JSON [{step, txHash, at, ok, note}]
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS tours_created ON tours (created_at);
