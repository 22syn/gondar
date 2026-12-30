#!/usr/bin/env python3
"""Push the weekly base-scan JSON (scan.py --json-out) to the dashboard's D1.

Tables base_scan, base_scan_series + base_scan_meta are separate from lean_signals: the daily
radar and the weekly base scan are two different methods and never share rows.
The DDL below must stay identical to dashboard/schema.sql on the `stable` branch.

Env: CF_API_TOKEN, CF_ACCOUNT_ID, D1_DATABASE_ID (the same secrets the daily
D1 ingest uses). Idempotent: a re-run for the same scan_date replaces it, and
one that fails midway keeps the rows already stored.

    python push_d1.py out/base_scan_20261205.json [--dry-run]
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

DDL = [
    """CREATE TABLE IF NOT EXISTS base_scan (
  scan_date TEXT NOT NULL,
  ticker TEXT NOT NULL,
  bucket TEXT NOT NULL,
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
)""",
    "CREATE INDEX IF NOT EXISTS idx_base_scan_date ON base_scan(scan_date)",
    """CREATE TABLE IF NOT EXISTS base_scan_series (
  scan_date TEXT NOT NULL,
  ticker TEXT NOT NULL,
  series TEXT NOT NULL,
  PRIMARY KEY (scan_date, ticker)
)""",
    """CREATE TABLE IF NOT EXISTS base_scan_meta (
  scan_date TEXT PRIMARY KEY,
  summary TEXT,
  scanned INTEGER,
  fetched INTEGER,
  missing INTEGER,
  base_near INTEGER,
  ingested_at TEXT
)""",
]

ROW_COLS = [
    "ticker", "bucket", "sector", "score", "close", "pivot", "dist_pct", "base_weeks",
    "base_depth_pct", "touches", "stage", "tight", "dryup", "rs_improving", "rvol",
    "buy_pivot", "stop", "stop_pct", "stop_wide", "deep", "low_liquidity",
    "breakout_vol_ratio", "filters_failed", "notes",
]


def build_statements(payload: dict, ingested_at: str) -> list[tuple[str, list]]:
    """DDL, one upsert per row (D1 caps 100 params/query), then delete what this run did not write.

    Deletes come last so a failed insert leaves the stored day in place. No rows: no delete.
    """
    d = payload["asof"]
    stmts: list[tuple[str, list]] = [(sql, []) for sql in DDL]
    cols = ["scan_date", *ROW_COLS, "ingested_at"]
    marks = ",".join("?" for _ in cols)
    insert = f"INSERT OR REPLACE INTO base_scan ({','.join(cols)}) VALUES ({marks})"
    for r in payload["rows"]:
        stmts.append((insert, [d, *[r.get(c) for c in ROW_COLS], ingested_at]))
    for tk, ser in (payload.get("series") or {}).items():
        stmts.append((
            "INSERT OR REPLACE INTO base_scan_series (scan_date,ticker,series) VALUES (?,?,?)",
            [d, tk, json.dumps(ser, separators=(",", ":"))],
        ))
    cov = payload["coverage"]
    stmts.append((
        "INSERT OR REPLACE INTO base_scan_meta (scan_date,summary,scanned,fetched,missing,base_near,ingested_at) "
        "VALUES (?,?,?,?,?,?,?)",
        [d, json.dumps(payload["summary"], ensure_ascii=False),
         cov["scanned"], cov["fetched"], cov["missing"], cov["base_near"], ingested_at],
    ))
    if payload["rows"]:
        stmts.append(("DELETE FROM base_scan WHERE scan_date = ? AND ingested_at IS NOT ?", [d, ingested_at]))
        # no stamp column here: keep the tickers that base_scan still has for the date
        stmts.append((
            "DELETE FROM base_scan_series WHERE scan_date = ? "
            "AND ticker NOT IN (SELECT ticker FROM base_scan WHERE scan_date = ?)",
            [d, d],
        ))
    return stmts


def run(sql: str, params: list, account: str, db: str, token: str) -> None:
    url = f"https://api.cloudflare.com/client/v4/accounts/{account}/d1/database/{db}/query"
    req = urllib.request.Request(
        url,
        data=json.dumps({"sql": sql, "params": params}).encode(),
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        body = json.loads(resp.read())
    if not body.get("success"):
        raise RuntimeError(f"D1 error: {body.get('errors')}")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("json_file")
    ap.add_argument("--dry-run", action="store_true", help="Build the statements, send nothing")
    args = ap.parse_args()

    payload = json.loads(Path(args.json_file).read_text(encoding="utf-8"))
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    stmts = build_statements(payload, stamp)
    if args.dry_run:
        print(f"dry-run: {len(stmts)} statements for {payload['asof']} ({len(payload['rows'])} rows)")
        return 0

    missing = [k for k in ("CF_API_TOKEN", "CF_ACCOUNT_ID", "D1_DATABASE_ID") if not os.environ.get(k)]
    if missing:
        print(f"missing env: {', '.join(missing)}", file=sys.stderr)
        return 2
    account, db, token = os.environ["CF_ACCOUNT_ID"], os.environ["D1_DATABASE_ID"], os.environ["CF_API_TOKEN"]
    for sql, params in stmts:
        run(sql, params, account, db, token)
    print(f"pushed {len(payload['rows'])} rows for {payload['asof']} to D1")
    return 0


if __name__ == "__main__":
    sys.exit(main())
