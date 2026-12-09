-- Starter balance: a new wallet gets a little tUSD8 once, so anyone can subscribe without a faucet.
CREATE TABLE IF NOT EXISTS starters (
  address TEXT PRIMARY KEY,
  ip TEXT,
  tx_hash TEXT,
  amount TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS starters_ip_at ON starters (ip, at);
CREATE INDEX IF NOT EXISTS starters_at ON starters (at);
