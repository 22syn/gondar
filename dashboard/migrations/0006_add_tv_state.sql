-- Current TradingView watchlists (see tv_state in schema.sql). Self-applied by
-- scripts/push_tv_state_d1.py, which runs the same CREATE TABLE IF NOT EXISTS
-- before every write — the D1 lives on a Cloudflare account only CI holds
-- credentials for, so a migration file alone would never run. Kept as the record.
CREATE TABLE IF NOT EXISTS tv_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  payload TEXT NOT NULL,
  ingested_at TEXT
);
