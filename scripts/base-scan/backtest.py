"""Walk-forward backtest of the weekly base scanner.

For every Friday in the past, rerun analyze_ticker on data sliced to that
Friday (so it sees only what the scan would have seen), then measure what
happened afterwards. Reads the price cache that scan.py already filled.

Outputs (in out/): backtest_events.csv (one row per signal) and a printed summary.

Limits, stated in the summary too: the universe is today's watchlist
(survivorship bias), prices are Yahoo adjusted closes, no costs or slippage.
"""
from __future__ import annotations

import argparse
import pickle
import sys
from multiprocessing import Pool

import numpy as np
import pandas as pd

import scan

HORIZONS = (20, 65, 130)         # trading days: ~1, 3, 6 months
TRIGGER_WINDOW = 65              # days allowed for the price to cross the pivot
HOLD_AFTER_TRIGGER = 65          # days held after entry at the pivot
COOLDOWN_WEEKS = 13              # one signal per ticker per quarter (no overlap)

_BENCH: dict[str, pd.DataFrame] = {}


def load_cache() -> dict[str, pd.DataFrame]:
    out = {}
    for p in sorted(scan.CACHE_DIR.glob("*.pkl")):
        with open(p, "rb") as fh:
            df = pickle.load(fh)
        if df is not None and not df.empty:
            df.index = scan.naive_index(df.index)
            out[p.stem] = df
    return out


def _bench_for(ticker: str) -> pd.DataFrame | None:
    return scan.pick_bench(ticker, _BENCH)


def _fwd(close: pd.Series, i: int, n: int) -> float:
    return float(close.iloc[i + n] / close.iloc[i] - 1) if i + n < len(close) else float("nan")


def outcomes(df: pd.DataFrame, asof: pd.Timestamp, hit: scan.Hit, bench: pd.DataFrame | None) -> dict:
    close, high, low, opn = df["Close"], df["High"], df["Low"], df["Open"]
    i = int(df.index.searchsorted(asof, side="right")) - 1
    out: dict = {}
    bclose = bench["Close"].reindex(df.index, method="ffill") if bench is not None else None
    for n in HORIZONS:
        r = _fwd(close, i, n)
        b = _fwd(bclose, i, n) if bclose is not None else float("nan")
        out[f"ret_{n}"] = r
        out[f"exc_{n}"] = r - b if np.isfinite(r) and np.isfinite(b) else float("nan")

    # Trade rule: buy when price first trades through the pivot, stop at the
    # scanner's stop, otherwise hold HOLD_AFTER_TRIGGER days.
    out.update(triggered=np.nan, trade_ret=np.nan, trade_exc=np.nan, trade_r=np.nan, stopped=np.nan)
    if hit.bucket == "breakout":
        entry_i, entry_px = i, float(close.iloc[i])   # already through: buy at the signal close
    else:
        entry_i, entry_px = None, float(hit.ceiling)
        end = min(i + TRIGGER_WINDOW, len(df) - 1)
        for j in range(i + 1, end + 1):
            if high.iloc[j] >= hit.ceiling:
                entry_i = j
                entry_px = max(float(opn.iloc[j]), float(hit.ceiling))
                break
        if entry_i is None:
            out["triggered"] = 0.0 if i + TRIGGER_WINDOW < len(df) else np.nan
            return out
    out["triggered"] = 1.0
    stop = float(hit.stop)
    last = entry_i + HOLD_AFTER_TRIGGER
    if last >= len(df):
        return out  # not enough future to judge the trade yet
    exit_px, stopped = float(close.iloc[last]), 0.0
    for j in range(entry_i + (1 if hit.bucket != "breakout" else 1), last + 1):
        if low.iloc[j] <= stop:
            exit_px = min(stop, float(opn.iloc[j]))   # gap below the stop fills at the open
            stopped = 1.0
            break
    ret = exit_px / entry_px - 1
    risk = (entry_px - stop) / entry_px
    out["trade_ret"] = ret
    out["stopped"] = stopped
    out["trade_r"] = ret / risk if risk > 0 else np.nan
    if bclose is not None and np.isfinite(bclose.iloc[entry_i]) and bclose.iloc[entry_i] > 0:
        j = min(last, len(bclose) - 1)
        out["trade_exc"] = ret - float(bclose.iloc[j] / bclose.iloc[entry_i] - 1)
    return out


def run_ticker(args: tuple[str, pd.DataFrame, list[pd.Timestamp], pd.DataFrame | None]) -> list[dict]:
    ticker, df, asofs, bench = args
    rows: list[dict] = []
    blocked_until = pd.Timestamp.min
    for asof in asofs:
        if asof < blocked_until:
            continue
        try:
            hit = scan.analyze_ticker(ticker, df, asof, [], "", bench)
        except Exception:
            continue
        if not hit:
            continue
        failed = len(hit.filters_failed)
        if hit.bucket == "near":
            kind = "near" if failed == 0 else ("partial" if failed == 1 else None)
        else:
            kind = "breakout"
        if kind is None:
            continue
        row = {
            "ticker": ticker, "asof": asof.date().isoformat(), "bucket": kind, "score": hit.score,
            "dist_pct": hit.pct_from_pivot * 100, "base_weeks": hit.base_weeks,
            "depth_pct": hit.base_depth * 100, "stage": hit.stage_name, "touches": hit.touches,
            "tight": int(bool(hit.contraction.get("tight"))), "dryup": int(bool(hit.contraction.get("dryup"))),
            "rs_ok": int(bool(hit.rs.get("rs_improving"))), "rs10": hit.rs.get("rs_10w"), "rs_slope": hit.rs.get("rs_slope"), "stop_wide": int(hit.stop_wide),
            "bov": hit.breakout_vol_ratio,
        }
        row.update(outcomes(df, asof, hit, bench))
        rows.append(row)
        blocked_until = asof + pd.Timedelta(weeks=COOLDOWN_WEEKS)
    return rows


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--start", default="2020-01-03")
    ap.add_argument("--step", type=int, default=1, help="every N weeks")
    ap.add_argument("--limit", type=int, default=0, help="only first N tickers (timing test)")
    ap.add_argument("--workers", type=int, default=6)
    a = ap.parse_args()

    data = load_cache()
    for b in (scan.BENCH_US, scan.BENCH_TASE):
        if b in data:
            _BENCH[b] = data[b]
    tickers = [t for t in data if t not in _BENCH and not scan.is_index(t)]
    if a.limit:
        tickers = tickers[: a.limit]
    last = max(df.index.max() for df in data.values())
    asofs = list(pd.date_range(a.start, last, freq=f"{a.step}W-FRI"))
    print(f"{len(tickers)} tickers, {len(asofs)} Fridays, data to {last.date()}", flush=True)

    jobs = [(t, data[t], asofs, _bench_for(t)) for t in tickers]
    rows: list[dict] = []
    with Pool(a.workers) as pool:
        for k, r in enumerate(pool.imap_unordered(run_ticker, jobs), 1):
            rows += r
            if k % 50 == 0:
                print(f"  {k}/{len(jobs)} tickers, {len(rows)} signals", flush=True)
    out = pd.DataFrame(rows)
    scan.OUT_DIR.mkdir(exist_ok=True)
    path = scan.OUT_DIR / "backtest_events.csv"
    out.to_csv(path, index=False)
    print(f"wrote {path} ({len(out)} signals)", flush=True)


if __name__ == "__main__":
    sys.exit(main())
