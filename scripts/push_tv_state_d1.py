#!/usr/bin/env python3
"""Push results/tv-state.json (written by tv-sync) to the dashboard's D1.

The dashboard's /api/watchlist reads the single-row table tv_state. It used to
fetch the file from raw.githubusercontent.com, which stops working once the repo
is private. The DDL below must stay identical to dashboard/schema.sql on the
`stable` branch.

Env: CF_API_TOKEN, CF_ACCOUNT_ID, D1_DATABASE_ID (the same secrets the daily
D1 ingest uses). Idempotent: every run replaces the one row.

    python scripts/push_tv_state_d1.py results/tv-state.json [--dry-run]
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

DDL = """CREATE TABLE IF NOT EXISTS tv_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  payload TEXT NOT NULL,
  ingested_at TEXT
)"""


def build_statements(state: dict, ingested_at: str) -> list[tuple[str, list]]:
    """DDL, then upsert the single row. Raises if the file is not the expected shape."""
    if not isinstance(state, dict) or not isinstance(state.get("watchlists"), dict):
        raise ValueError("tv-state.json has no 'watchlists' object")
    payload = json.dumps(state, separators=(",", ":"), ensure_ascii=False)
    return [
        (DDL, []),
        ("INSERT OR REPLACE INTO tv_state (id, payload, ingested_at) VALUES (1, ?, ?)", [payload, ingested_at]),
    ]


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

    state = json.loads(Path(args.json_file).read_text(encoding="utf-8"))
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    stmts = build_statements(state, stamp)
    n = sum(len(v) for v in state["watchlists"].values() if isinstance(v, list))
    if args.dry_run:
        print(f"dry-run: {len(stmts)} statements, {len(state['watchlists'])} lists, {n} entries")
        return 0

    missing = [k for k in ("CF_API_TOKEN", "CF_ACCOUNT_ID", "D1_DATABASE_ID") if not os.environ.get(k)]
    if missing:
        print(f"missing env: {', '.join(missing)}", file=sys.stderr)
        return 2
    account, db, token = os.environ["CF_ACCOUNT_ID"], os.environ["D1_DATABASE_ID"], os.environ["CF_API_TOKEN"]
    for sql, params in stmts:
        run(sql, params, account, db, token)
    print(f"pushed tv-state ({len(state['watchlists'])} lists, {n} entries) to D1")
    return 0


if __name__ == "__main__":
    sys.exit(main())
