-- Next transaction nonce per sending wallet. Aevum's RPC nodes can lag, so the "pending" count one
-- of them reports is not enough to keep two quick sends from taking the same nonce.
CREATE TABLE IF NOT EXISTS nonces (
  address TEXT PRIMARY KEY,
  next INTEGER NOT NULL,
  at INTEGER NOT NULL
);
