CREATE TABLE IF NOT EXISTS lean_signals (
  scan_date   TEXT NOT NULL,
  ticker      TEXT NOT NULL,
  region      TEXT,
  sector      TEXT,
  signal      TEXT NOT NULL,
  signals       TEXT,
  signal_count  INTEGER,
  rvol        REAL,
  ath_pct     REAL,
  day_pct     REAL,
  stage2      INTEGER,
  dist_pivot  REAL,
  score       INTEGER,
  price       REAL,
  rs          INTEGER,
  ingested_at TEXT,
  PRIMARY KEY (scan_date, ticker)
);
CREATE INDEX IF NOT EXISTS idx_lean_date  ON lean_signals(scan_date);
CREATE INDEX IF NOT EXISTS idx_lean_score ON lean_signals(score);
-- Cross-day ticker lookup (/api/ticker). See migrations/0003_add_ticker_index.sql.
CREATE INDEX IF NOT EXISTS idx_lean_ticker ON lean_signals(ticker);

-- Weekly base-before-breakout scan (Weinstein / Minervini / O'Neil). A separate
-- method from the daily lean_signals: own tables, own tab, never merged.
-- Written by scripts/base-scan/push_d1.py (weekly-base-scan workflow, Saturday
-- 20:00 Israel). The DDL there must stay identical to this.
CREATE TABLE IF NOT EXISTS base_scan (
  scan_date TEXT NOT NULL,
  ticker TEXT NOT NULL,
  bucket TEXT NOT NULL,            -- near | partial | breakout
  sector TEXT,
  score REAL,
  close REAL,
  pivot REAL,
  dist_pct REAL,
  base_weeks INTEGER,
  base_depth_pct REAL,
  touches INTEGER,
  stage TEXT,
  tight INTEGER,
  dryup INTEGER,
  rs_improving INTEGER,
  rvol REAL,
  buy_pivot REAL,
  stop REAL,
  stop_pct REAL,
  stop_wide INTEGER,
  deep INTEGER,
  low_liquidity INTEGER,
  breakout_vol_ratio REAL,
  filters_failed TEXT,
  notes TEXT,
  ingested_at TEXT,
  PRIMARY KEY (scan_date, ticker)
);
CREATE INDEX IF NOT EXISTS idx_base_scan_date ON base_scan(scan_date);
CREATE TABLE IF NOT EXISTS base_scan_meta (
  scan_date TEXT PRIMARY KEY,
  summary TEXT,                    -- JSON array of Hebrew summary lines
  scanned INTEGER,
  fetched INTEGER,
  missing INTEGER,
  base_near INTEGER,
  ingested_at TEXT
);

CREATE TABLE IF NOT EXISTS base_scan_series (
  scan_date TEXT NOT NULL,
  ticker TEXT NOT NULL,
  series TEXT NOT NULL,
  PRIMARY KEY (scan_date, ticker)
);

-- Daily candles per signal ticker for the side-panel chart. Display only.
CREATE TABLE IF NOT EXISTS signal_series (
  ticker TEXT PRIMARY KEY,
  last_date TEXT NOT NULL,
  series TEXT NOT NULL
);

-- Current TradingView watchlists, one row (id pinned to 1) holding tv-state.json.
-- Written by scripts/push_tv_state_d1.py (tv-sync workflow on main) after every
-- sync; served by /api/watchlist. The DDL there must stay identical to this.
CREATE TABLE IF NOT EXISTS tv_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  payload TEXT NOT NULL,
  ingested_at TEXT
);

-- Ticker → sub-sector, replaced by every scan. Display only; applies to every date.
CREATE TABLE IF NOT EXISTS ticker_meta (
  ticker TEXT PRIMARY KEY,
  sub_sector TEXT NOT NULL
);
