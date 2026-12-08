-- Renew services schema (Cloudflare D1 / SQLite).
-- Chain data is a cache of on-chain events; the contract is always the source of truth.

CREATE TABLE IF NOT EXISTS cursor (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  last_block INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS plans (
  id INTEGER PRIMARY KEY,
  merchant TEXT NOT NULL,
  payout TEXT NOT NULL,
  price TEXT NOT NULL,
  period INTEGER NOT NULL,
  grace INTEGER NOT NULL,
  metadata TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  tx_hash TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS plans_merchant ON plans (merchant);

CREATE TABLE IF NOT EXISTS subscriptions (
  id INTEGER PRIMARY KEY,
  plan_id INTEGER NOT NULL,
  merchant TEXT NOT NULL,
  subscriber TEXT NOT NULL,
  price TEXT NOT NULL,
  period INTEGER NOT NULL,
  grace INTEGER NOT NULL,
  max_periods INTEGER NOT NULL,
  start_at INTEGER NOT NULL,
  paid_through INTEGER NOT NULL DEFAULT 0,
  cancelled INTEGER NOT NULL DEFAULT 0,
  cancelled_at INTEGER,
  cancelled_by TEXT,
  ended_by_merchant INTEGER NOT NULL DEFAULT 0,
  tx_hash TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS subs_subscriber ON subscriptions (subscriber);
CREATE INDEX IF NOT EXISTS subs_merchant ON subscriptions (merchant);
CREATE INDEX IF NOT EXISTS subs_plan ON subscriptions (plan_id);

-- Every Renew event, decoded. (block, log_index) is unique on chain.
CREATE TABLE IF NOT EXISTS events (
  block INTEGER NOT NULL,
  log_index INTEGER NOT NULL,
  tx_hash TEXT NOT NULL,
  ts INTEGER NOT NULL,
  name TEXT NOT NULL,
  sub_id INTEGER,
  plan_id INTEGER,
  period_index INTEGER,
  subscriber TEXT,
  merchant TEXT,
  amount TEXT,
  fee TEXT,
  reason TEXT,
  data TEXT NOT NULL,
  reacted INTEGER NOT NULL DEFAULT 0,   -- webhooks + notices queued
  PRIMARY KEY (block, log_index)
);
CREATE INDEX IF NOT EXISTS events_unreacted ON events (reacted, block);
CREATE INDEX IF NOT EXISTS events_sub ON events (sub_id, block);
CREATE INDEX IF NOT EXISTS events_merchant ON events (merchant, block);
CREATE INDEX IF NOT EXISTS events_subscriber ON events (subscriber, block);

-- AgentAccounts created through the factory.
CREATE TABLE IF NOT EXISTS agent_accounts (
  account TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  agent TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  tx_hash TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS agent_accounts_owner ON agent_accounts (owner);

-- Billing assistant bookkeeping: one row per (subscription, period) it has tried.
CREATE TABLE IF NOT EXISTS attempts (
  sub_id INTEGER NOT NULL,
  period_index INTEGER NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0,
  last_at INTEGER NOT NULL,
  last_result TEXT,
  last_tx TEXT,
  PRIMARY KEY (sub_id, period_index)
);

-- In-app inbox (and Telegram copy). One notice per (sub, period, kind) at most.
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  address TEXT NOT NULL,
  audience TEXT NOT NULL,          -- subscriber | merchant
  sub_id INTEGER,
  period_index INTEGER,
  kind TEXT NOT NULL,
  lang TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  facts TEXT NOT NULL,
  written_by TEXT NOT NULL,        -- template | claude
  tx_hash TEXT,
  created_at INTEGER NOT NULL,
  read_at INTEGER,
  telegram_sent INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS notifications_once ON notifications (address, sub_id, period_index, kind);
CREATE INDEX IF NOT EXISTS notifications_addr ON notifications (address, created_at);

CREATE TABLE IF NOT EXISTS profiles (
  address TEXT PRIMARY KEY,
  lang TEXT NOT NULL DEFAULT 'en',
  telegram_chat_id TEXT,
  link_code TEXT,
  link_code_expires INTEGER
);

CREATE TABLE IF NOT EXISTS merchants (
  address TEXT PRIMARY KEY,
  api_key_hash TEXT,
  api_key_hint TEXT,
  webhook_url TEXT,
  webhook_secret TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  merchant TEXT NOT NULL,
  event_key TEXT NOT NULL,          -- "<type>:<block>:<logIndex>" so each event is sent once
  type TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',  -- pending | delivered | failed
  tries INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL,
  last_code INTEGER,
  last_error TEXT,
  created_at INTEGER NOT NULL,
  delivered_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS deliveries_once ON deliveries (merchant, event_key);
CREATE INDEX IF NOT EXISTS deliveries_due ON deliveries (status, next_at);

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT NOT NULL,
  window INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (key, window)
);

-- Anything the relayer sent, for the audit log and the /try tour.
CREATE TABLE IF NOT EXISTS relays (
  tx_hash TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  requester TEXT,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
