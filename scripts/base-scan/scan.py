#!/usr/bin/env python3
"""Weekly scanner: long bases coiled near a breakout (Weinstein/Minervini/VCP).

Reference setup: ENLT.TA, multi-year flat-top base under ~8,266–8,595 agorot
that broke out in mid-2025.

Adapted for the gondar repo. Universe comes from the Smart Volume Radar Google
Sheet (GOOGLE_SHEET_ID, column A = symbol, B = sector, C = status) or from a
local file (--universe). Output: HTML + PDF (+ optional Telegram document).

Usage:
  scripts/base-scan/run.sh                       # full scan, HTML + PDF
  scripts/base-scan/run.sh --send                # ... and send PDF to Telegram
  scripts/base-scan/run.sh --date 2025-06-30     # as-of replay
  scripts/base-scan/run.sh --universe tickers.txt
"""
from __future__ import annotations

import argparse
import base64
import csv
import html
import io
import json
import math
import os
import shutil
import subprocess
import sys
import traceback
import urllib.parse
import urllib.request
import uuid
import warnings
from dataclasses import dataclass, field
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle
import numpy as np
import pandas as pd
import yfinance as yf

warnings.filterwarnings("ignore", category=FutureWarning)

# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------
HERE = Path(__file__).resolve().parent
CACHE_DIR = HERE / "cache"
CHART_DIR = HERE / "charts"
OUT_DIR = HERE / "out"
SHEET_CSV_URL = "https://docs.google.com/spreadsheets/d/{id}/export?format=csv"
DRIVE_CSV_EXPORT_URL = "https://www.googleapis.com/drive/v3/files/{id}/export?mimeType=text/csv"
DRIVE_READ_SCOPE = "https://www.googleapis.com/auth/drive.readonly"
CHROME_CANDIDATES = (
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "google-chrome",
    "google-chrome-stable",
    "chromium",
    "chromium-browser",
)

# ---------------------------------------------------------------------------
# Tunable thresholds
# ---------------------------------------------------------------------------
MIN_BASE_WEEKS = 13              # ~3 months
MAX_BASE_WEEKS = 260             # up to ~5 years (catches ENLT-style bases)
TOUCH_TOLERANCE = 0.03           # highs within 3% count as a ceiling test
MIN_TOUCHES = 2
MIN_TOUCH_SEPARATION_WEEKS = 3
NEAR_PIVOT_PCT = 0.10            # price must be within 10% below the ceiling
BREAKOUT_LOOKBACK_WEEKS = 2      # fresh breakout window
BREAKOUT_EXTEND_MAX = 0.15       # ignore breakouts already extended >15%
BREAKOUT_VOL_MIN = 1.5           # breakout-day volume / 50-day average for a true stage 2A
PRIOR_UPTREND_WEEKS = 26         # closes before the first touch used to measure the run-up
PRIOR_UPTREND_MIN = 0.30         # run-up that earns the tag and score points
NEAR_TIGHT_PCT = 0.05            # this close under the pivot ranks well above the rest
DEPTH_FLAG = 0.35                # flag bases deeper than 35%
DEPTH_MAX = 0.70                 # hard cap (deeper than this is not a base)
MA200_SLOPE_DAYS = 21            # 200-MA slope lookback
MA200_FLAT_TOL = -0.005          # allow a 0.5% dip over 21d and still call it flat
MA40W_SLOPE_WEEKS = 10
MA30W_SLOPE_WEEKS = 10
MA30W_BELOW_TOL = 0.03          # price may sit up to 3% under the 30w MA
MA50_NEAR_PCT = 0.05             # 50-day is "near" 150/200 if within 5%
CONTRACTION_LOOKBACK_WEEKS = 6
CONTRACTION_RATIO = 0.80         # recent weekly range vs earlier in the base
VOLUME_DRYUP_RATIO = 0.85        # recent volume vs base-average volume
RS_WEEKS = 10
STOP_IDEAL = 0.05
STOP_MAX = 0.08
MIN_DAILY_BARS = 200
MAX_STALE_DAYS = 10              # last bar older than this (calendar days): trading stopped, not a holiday
HISTORY_YEARS = 8                # download window (multi-year bases need this)
RVOL_AVG_DAYS = 50
LOW_LIQUIDITY_ADV = 20_000       # flag if 50-day average volume is below this
SPIKE_DROP_MAX = 8               # times we may discard a lone spike high

# Benchmarks for relative strength
# Follow-Through Day (O'Neil): a rally attempt starts on the first up close after a
# correction low; a FTD is a gain of >= FTD_MIN_GAIN on volume above the prior
# session on rally day FTD_MIN_DAY..FTD_MAX_DAY. A new low resets the count.
FTD_LOOKBACK = 120               # sessions searched for the last correction
FTD_CORRECTION_MIN = 0.07        # peak close to trough low, else "no active correction"
FTD_MIN_DAY = 4
FTD_MAX_DAY = 10
FTD_MIN_GAIN = 0.0125

BENCH_US = "SPY"
BENCH_TASE = "^TA125.TA"

# Known non-stock / index symbols to skip
SKIP_YAHOO = {
    "TA125.TA", "TA35.TA", "TA90.TA", "TASME60.TA",
    "TABANKS5.TA", "TAINSURANCEPLUS.TA", "TACONSTRUCTION.TA",
}

# Exchanges we skip (not equities / no Yahoo volume series)
SKIP_EXCHANGES = {"TVC", "FRED", "NYMEX", "ICEEUR", "LSIN"}
US_EXCHANGES = {"NASDAQ", "NYSE", "AMEX", "CBOE"}

# EURONEXT venue is ambiguous on Yahoo; try these if the default .PA fails
EURONEXT_FALLBACKS = (".PA", ".AS", ".BR", ".LS")


# ---------------------------------------------------------------------------
# Symbol mapping (mirrors /workspace/daily_vol/report_short.py)
# ---------------------------------------------------------------------------
def parse_pairs(path: Path) -> list[tuple[str, str]]:
    """Return list of (EXCHANGE, TICKER) from a TradingView export file."""
    if not path.exists():
        return []
    raw = path.read_text().strip()
    if not raw:
        return []
    out = []
    for part in raw.replace("\n", ",").split(","):
        part = part.strip()
        if not part:
            continue
        if ":" in part:
            ex, tk = part.split(":", 1)
            ex, tk = ex.strip().upper(), tk.strip().upper()
        else:
            ex, tk = "UNKNOWN", part.strip().upper()
        if tk:
            out.append((ex, tk))
    return out


def to_yahoo(exchange: str, ticker: str) -> str | None:
    """Map TradingView EXCHANGE:TICKER to a Yahoo Finance symbol, or None to skip."""
    if exchange in SKIP_EXCHANGES:
        return None
    if "!" in ticker:
        return None
    ytk = ticker.replace(".", "-") if ticker.count(".") == 1 and ticker.endswith(("A", "B", "C")) else ticker
    if exchange == "LSE" and ticker.endswith("."):
        ytk = ticker[:-1]
    if exchange in US_EXCHANGES or exchange in {"OTC", "UNKNOWN"}:
        return ytk
    suffix = {
        "TASE": ".TA",
        "LSE": ".L",
        "XETR": ".DE",
        "GETTEX": ".DE",
        "FWB": ".F",
        "SIX": ".SW",
        "MIL": ".MI",
        "OSL": ".OL",
        "TSX": ".TO",
        "TSXV": ".V",
        "TSE": ".T",
        "TWSE": ".TW",
        "KRX": ".KS",
        "BME": ".MC",
        "BMFBOVESPA": ".SA",
        "GPW": ".WA",
        "ATHEX": ".AT",
        "NSE": ".NS",
        "SET": ".BK",
        "EURONEXT": ".PA",
    }.get(exchange)
    if suffix is None:
        return None
    if ytk.endswith(suffix):
        return ytk
    return ytk + suffix


INDEX_SYMBOLS = SKIP_YAHOO | {"TA-35.TA", "TA-125.TA", "TA-90.TA", "TA-25.TA", "TA-BANKS.TA", "TA25.TA", "TA50.TA", "TA75.TA", "TA100.TA"}


def is_index(sym: str) -> bool:
    return sym.startswith("^") or sym.upper() in INDEX_SYMBOLS


def _universe_from_rows(rows: list[tuple[str, str, str]], source: str) -> list[dict]:
    """rows = (symbol_or_EX:TK, sector, status). Dedup, drop indices and disabled."""
    by_sym: dict[str, dict] = {}
    skipped = 0
    for raw, sector, status in rows:
        raw = raw.strip().upper()
        if not raw or status.strip().lower() == "disabled":
            skipped += 1
            continue
        if ":" in raw:
            ex, tk = raw.split(":", 1)
            sym = to_yahoo(ex.strip(), tk.strip())
            tv = raw
        else:
            sym, tv = raw, raw
        if not sym or is_index(sym):
            skipped += 1
            continue
        rec = by_sym.setdefault(sym, {"ticker": sym, "lists": [], "tv": tv})
        label = sector.strip() or "Other"
        if label not in rec["lists"]:
            rec["lists"].append(label)
    ordered = list(by_sym.values())
    print(f"universe source={source} unique={len(ordered)} skipped_non_equity_or_disabled={skipped}", flush=True)
    return ordered


def fetch_sheet_csv(sheet_id: str) -> str:
    """CSV of the sheet's first tab; private via a service account when credentials are set."""
    quoted = urllib.parse.quote(sheet_id, safe="")
    raw = os.environ.get("GOOGLE_SHEETS_CREDENTIALS_JSON", "").strip()
    path = os.environ.get("GOOGLE_SHEETS_CREDENTIALS", "").strip()
    if not raw and path:
        raw = Path(path).read_text(encoding="utf-8")
    if not raw:
        with urllib.request.urlopen(SHEET_CSV_URL.format(id=quoted), timeout=60) as resp:
            return resp.read().decode("utf-8")

    from google.auth.transport.requests import AuthorizedSession
    from google.oauth2 import service_account

    try:
        info = json.loads(raw)
    except ValueError:
        # The parser's own message can quote the input, which is a private key.
        raise SystemExit("Google service-account credentials could not be parsed") from None
    credentials = service_account.Credentials.from_service_account_info(info, scopes=[DRIVE_READ_SCOPE])
    resp = AuthorizedSession(credentials).get(DRIVE_CSV_EXPORT_URL.format(id=quoted), timeout=60)
    resp.raise_for_status()
    return resp.content.decode("utf-8")


def load_universe(universe_file: str | None) -> list[dict]:
    """Universe from a local file (one symbol per line/comma) or the radar Google Sheet."""
    if universe_file:
        raw = Path(universe_file).read_text(encoding="utf-8")
        rows = [(t, "", "") for t in raw.replace("\n", ",").split(",") if t.strip()]
        return _universe_from_rows(rows, universe_file)
    sheet_id = os.environ.get("GOOGLE_SHEET_ID", "").strip()
    if not sheet_id:
        raise SystemExit("GOOGLE_SHEET_ID is not set and no --universe file was given")
    text = fetch_sheet_csv(sheet_id)
    reader = list(csv.reader(io.StringIO(text)))
    if reader and "symbol" in (reader[0][0] if reader[0] else "").lower():
        reader = reader[1:]
    rows = [
        (r[0], r[1] if len(r) > 1 else "", r[2] if len(r) > 2 else "")
        for r in reader
        if r and r[0].strip()
    ]
    return _universe_from_rows(rows, "google-sheet")


def lists_he(names: list[str]) -> str:
    return ", ".join(names)


def venue_he(ticker: str) -> str:
    if ticker.endswith(".TA"):
        return "ת״א"
    if ticker.endswith(".L"):
        return "לונדון"
    if ticker.endswith((".DE", ".F")):
        return "גרמניה"
    if ticker.endswith(".PA"):
        return "פריז"
    if ticker.endswith(".AS"):
        return "אמסטרדם"
    if ticker.endswith(".SW"):
        return "שווייץ"
    if ticker.endswith(".MI"):
        return "מילאנו"
    if ticker.endswith(".OL"):
        return "אוסלו"
    if ticker.endswith(".TO") or ticker.endswith(".V"):
        return "קנדה"
    if ticker.endswith(".T"):
        return "טוקיו"
    if ticker.endswith(".TW"):
        return "טייוואן"
    if ticker.endswith(".SA"):
        return "ברזיל"
    if ticker.endswith(".MC"):
        return "מדריד"
    return "ארה״ב"


# ---------------------------------------------------------------------------
# Prices / dates
# ---------------------------------------------------------------------------
def naive_index(idx) -> pd.DatetimeIndex:
    """Keep the exchange-local calendar date; do not convert to US time."""
    idx = pd.to_datetime(idx)
    if getattr(idx, "tz", None) is not None:
        idx = pd.to_datetime([ts.date() for ts in idx])
    return pd.DatetimeIndex(idx)


def slice_asof(df: pd.DataFrame, asof: pd.Timestamp, drop_partial: bool = True) -> pd.DataFrame:
    if df is None or df.empty:
        return df
    out = df.loc[df.index <= asof].copy()
    if out.empty:
        return out
    if drop_partial and len(out) >= 22:
        med = float(out["Volume"].iloc[-21:-1].median())
        last_vol = float(out["Volume"].iloc[-1])
        if med > 0 and last_vol < med * 0.35:
            # Thin alone is not partial: a closed half-day session is real. Drop only a bar
            # dated today (may still be forming) or a recent zero-volume holiday print.
            today = pd.Timestamp.now().normalize()
            forming = out.index[-1].normalize() >= today
            empty_print = last_vol == 0 and asof.normalize() >= today - pd.Timedelta(days=1)
            if forming or empty_print:
                out = out.iloc[:-1]
    return out


def is_stale(df: pd.DataFrame, asof: pd.Timestamp) -> bool:
    """No bar within MAX_STALE_DAYS of the scan date (halted, acquired or delisted)."""
    daily = slice_asof(df, asof)
    return daily.empty or (asof - daily.index[-1]).days > MAX_STALE_DAYS


def sma(s: pd.Series, n: int) -> pd.Series:
    return s.rolling(n, min_periods=n).mean()


def ema(s: pd.Series, n: int) -> pd.Series:
    return s.ewm(span=n, adjust=False).mean()


def to_weekly(daily: pd.DataFrame) -> pd.DataFrame:
    if daily is None or daily.empty:
        return pd.DataFrame()
    w = daily.resample("W-FRI").agg(
        Open=("Open", "first"),
        High=("High", "max"),
        Low=("Low", "min"),
        Close=("Close", "last"),
        Volume=("Volume", "sum"),
    )
    return w.dropna(subset=["Close", "High", "Low"])


def weinstein_stage(close: pd.Series) -> int:
    if len(close) < 200:
        return 0
    c = float(close.iloc[-1])
    m50 = float(sma(close, 50).iloc[-1])
    m150 = float(sma(close, 150).iloc[-1])
    m200 = float(sma(close, 200).iloc[-1])
    if any(math.isnan(x) for x in (m50, m150, m200)):
        return 0
    slope200 = 0.0
    if len(close) >= 221:
        slope200 = float(m200 - sma(close, 200).iloc[-21])
    if c > m50 > m150 > m200 and slope200 > 0:
        return 2
    if c < m50 < m150 < m200 and slope200 < 0:
        return 4
    if c > m200 and m50 < m200:
        return 1
    if c < m50 and c > m200:
        return 3
    if c < m200:
        return 4 if slope200 < 0 else 1
    return 3


def stage_label(stage: int, just_broke: bool, near: bool) -> str:
    if just_broke and stage in (1, 2, 0):
        return "2A"
    if near and stage == 1:
        return "1←2"
    return {1: "1", 2: "2", 3: "3", 4: "4"}.get(stage, "-")


# ---------------------------------------------------------------------------
# Data fetch
# ---------------------------------------------------------------------------
def _clean_ohlcv(df: pd.DataFrame) -> pd.DataFrame | None:
    if df is None or df.empty:
        return None
    colmap = {str(c).title(): c for c in df.columns}
    need = {}
    for name in ("Open", "High", "Low", "Close", "Volume"):
        src = colmap.get(name)
        if src is None:
            return None
        need[name] = df[src]
    out = pd.DataFrame(need)
    out.index = naive_index(df.index)
    out = out[~out.index.duplicated(keep="last")].sort_index()
    out = out.dropna(subset=["Close", "High", "Low"])
    out = out[out["Close"] > 0]
    if "Volume" in out:
        out["Volume"] = out["Volume"].fillna(0)
    if len(out) < 40:
        return None
    return out


def _split_batch(df: pd.DataFrame, tickers: list[str]) -> dict[str, pd.DataFrame]:
    out: dict[str, pd.DataFrame] = {}
    if df is None or df.empty:
        return out
    if isinstance(df.columns, pd.MultiIndex):
        levels0 = set(df.columns.get_level_values(0))
        levels1 = set(df.columns.get_level_values(1))
        use_level = 0 if (set(tickers) & levels0) or len(levels0) >= len(levels1) else 1
        for tk in tickers:
            try:
                sub = df.xs(tk, axis=1, level=use_level)
            except Exception:
                continue
            cleaned = _clean_ohlcv(sub)
            if cleaned is not None:
                out[tk] = cleaned
    else:
        if len(tickers) == 1:
            cleaned = _clean_ohlcv(df)
            if cleaned is not None:
                out[tickers[0]] = cleaned
    return out


def _download_one(tk: str, start: str, end: str) -> pd.DataFrame | None:
    try:
        h = yf.Ticker(tk).history(start=start, end=end, auto_adjust=True)
    except Exception:
        return None
    return _clean_ohlcv(h)


def fetch_prices(
    tickers: list[str],
    start: str,
    end: str,
    refresh: bool = False,
) -> tuple[dict[str, pd.DataFrame], list[str]]:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    got: dict[str, pd.DataFrame] = {}
    need: list[str] = []
    asof_end = pd.Timestamp(end)

    for tk in tickers:
        cache_path = CACHE_DIR / (tk.replace("/", "_") + ".pkl")
        if not refresh and cache_path.exists():
            try:
                df = pd.read_pickle(cache_path)
                df.index = naive_index(df.index)
                # accept cache if it reaches close to the requested end
                if not df.empty and df.index.max() >= asof_end - pd.Timedelta(days=5):
                    got[tk] = df
                    continue
            except Exception:
                pass
        need.append(tk)

    print(f"cache hit={len(got)} need_download={len(need)}", flush=True)

    batch_size = 40
    still_failed: list[str] = []
    for i in range(0, len(need), batch_size):
        chunk = need[i : i + batch_size]
        print(f"  download {i + 1}-{i + len(chunk)} / {len(need)}", flush=True)
        batch_ok = {}
        try:
            raw = yf.download(
                chunk,
                start=start,
                end=end,
                auto_adjust=True,
                group_by="ticker",
                threads=True,
                progress=False,
            )
            batch_ok = _split_batch(raw, chunk)
        except Exception as exc:
            print(f"  batch error: {exc}", flush=True)
        for tk in chunk:
            if tk in batch_ok and batch_ok[tk] is not None:
                got[tk] = batch_ok[tk]
            else:
                one = _download_one(tk, start, end)
                if one is not None:
                    got[tk] = one
                else:
                    still_failed.append(tk)

    # EURONEXT venue fallback for failed .PA symbols
    recovered = []
    for tk in list(still_failed):
        if not tk.endswith(".PA"):
            continue
        stem = tk[: -len(".PA")]
        for suf in EURONEXT_FALLBACKS[1:]:
            alt = stem + suf
            one = _download_one(alt, start, end)
            if one is not None:
                got[alt] = one
                # keep the original key so list membership still matches
                got[tk] = one
                recovered.append(tk)
                print(f"  euronext fallback {tk} -> {alt}", flush=True)
                break
    still_failed = [t for t in still_failed if t not in recovered]

    # write cache
    for tk, df in got.items():
        cache_path = CACHE_DIR / (tk.replace("/", "_") + ".pkl")
        try:
            df.to_pickle(cache_path)
        except Exception:
            pass

    print(f"fetched={len(got)} failed={len(still_failed)}", flush=True)
    return got, still_failed


# ---------------------------------------------------------------------------
# Base detection
# ---------------------------------------------------------------------------
def _cluster_touches(dates: pd.DatetimeIndex, min_sep_weeks: int) -> list[pd.Timestamp]:
    """Collapse adjacent tests into distinct ceiling touches."""
    if len(dates) == 0:
        return []
    ordered = list(pd.DatetimeIndex(dates).sort_values())
    clusters = [ordered[0]]
    min_sep = pd.Timedelta(days=7 * min_sep_weeks)
    for d in ordered[1:]:
        if d - clusters[-1] >= min_sep:
            clusters.append(d)
    return clusters


def find_ceiling(weekly: pd.DataFrame) -> dict | None:
    """Highest resistance that was tested at least twice within TOUCH_TOLERANCE."""
    if weekly is None or len(weekly) < MIN_BASE_WEEKS:
        return None
    used = weekly.copy()
    for _ in range(SPIKE_DROP_MAX):
        if len(used) < MIN_BASE_WEEKS:
            break
        hmax = float(used["High"].max())
        if not np.isfinite(hmax) or hmax <= 0:
            break
        thresh = hmax * (1.0 - TOUCH_TOLERANCE)
        mask = used["High"] >= thresh
        idxs = used.index[mask]
        distinct = _cluster_touches(idxs, MIN_TOUCH_SEPARATION_WEEKS)
        if len(distinct) >= MIN_TOUCHES:
            span_weeks = (idxs[-1] - idxs[0]).days / 7.0
            if span_weeks >= MIN_BASE_WEEKS - 1:
                return {
                    "ceiling": hmax,
                    "touches_raw": int(mask.sum()),
                    "touches_distinct": len(distinct),
                    "first_touch": idxs[0],
                    "last_touch": idxs[-1],
                    "touch_dates": list(idxs),
                }
        # lone spike — drop weeks at that exact high and try the next cluster
        used = used[used["High"] < hmax * 0.999]
    return None


def last_contraction_low(weekly: pd.DataFrame, lookback: int = 8) -> float:
    """Low of the most recent tight weekly contraction; else last swing low."""
    if weekly is None or weekly.empty:
        return float("nan")
    close = float(weekly["Close"].iloc[-1])
    # Prefer a tight 3–5 week window near the right edge (VCP last contraction).
    tight_candidates = []
    for n in (3, 4, 5):
        if len(weekly) < n:
            continue
        window = weekly.tail(n)
        lo = float(window["Low"].min())
        hi = float(window["High"].max())
        if hi <= 0 or lo >= close:
            continue
        width = (hi - lo) / hi
        if width <= 0.15:
            tight_candidates.append((width, lo, n))
    if tight_candidates:
        tight_candidates.sort()
        return tight_candidates[0][1]
    recent = weekly.tail(lookback)
    if len(recent) < 3:
        return float(recent["Low"].min())
    lows = recent["Low"].to_numpy()
    swings = []
    for i in range(1, len(recent) - 1):
        if lows[i] <= lows[i - 1] and lows[i] <= lows[i + 1]:
            swings.append(i)
    if swings:
        return float(lows[swings[-1]])
    return float(recent.tail(4)["Low"].min())


def ma_state(daily: pd.DataFrame, weekly: pd.DataFrame) -> dict:
    c = daily["Close"]
    last = float(c.iloc[-1])
    s50 = float(sma(c, 50).iloc[-1]) if len(c) >= 50 else float("nan")
    s150 = float(sma(c, 150).iloc[-1]) if len(c) >= 150 else float("nan")
    s200 = float(sma(c, 200).iloc[-1]) if len(c) >= 200 else float("nan")
    e200 = float(ema(c, 200).iloc[-1]) if len(c) >= 200 else float("nan")
    slope_s, slope_e = float("nan"), float("nan")
    if len(c) >= 200 + MA200_SLOPE_DAYS:
        slope_s = float(sma(c, 200).iloc[-1] / sma(c, 200).iloc[-1 - MA200_SLOPE_DAYS] - 1)
        slope_e = float(ema(c, 200).iloc[-1] / ema(c, 200).iloc[-1 - MA200_SLOPE_DAYS] - 1)
    wclose = weekly["Close"]
    s40w = float(sma(wclose, 40).iloc[-1]) if len(wclose) >= 40 else float("nan")
    slope_40w = float("nan")
    if len(wclose) >= 40 + MA40W_SLOPE_WEEKS:
        slope_40w = float(sma(wclose, 40).iloc[-1] / sma(wclose, 40).iloc[-1 - MA40W_SLOPE_WEEKS] - 1)
    s10w = float(sma(wclose, 10).iloc[-1]) if len(wclose) >= 10 else float("nan")
    s30w = float(sma(wclose, 30).iloc[-1]) if len(wclose) >= 30 else float("nan")
    slope_30w = float("nan")
    if len(wclose) >= 30 + MA30W_SLOPE_WEEKS:
        slope_30w = float(sma(wclose, 30).iloc[-1] / sma(wclose, 30).iloc[-1 - MA30W_SLOPE_WEEKS] - 1)
    # Weinstein stage 1 -> early 2: price around a 30w MA that is flat or turning up
    ma30w_ok = bool(
        np.isfinite(s30w) and np.isfinite(slope_30w)
        and slope_30w >= MA200_FLAT_TOL and last >= s30w * (1.0 - MA30W_BELOW_TOL)
    )

    ma200_ok_level = False
    for val in (e200, s200, s40w):
        if np.isfinite(val) and last >= val:
            ma200_ok_level = True
            break
    ma200_rising = False
    for sl in (slope_e, slope_s, slope_40w):
        if np.isfinite(sl) and sl >= MA200_FLAT_TOL:
            ma200_rising = True
            break

    stacked = np.isfinite(s50) and np.isfinite(s150) and np.isfinite(s200) and (s50 >= s150 >= s200)
    fifty_near_or_above = False
    if np.isfinite(s50) and np.isfinite(s200):
        fifty_near_or_above = s50 >= s200 * (1.0 - MA50_NEAR_PCT)
    elif np.isfinite(s50) and np.isfinite(s150):
        fifty_near_or_above = s50 >= s150 * (1.0 - MA50_NEAR_PCT)

    spread = float("nan")
    vals = [x for x in (s10w, s30w, s50, s150, s200) if np.isfinite(x) and x > 0]
    if len(vals) >= 2:
        spread = (max(vals) - min(vals)) / min(vals)
    converging = bool(np.isfinite(spread) and spread <= 0.10)
    flat30 = bool(np.isfinite(slope_30w) and abs(slope_30w) <= 0.03)
    mas_converge_or_flat = converging or flat30

    return {
        "sma50": s50,
        "sma150": s150,
        "sma200": s200,
        "ema200": e200,
        "sma40w": s40w,
        "sma10w": s10w,
        "sma30w": s30w,
        "slope_sma30w": slope_30w,
        "ma30w_ok": ma30w_ok,
        "slope_sma200": slope_s,
        "slope_ema200": slope_e,
        "slope_sma40w": slope_40w,
        "price_above_200": ma200_ok_level,
        "ma200_flat_or_rising": ma200_rising,
        "stacked": stacked,
        "fifty_near_or_above": fifty_near_or_above,
        "ma_spread": spread,
        "converging": converging,
        "mas_converge_or_flat": bool(mas_converge_or_flat),
        "stage": weinstein_stage(c),
    }


def contraction_and_volume(weekly: pd.DataFrame, first_touch: pd.Timestamp) -> dict:
    base = weekly.loc[weekly.index >= first_touch]
    if len(base) < 6:
        base = weekly.tail(MIN_BASE_WEEKS)
    rng = (base["High"] - base["Low"]) / base["Close"].replace(0, np.nan)
    atr_abs = pd.concat(
        [
            base["High"] - base["Low"],
            (base["High"] - base["Close"].shift(1)).abs(),
            (base["Low"] - base["Close"].shift(1)).abs(),
        ],
        axis=1,
    ).max(axis=1)
    n = CONTRACTION_LOOKBACK_WEEKS
    recent_rng = float(rng.tail(n).mean()) if len(rng) else float("nan")
    # Spec: recent 6-week range vs the AVERAGE weekly range of the whole base
    earlier_rng = float(rng.mean()) if len(rng) else float("nan")
    ratio = recent_rng / earlier_rng if earlier_rng and earlier_rng > 0 else float("nan")
    tight = np.isfinite(ratio) and ratio <= CONTRACTION_RATIO

    recent_vol = float(base["Volume"].tail(n).mean()) if len(base) else float("nan")
    base_vol = float(base["Volume"].mean()) if len(base) else float("nan")
    vol_ratio = recent_vol / base_vol if base_vol and base_vol > 0 else float("nan")
    dryup = np.isfinite(vol_ratio) and vol_ratio <= VOLUME_DRYUP_RATIO

    # up-volume on up-weeks (last 12 weeks)
    tail = base.tail(12)
    if len(tail) >= 6:
        up = tail[tail["Close"] >= tail["Open"]]
        down = tail[tail["Close"] < tail["Open"]]
        up_vol = float(up["Volume"].mean()) if len(up) else float("nan")
        down_vol = float(down["Volume"].mean()) if len(down) else float("nan")
        up_vol_flag = np.isfinite(up_vol) and np.isfinite(down_vol) and up_vol > down_vol
    else:
        up_vol_flag = False
        up_vol = down_vol = float("nan")

    return {
        "recent_range": recent_rng,
        "earlier_range": earlier_rng,
        "contraction_ratio": ratio,
        "tight": tight,
        "recent_vol": recent_vol,
        "base_vol": base_vol,
        "vol_ratio": vol_ratio,
        "dryup": dryup,
        "up_volume": up_vol_flag,
        "up_vol": up_vol,
        "down_vol": down_vol,
    }


def relative_strength(
    daily: pd.DataFrame,
    bench: pd.DataFrame | None,
) -> dict:
    out = {"rs_improving": False, "rs_10w": float("nan"), "rs_slope": float("nan")}
    if bench is None or bench.empty:
        return out
    a = daily["Close"].copy()
    b = bench["Close"].reindex(a.index, method="ffill")
    aligned = pd.DataFrame({"a": a, "b": b}).dropna()
    if len(aligned) < 60:
        return out
    rs = aligned["a"] / aligned["b"]
    w = rs.resample("W-FRI").last().dropna()
    if len(w) < RS_WEEKS + 2:
        return out
    now = float(w.iloc[-1])
    prev = float(w.iloc[-1 - RS_WEEKS])
    slope = now / prev - 1 if prev else float("nan")
    ma10 = float(w.tail(RS_WEEKS).mean())
    improving = np.isfinite(slope) and (slope > 0 or now > ma10)
    # 10-week stock vs bench return
    ret_a = float(aligned["a"].iloc[-1] / aligned["a"].iloc[max(0, len(aligned) - 51)] - 1)
    ret_b = float(aligned["b"].iloc[-1] / aligned["b"].iloc[max(0, len(aligned) - 51)] - 1)
    out.update({
        "rs_improving": bool(improving and ret_a >= ret_b - 0.01),
        "rs_10w": ret_a - ret_b,
        "rs_slope": slope,
    })
    return out


def breakout_volume_ratio(daily: pd.DataFrame, ceiling: float, after: pd.Timestamp) -> float:
    """Volume of the breakout day (first close above the ceiling after `after`) / the 50 days before it."""
    if daily is None or daily.empty:
        return float("nan")
    above = np.flatnonzero((daily.index > after) & (daily["Close"].to_numpy() > ceiling))
    if len(above) == 0 or above[0] < RVOL_AVG_DAYS:
        return float("nan")
    i = int(above[0])
    base = float(daily["Volume"].iloc[i - RVOL_AVG_DAYS : i].mean())
    if base <= 0:
        return float("nan")
    return float(daily["Volume"].iloc[i]) / base


PRIOR_UPTREND_NOTE = "עלייה של 30%+ לפני הבסיס"


def prior_uptrend(weekly: pd.DataFrame, first_touch: pd.Timestamp) -> float:
    """Price change over the PRIOR_UPTREND_WEEKS weekly closes before the base started."""
    before = weekly.loc[weekly.index < first_touch, "Close"]
    if len(before) < PRIOR_UPTREND_WEEKS:
        return float("nan")
    return float(before.iloc[-1] / before.iloc[-PRIOR_UPTREND_WEEKS] - 1)


def daily_rvol(daily: pd.DataFrame) -> float:
    if daily is None or len(daily) < RVOL_AVG_DAYS + 2:
        return float("nan")
    vol = float(daily["Volume"].iloc[-1])
    avg = float(daily["Volume"].iloc[-1 - RVOL_AVG_DAYS : -1].mean())
    if avg <= 0:
        return float("nan")
    return vol / avg


@dataclass
class Hit:
    ticker: str
    lists: list[str]
    tv: str
    close: float
    asof: str
    ceiling: float
    pct_from_pivot: float
    base_weeks: int
    base_depth: float
    touches: int
    first_touch: str
    bucket: str  # "near" | "breakout"
    stage: int
    stage_name: str
    ma: dict
    contraction: dict
    rs: dict
    rvol: float
    buy_pivot: float
    stop: float
    stop_pct_from_close: float
    stop_pct_from_pivot: float
    stop_wide: bool
    score: float
    deep: bool
    low_liquidity: bool
    adv50: float = float("nan")
    breakout_vol_ratio: float = float("nan")
    prior_up: float = float("nan")
    filters_failed: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)


# Relative strength carries most of the score. Backtest 2020-2026 (n=4,494 signals): the 10-week
# excess return vs the benchmark was the only monotonic predictor; trades went from -1.7% median
# (RS below -5%) to +3.1% (RS above +20%), and stop-outs fell from 47% to 30%.
RS_POINTS_MAX = 55.0
RS_FLOOR = -0.05                 # at or below: no points
RS_CAP = 0.25                    # at or above: full points
RS_FLAG_POINTS = 5.0             # rs_improving (line rising or above its 10w average)
SCORE_REST_WEIGHT = 0.6          # everything else in the score, scaled down


def rs_points(rs_10w: float | None) -> float:
    """0..RS_POINTS_MAX, linear in the 10-week excess return over the benchmark."""
    if rs_10w is None or not np.isfinite(rs_10w):
        return 0.0
    frac = (rs_10w - RS_FLOOR) / (RS_CAP - RS_FLOOR)
    return RS_POINTS_MAX * min(1.0, max(0.0, float(frac)))


def rs_flag_points(rs: dict) -> float:
    return RS_FLAG_POINTS if rs.get("rs_improving") else 0.0


# points taken off a base that has not broken out yet, by length: (longer than N weeks, points)
LONG_BASE_PENALTY = ((156, 24.0), (104, 16.0), (65, 8.0))


def long_base_penalty(bucket: str, weeks: int) -> float:
    """Pre-breakout lists only: in the backtest a penalty on breakouts made the ranking slightly worse."""
    if bucket != "near":
        return 0.0
    return next((points for over, points in LONG_BASE_PENALTY if weeks > over), 0.0)


def score_hit(h: Hit) -> float:
    s = 0.0
    dist = h.pct_from_pivot  # negative = below pivot
    if h.bucket == "near":
        if -NEAR_TIGHT_PCT <= dist <= 0:
            s += 32
        elif -0.07 <= dist < -NEAR_TIGHT_PCT:
            s += 14
        elif -NEAR_PIVOT_PCT <= dist < -0.07:
            s += 10
        else:
            s += 6
    else:
        if 0 < dist <= 0.05:
            s += 16
        elif dist <= 0.10:
            s += 10
        else:
            s += 4

    # backtest 2020-2026: bases over 65 weeks did worst, 13-26 weeks best
    w = h.base_weeks
    if w <= 26:
        s += 20
    elif w <= 65:
        s += 16
    else:
        s += 6

    if h.prior_up >= PRIOR_UPTREND_MIN:
        s += 20

    d = h.base_depth
    if 0.12 <= d <= 0.25:
        s += 15
    elif 0.25 < d <= 0.35:
        s += 12
    elif 0.08 <= d < 0.12 or 0.35 < d <= 0.45:
        s += 8
    elif 0.45 < d <= 0.55:
        s += 4
    else:
        s += 1

    if h.touches >= 5:
        s += 10
    elif h.touches >= 3:
        s += 7
    else:
        s += 4

    ma = h.ma
    if ma.get("price_above_200"):
        s += 8
    if ma.get("ma200_flat_or_rising"):
        s += 6
    if ma.get("stacked"):
        s += 4
    elif ma.get("fifty_near_or_above"):
        s += 2
    if ma.get("converging"):
        s += 2

    cr = h.contraction
    ratio = cr.get("contraction_ratio", float("nan"))
    if cr.get("tight"):
        s += 8 if (np.isfinite(ratio) and ratio <= 0.60) else 5
    elif np.isfinite(ratio) and ratio <= 1.0:
        s += 2

    if cr.get("dryup"):
        s += 7 if cr.get("vol_ratio", 1) <= 0.60 else 4
    # volume expanding into the pivot on up-weeks is also constructive
    elif cr.get("up_volume") and h.bucket in ("near", "breakout"):
        s += 3

    if cr.get("up_volume"):
        s += 4

    if h.stage_name in ("2A", "2"):
        s += 5
    elif h.stage_name in ("1←2", "1"):
        s += 4
    elif h.stage == 4:
        s -= 10
    elif h.stage == 3:
        s -= 2

    if not h.stop_wide and h.stop_pct_from_pivot <= STOP_IDEAL:
        s += 5
    elif not h.stop_wide:
        s += 3

    if h.deep:
        s -= 3
    if h.low_liquidity:
        s -= 6
    total = s * SCORE_REST_WEIGHT + rs_points(h.rs.get("rs_10w")) + rs_flag_points(h.rs)
    return round(float(total - long_base_penalty(h.bucket, h.base_weeks)), 1)


def analyze_ticker(
    ticker: str,
    daily_all: pd.DataFrame,
    asof: pd.Timestamp,
    lists: list[str],
    tv: str,
    bench: pd.DataFrame | None,
) -> Hit | None:
    daily = slice_asof(daily_all, asof)
    if daily is None or len(daily) < MIN_DAILY_BARS:
        return None
    weekly = to_weekly(daily)
    if len(weekly) < MIN_BASE_WEEKS + 8:
        return None

    # Ceiling is defined on data excluding the most recent 1–2 weeks so a
    # fresh breakout does not raise the pivot.
    # a base is at most MAX_BASE_WEEKS long, so older highs are not part of it
    window = weekly.loc[weekly.index >= weekly.index[-1] - pd.Timedelta(weeks=MAX_BASE_WEEKS - 1)]
    split = max(1, min(BREAKOUT_LOOKBACK_WEEKS, len(window) - MIN_BASE_WEEKS))
    prior = window.iloc[:-split]
    recent_w = window.iloc[-split:]
    found = find_ceiling(prior)
    if not found:
        # if no ceiling on prior alone, try the full window (no breakout case)
        found = find_ceiling(window)
        if not found:
            return None
        recent_is_new = False
    else:
        recent_is_new = True

    ceiling = float(found["ceiling"])
    first_touch = found["first_touch"]
    # base length is from first touch to the last complete week
    last_dt = weekly.index[-1]
    base_weeks = max(1, int(round((last_dt - first_touch).days / 7.0))) + 1
    if base_weeks < MIN_BASE_WEEKS:
        return None

    base = weekly.loc[weekly.index >= first_touch]
    if base.empty:
        return None
    base_low = float(base["Low"].min())
    depth = (ceiling - base_low) / ceiling if ceiling else float("nan")
    if not np.isfinite(depth) or depth < 0 or depth > DEPTH_MAX:
        return None

    close = float(daily["Close"].iloc[-1])
    pct = close / ceiling - 1.0

    # breakout vs near
    recent_close_max = float(recent_w["Close"].max()) if recent_is_new else close
    recent_broke = recent_is_new and recent_close_max > ceiling

    if recent_broke:
        # fell back to or under the pivot: neither a fresh breakout nor "not broken out yet"
        if close <= ceiling or pct > BREAKOUT_EXTEND_MAX:
            return None
        # already closed a week above the pivot before the fresh window: an old breakout
        if (prior.loc[prior.index >= first_touch, "Close"] > ceiling).any():
            return None
        bucket = "breakout"
    else:
        if not (-NEAR_PIVOT_PCT <= pct <= 0.0):
            return None
        bucket = "near"

    ma = ma_state(daily, weekly)
    # Hard MA filters: price above a rising/flat long MA
    if not ma["price_above_200"] or not ma["ma200_flat_or_rising"]:
        return None
    # Iron rule: never a stage 3 or 4 stock, even with a "base"
    if ma["stage"] in (3, 4):
        return None

    cv = contraction_and_volume(weekly, first_touch)
    rs = relative_strength(daily, bench)
    rvol = daily_rvol(daily)

    stop = last_contraction_low(weekly)
    if not np.isfinite(stop) or stop <= 0 or stop >= close:
        # fallback: last week's low, then 5% default
        stop = float(weekly["Low"].iloc[-1])
        if stop >= close:
            stop = close * (1.0 - STOP_IDEAL)
    stop_pct_close = (close - stop) / close
    stop_pct_pivot = (ceiling - stop) / ceiling if ceiling else float("nan")
    # Spec: stop distance is measured from the buy point (the pivot), max 8%
    stop_wide = bool(np.isfinite(stop_pct_pivot) and stop_pct_pivot > STOP_MAX)

    adv = float(daily["Volume"].iloc[-RVOL_AVG_DAYS:].mean()) if len(daily) >= RVOL_AVG_DAYS else float(daily["Volume"].mean())
    low_liq = adv < LOW_LIQUIDITY_ADV

    bo_ratio = float("nan")
    if bucket == "breakout":
        bo_ratio = breakout_volume_ratio(daily, ceiling, prior.index[-1])

    failed: list[str] = []
    if bucket == "near":
        if not cv.get("tight"):
            failed.append("אין התכווצות תנודתיות")
        if not cv.get("dryup"):
            failed.append("אין ייבוש נפח")
        if not rs.get("rs_improving"):
            failed.append("חוזק יחסי חלש")
        if not ma.get("ma30w_ok"):
            failed.append("ממוצע 30 שבועות לא שטוח/עולה")

    run_up = prior_uptrend(weekly, first_touch)

    notes = []
    if run_up >= PRIOR_UPTREND_MIN:
        notes.append(PRIOR_UPTREND_NOTE)
    if depth > DEPTH_FLAG:
        notes.append("בסיס עמוק")
    if stop_wide:
        notes.append("סיכון גבוה מדי")
    if low_liq:
        notes.append("נזילות נמוכה")
    if cv.get("tight"):
        notes.append("כיווץ")
    if cv.get("dryup"):
        notes.append("מחזור יבש")
    if rs.get("rs_improving"):
        notes.append("כוח יחסי משתפר")

    # only a breakout on high volume is a true stage 2A
    strong_breakout = bucket == "breakout" and bool(bo_ratio >= BREAKOUT_VOL_MIN)
    stage_name = stage_label(ma["stage"], strong_breakout, bucket == "near")

    hit = Hit(
        ticker=ticker,
        lists=lists,
        tv=tv,
        close=close,
        asof=str(daily.index[-1].date()),
        ceiling=ceiling,
        pct_from_pivot=pct,
        base_weeks=base_weeks,
        base_depth=depth,
        touches=int(found["touches_distinct"]),
        first_touch=str(pd.Timestamp(first_touch).date()),
        bucket=bucket,
        stage=int(ma["stage"]),
        stage_name=stage_name,
        ma=ma,
        contraction=cv,
        rs=rs,
        rvol=rvol,
        buy_pivot=ceiling,
        stop=stop,
        stop_pct_from_close=stop_pct_close,
        stop_pct_from_pivot=stop_pct_pivot,
        stop_wide=stop_wide,
        score=0.0,
        deep=depth > DEPTH_FLAG,
        low_liquidity=low_liq,
        adv50=adv,
        breakout_vol_ratio=bo_ratio,
        prior_up=run_up,
        filters_failed=failed,
        notes=notes,
    )
    hit.score = score_hit(hit)
    return hit


# ---------------------------------------------------------------------------
# Market context (index trend, distribution days, follow-through day)
# ---------------------------------------------------------------------------
def follow_through_day(daily: pd.DataFrame) -> dict:
    """Follow-Through Day state of an index from its daily bars (Close, Low, Volume).

    state: none (no correction >= FTD_CORRECTION_MIN in the window), bottoming (the low is the
    last bar), attempt (rally attempt under way, no FTD yet), ftd (confirmed), expired
    (rally day FTD_MAX_DAY passed without a FTD). The correction low is the lowest Low after the
    window's highest Close, so a later undercut simply becomes the new low and restarts the count.
    vol_ok is None when the index has no volume data, then the FTD is price-only.
    """
    w = daily.tail(FTD_LOOKBACK)
    if len(w) < 30:
        return {"state": "unknown"}
    closes = w["Close"].to_numpy(dtype=float)
    lows = w["Low"].to_numpy(dtype=float)
    vols = w["Volume"].fillna(0).to_numpy(dtype=float)
    peak = int(np.argmax(closes))
    if peak >= len(w) - 1:
        return {"state": "none", "dd_pct": 0.0}
    trough = peak + 1 + int(np.argmin(lows[peak + 1:]))
    dd = 1 - lows[trough] / closes[peak]
    info = {
        "dd_pct": round(float(dd) * 100, 1),
        "peak_date": str(w.index[peak].date()),
        "trough_date": str(w.index[trough].date()),
    }
    if dd < FTD_CORRECTION_MIN:
        return {**info, "state": "none"}
    has_vol = float(vols.sum()) > 0
    first_up = next((i for i in range(trough + 1, len(w)) if closes[i] > closes[i - 1]), None)
    if first_up is None:
        return {**info, "state": "bottoming", "rally_day": 0}
    last_day = len(w) - first_up  # rally day of the last bar (day 1 = first_up)
    for day in range(FTD_MIN_DAY, FTD_MAX_DAY + 1):
        i = first_up + day - 1
        if i >= len(w):
            break
        gain = closes[i] / closes[i - 1] - 1
        if gain >= FTD_MIN_GAIN and (not has_vol or vols[i] > vols[i - 1]):
            return {**info, "state": "ftd", "rally_day": last_day, "ftd_day": day,
                    "ftd_date": str(w.index[i].date()), "ftd_gain_pct": round(float(gain) * 100, 2),
                    "vol_ok": True if has_vol else None}
    state = "expired" if last_day > FTD_MAX_DAY else "attempt"
    return {**info, "state": state, "rally_day": last_day}


def ftd_text(f: dict | None) -> str:
    if not f or f.get("state") == "unknown":
        return "FTD: אין מספיק נתונים"
    st = f["state"]
    if st == "none":
        return "אין תיקון פעיל, FTD לא רלוונטי"
    base = f"בתיקון של {f['dd_pct']:.1f}% מהשיא"
    if st == "bottoming":
        return f"{base}, טרם התחיל ניסיון עלייה"
    if st == "attempt":
        return f"{base}, ניסיון עלייה ביום {f['rally_day']}, עוד אין FTD"
    if st == "expired":
        return f"{base}, ניסיון העלייה עבר {FTD_MAX_DAY} ימים בלי FTD"
    vol = "נפח גבוה מאתמול" if f.get("vol_ok") else "ללא אימות נפח"
    return f"FTD אושר ב-{f['ftd_date']} (יום {f['ftd_day']} לניסיון, {f['ftd_gain_pct']:+.1f}%, {vol})"


def market_context(benches: dict[str, pd.DataFrame], asof: pd.Timestamp) -> list[dict]:
    out = []
    for sym, label in ((BENCH_US, "S&P 500 (SPY)"), (BENCH_TASE, "ת״א 125")):
        df = benches.get(sym)
        if df is None or df.empty:
            out.append({"label": label, "ok": False})
            continue
        d = slice_asof(df, asof, drop_partial=False)
        w = to_weekly(d)
        if len(w) < 32:
            out.append({"label": label, "ok": False})
            continue
        close = float(w["Close"].iloc[-1])
        m10 = float(sma(w["Close"], 10).iloc[-1])
        m30 = float(sma(w["Close"], 30).iloc[-1])
        m30_prev = float(sma(w["Close"], 30).iloc[-1 - MA30W_SLOPE_WEEKS])
        # distribution days: down >= 0.2% on volume above the prior session, last 25 sessions
        tail = d.tail(26)
        chg = tail["Close"].pct_change()
        dist = int(((chg <= -0.002) & (tail["Volume"] > tail["Volume"].shift(1))).sum()) if tail["Volume"].sum() > 0 else None
        out.append({
            "label": label, "ok": True, "asof": str(d.index[-1].date()),
            "above10": close >= m10, "above30": close >= m30,
            "slope30": m30 / m30_prev - 1 if m30_prev else float("nan"),
            "dist_days": dist,
            "ftd": follow_through_day(d),
        })
    return out


def market_line(m: dict) -> str:
    if not m.get("ok"):
        return f'{m["label"]}: חסרים נתונים'
    parts = [
        "מעל ממוצע 10 שבועות" if m["above10"] else "מתחת לממוצע 10 שבועות",
        "מעל ממוצע 30 שבועות" if m["above30"] else "מתחת לממוצע 30 שבועות",
        "ממוצע 30 " + ("עולה" if m["slope30"] > 0.005 else "יורד" if m["slope30"] < -0.005 else "שטוח"),
    ]
    dd = m.get("dist_days")
    parts.append(f"{dd} ימי הפצה ב-25 ימים" if dd is not None else "ימי הפצה: אין נתוני נפח")
    parts.append(ftd_text(m.get("ftd")))
    return f'{m["label"]}: ' + ", ".join(parts)


def summary_lines(near: list[Hit], broke: list[Hit], market: list[dict]) -> list[str]:
    lines = []
    if near:
        top = ", ".join(f"{h.ticker} ({fmt_pct(h.pct_from_pivot)})" for h in near[:3])
        lines.append(f"מועמדים מובילים לפני פריצה: {top}.")
    else:
        lines.append("אין השבוע מועמדים שעברו את כל פילטרי ״לפני פריצה״.")
    if broke:
        top = ", ".join(f"{h.ticker} ({fmt_pct(h.pct_from_pivot)})" for h in broke[:3])
        lines.append(f"פריצות טריות ({len(broke)}): {top}. בדוק נפח פריצה לפני כניסה.")
    else:
        lines.append("אין פריצות טריות בשבועיים האחרונים.")
    lines.append("מצב שוק: " + " | ".join(market_line(m) for m in market) + ".")
    lines.append("תזכורת: סטופ מתחת לשפל ההתכווצות, אידיאלי 5% ומקסימום 8% מהפיבוט. חצי בפריצה בנפח, חצי בפולבק, לא מוסיפים למפסידה.")
    return lines


def summary_text(near: list[Hit], broke: list[Hit], asof: str, market: list[dict]) -> str:
    return f"סריקת בסיסים לפני פריצה, נתונים נכון ל-{asof}\n" + "\n".join(summary_lines(near, broke, market))


# ---------------------------------------------------------------------------
# PDF + Telegram
# ---------------------------------------------------------------------------
def find_chrome() -> str | None:
    for cand in CHROME_CANDIDATES:
        if Path(cand).exists():
            return cand
        found = shutil.which(cand)
        if found:
            return found
    return None


def render_pdf(html_path: Path) -> Path | None:
    chrome = find_chrome()
    if chrome is None:
        print("PDF skipped: Chrome/Chromium not found", flush=True)
        return None
    pdf = html_path.with_suffix(".pdf")
    cmd = [
        chrome, "--headless=new", "--disable-gpu", "--no-sandbox",
        "--no-pdf-header-footer", f"--print-to-pdf={pdf}", html_path.resolve().as_uri(),
    ]
    try:
        subprocess.run(cmd, check=True, capture_output=True, timeout=180)
    except Exception as exc:
        print(f"PDF failed: {exc}", flush=True)
        return None
    if not pdf.exists() or pdf.stat().st_size < 5_000:
        print("PDF failed: output missing or too small", flush=True)
        return None
    print(f"wrote {pdf} bytes={pdf.stat().st_size}", flush=True)
    return pdf


def send_telegram(pdf: Path, caption: str) -> None:
    token = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
    chat = os.environ.get("TELEGRAM_CHAT_ID", "").strip()
    if not token or not chat:
        raise SystemExit("TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID not set")
    boundary = uuid.uuid4().hex
    def part(name: str, value: str) -> bytes:
        return (f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n').encode()
    body = part("chat_id", chat) + part("caption", caption[:1000])
    body += (f'--{boundary}\r\nContent-Disposition: form-data; name="document"; filename="{pdf.name}"\r\n'
             "Content-Type: application/pdf\r\n\r\n").encode() + pdf.read_bytes() + f"\r\n--{boundary}--\r\n".encode()
    req = urllib.request.Request(
        f"https://api.telegram.org/bot{token}/sendDocument", data=body,
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
    )
    with urllib.request.urlopen(req, timeout=120) as resp:
        ok = json.loads(resp.read()).get("ok")
    print(f"telegram sent ok={ok}", flush=True)
    if not ok:
        raise SystemExit("telegram send failed")


# ---------------------------------------------------------------------------
# Charts
# ---------------------------------------------------------------------------
def draw_weekly_chart(hit: Hit, weekly: pd.DataFrame, out_path: Path) -> Path | None:
    try:
        start = pd.Timestamp(hit.first_touch) - pd.Timedelta(weeks=16)
        w = weekly.loc[weekly.index >= start].copy()
        if len(w) < 12:
            w = weekly.tail(80).copy()
        if w.empty:
            return None
        fig, axes = plt.subplots(
            2, 1, figsize=(7.2, 3.8), sharex=True,
            gridspec_kw={"height_ratios": [3.2, 1], "hspace": 0.05},
        )
        ax, axv = axes
        fig.patch.set_facecolor("#0b1628")
        for a in axes:
            a.set_facecolor("#0b1628")
            a.tick_params(colors="#93a7c6", labelsize=8)
            for sp in a.spines.values():
                sp.set_color("#24406b")
            a.yaxis.label.set_color("#93a7c6")
            a.grid(True, color="#1b335a", linewidth=0.5, alpha=0.7)

        n = len(w)
        xs = np.arange(n)
        up = w["Close"] >= w["Open"]
        for i, (dt, r) in enumerate(w.iterrows()):
            color = "#2ecc71" if bool(up.iloc[i]) else "#ff5c6c"
            ax.plot([i, i], [r["Low"], r["High"]], color=color, lw=0.9, solid_capstyle="butt")
            lo, hi = min(r["Open"], r["Close"]), max(r["Open"], r["Close"])
            body = max(hi - lo, w["Close"].median() * 0.001)
            ax.add_patch(
                Rectangle((i - 0.32, lo), 0.64, body, facecolor=color, edgecolor=color, lw=0.3)
            )

        # moving averages on the weekly chart
        # MAs are computed on the full weekly history, then sliced to the visible window
        full_close = weekly["Close"]
        for n_ma, col, lw_ in ((10, "#2ad4c0", 1.0), (30, "#ffa940", 1.3)):
            if len(full_close) >= n_ma:
                ax.plot(xs, sma(full_close, n_ma).reindex(w.index).to_numpy(), color=col, lw=lw_, label=f"SMA {n_ma}w")

        ax.axhline(hit.ceiling, color="#ffd166", lw=1.1, ls="--", alpha=0.9)
        ax.axhline(hit.stop, color="#ff5c6c", lw=0.8, ls=":", alpha=0.8)
        ax.set_xlim(-1, n)
        ax.set_ylabel("Price", color="#93a7c6")
        ax.legend(loc="upper left", fontsize=7, frameon=False, labelcolor="#cfe0f7")
        ax.set_title(
            f"{hit.ticker}  weekly   pivot {hit.ceiling:.2f}   close {hit.close:.2f}",
            color="#e8eef8", fontsize=10, loc="left", pad=6,
        )

        colors = ["#2ecc71" if bool(u) else "#ff5c6c" for u in up]
        axv.bar(xs, w["Volume"], color=colors, width=0.7, alpha=0.75)
        if len(w) >= 20:
            axv.plot(xs, sma(w["Volume"], 20), color="#93a7c6", lw=0.8)
        axv.set_ylabel("Vol", color="#93a7c6")

        # sparse date ticks
        step = max(1, n // 6)
        ticks = list(range(0, n, step))
        if ticks[-1] != n - 1:
            ticks.append(n - 1)
        axv.set_xticks(ticks)
        axv.set_xticklabels(
            [w.index[i].strftime("%m/%y") for i in ticks],
            color="#93a7c6", fontsize=8,
        )

        out_path.parent.mkdir(parents=True, exist_ok=True)
        fig.savefig(out_path, dpi=120, bbox_inches="tight", facecolor=fig.get_facecolor())
        plt.close(fig)
        return out_path
    except Exception:
        plt.close("all")
        traceback.print_exc()
        return None


def embed_png(path: Path) -> str:
    raw = path.read_bytes()
    b64 = base64.b64encode(raw).decode("ascii")
    return f"data:image/png;base64,{b64}"


# ---------------------------------------------------------------------------
# Formatting / HTML
# ---------------------------------------------------------------------------
def ltr(x) -> str:
    return f'<span dir="ltr">{x}</span>'


def fmt_px(v: float) -> str:
    if not np.isfinite(v):
        return "-"
    av = abs(v)
    if av >= 1000:
        return f"{v:,.0f}"
    if av >= 100:
        return f"{v:,.1f}"
    if av >= 1:
        return f"{v:,.2f}"
    return f"{v:.4f}"


def fmt_pct(v: float, signed: bool = True) -> str:
    if not np.isfinite(v):
        return "-"
    x = v * 100
    return f"{x:+.1f}%" if signed else f"{x:.1f}%"


def fmt_rvol(v: float) -> str:
    if not np.isfinite(v):
        return "-"
    return f"x{v:.1f}"


def pill(text: str, cls: str) -> str:
    return f'<span class="pill {cls}">{text}</span>'


def stage_pill(name: str) -> str:
    mapping = {
        "2A": "green",
        "2": "green",
        "1←2": "mid",
        "1": "gray",
        "3": "orange",
        "4": "red",
    }
    return pill(f"שלב {html.escape(name)}", mapping.get(name, "gray"))


def build_html(
    near: list[Hit],
    partial: list[Hit],
    broke: list[Hit],
    asof: str,
    coverage: dict,
    enlt_check: list[dict],
    chart_paths: dict[str, Path],
    market: list[dict],
) -> str:
    n_scan = coverage["scanned"]
    n_ok = coverage["fetched"]
    n_miss = coverage["missing"]
    missing = coverage.get("missing_list") or []

    def score_pill(hit: Hit) -> str:
        if hit.score >= 70:
            cls = "hot"
        elif hit.score >= 55:
            cls = "warm"
        elif hit.score >= 40:
            cls = "mid"
        else:
            cls = "cold"
        return pill(ltr(f"{hit.score:.0f}"), cls)

    def card(hit: Hit, with_chart: bool) -> str:
        flags = []
        if hit.bucket == "breakout":
            flags.append(pill("פרצה לאחרונה", "hot"))
        if hit.deep:
            flags.append(pill("בסיס עמוק", "orange"))
        if hit.contraction.get("tight"):
            flags.append(pill("כיווץ", "mid"))
        if hit.contraction.get("dryup"):
            flags.append(pill("מחזור יבש", "mid"))
        if hit.rs.get("rs_improving"):
            flags.append(pill("כוח יחסי", "green"))
        if hit.prior_up >= PRIOR_UPTREND_MIN:
            flags.append(pill(PRIOR_UPTREND_NOTE, "green"))
        if hit.stop_wide:
            flags.append(pill("סיכון גבוה מדי", "red"))
        if hit.low_liquidity:
            flags.append(pill("נזילות נמוכה", "orange"))
        flags.append(stage_pill(hit.stage_name))

        dist = fmt_pct(hit.pct_from_pivot, signed=True)
        dist_he = "מתחת לפיבוט" if hit.pct_from_pivot < 0 else "מעל לפיבוט"
        stop_note = ""
        if hit.stop_wide:
            max_stop = hit.buy_pivot * (1.0 - STOP_MAX)
            stop_note = (
                f' · סיכון גבוה מדי: הסטופ המבני רחוק יותר מ-8% מנקודת הקנייה. סטופ מקסימלי לפי 8% הוא {ltr(fmt_px(max_stop))}'
            )
        ma = hit.ma
        if ma.get("stacked"):
            ma_txt = "ממוצעים במבנה עולה, וממוצע 200 שומר על כיוון שטוח או עולה"
        elif ma.get("ma200_flat_or_rising"):
            ma_txt = "ממוצע 200 שטוח או עולה, והמחיר מעליו"
        else:
            ma_txt = "מצב ממוצעים מעורב"
        if ma.get("converging"):
            ma_txt += ", עם התכנסות בין הממוצעים"

        chart_html = ""
        key = hit.ticker
        if with_chart and key in chart_paths and chart_paths[key].exists():
            chart_html = (
                f'<div class="chart"><img alt="גרף שבועי של מניית {html.escape(hit.ticker)}" '
                f'src="{embed_png(chart_paths[key])}"/></div>'
            )

        rvol_txt = fmt_rvol(hit.rvol)
        adv_txt = f"{hit.adv50:,.0f}" if np.isfinite(hit.adv50) else "-"
        if hit.bucket == "breakout":
            bv = hit.breakout_vol_ratio
            bv_txt = f"x{bv:.1f}" if np.isfinite(bv) else "-"
            bv_tag = "פריצה בנפח גבוה" if np.isfinite(bv) and bv >= BREAKOUT_VOL_MIN else "פריצה בנפח חלש, חשד לפריצת שווא"
            vol_row = f'נפח הפריצה ביחס לממוצע 50 יום {ltr(bv_txt)} · {bv_tag} · נפח ממוצע 50 יום {ltr(adv_txt)}'
        else:
            vol_row = f'נפח ממוצע 50 יום {ltr(adv_txt)}' + (' · סחירות נמוכה' if hit.low_liquidity else '')
        return (
            f'<div class="card {"hotcard" if hit.bucket=="breakout" else "warmcard" if hit.score>=60 else ""}">'
            f'<div class="row1"><span class="lead">מניית {ltr(html.escape(hit.ticker))}</span>'
            f'{score_pill(hit)}</div>'
            f'<div class="row2">בורסת {html.escape(venue_he(hit.ticker))} · רשימות {html.escape(lists_he(hit.lists))}</div>'
            f'<div class="flags">{"".join(flags)}</div>'
            f'<div class="row3">מחיר אחרון {ltr(fmt_px(hit.close))} · תקרת הבסיס {ltr(fmt_px(hit.ceiling))} · '
            f'המחיר {ltr(dist)} {dist_he}</div>'
            f'<div class="row3">אורך הבסיס {ltr(str(hit.base_weeks))} שבועות · עומק {ltr(fmt_pct(hit.base_depth, signed=False))} · '
            f'מספר מבחנים {ltr(str(hit.touches))}</div>'
            f'<div class="row3">{ma_txt}</div>'
            f'<div class="row3">נקודת הקנייה בפריצת הפיבוט היא {ltr(fmt_px(hit.buy_pivot))} · '
            f'סטופ ראשוני מתחת ל{ltr(fmt_px(hit.stop))} ({ltr(fmt_pct(hit.stop_pct_from_pivot, signed=False))} מנקודת הקנייה)'
            f'{stop_note}</div>'
            f'<div class="row3">{vol_row}</div>'
            f'{chart_html}'
            f'</div>'
        )

    top = near[:8]
    top_cards = "".join(card(h, with_chart=True) for h in top) if top else ""
    if not top:
        top_block = '<p class="muted">אין כרגע מועמדות שבסיס ארוך נלחץ מתחת לפיבוט לפי הספים שנקבעו.</p>'
    else:
        top_block = f'<div class="cards">{top_cards}</div>'

    def row(hit: Hit) -> str:
        dist = fmt_pct(hit.pct_from_pivot, signed=True)
        tight = "כן" if hit.contraction.get("tight") else "לא"
        dry = "כן" if hit.contraction.get("dryup") else "לא"
        rs = "משתפר" if hit.rs.get("rs_improving") else "חלש"
        notes = ", ".join(hit.notes) if hit.notes else "—"
        return (
            "<tr>"
            f"<td>{score_pill(hit)}</td>"
            f'<td class="tkc">מניית {ltr(html.escape(hit.ticker))}</td>'
            f"<td>{html.escape(lists_he(hit.lists))}</td>"
            f"<td>{ltr(fmt_px(hit.close))}</td>"
            f"<td>{ltr(fmt_px(hit.ceiling))}</td>"
            f"<td>{ltr(dist)}</td>"
            f"<td>{ltr(str(hit.base_weeks))}</td>"
            f"<td>{ltr(fmt_pct(hit.base_depth, signed=False))}</td>"
            f"<td>{stage_pill(hit.stage_name)}</td>"
            f"<td>{tight}</td>"
            f"<td>{dry}</td>"
            f"<td>{rs}</td>"
            f"<td>{ltr(fmt_rvol(hit.rvol))}</td>"
            f"<td>{ltr(fmt_px(hit.buy_pivot))}</td>"
            f"<td>{ltr(fmt_px(hit.stop))} ({ltr(fmt_pct(hit.stop_pct_from_pivot, signed=False))})</td>"
            f"<td>{html.escape(notes)}</td>"
            "</tr>"
        )

    def table_for(hits: list[Hit], empty_msg: str, with_missing: bool = False) -> str:
        if not hits:
            return f'<p class="muted">{empty_msg}</p>'
        head_extra = "<th>פילטר שנכשל</th>" if with_missing else ""
        body = "\n".join(
            row(h).replace("</tr>", (f"<td>{html.escape(', '.join(h.filters_failed))}</td>" if with_missing else "") + "</tr>")
            for h in hits
        )
        return (
            '<div class="table-wrap"><table><thead><tr>'
            "<th>ציון</th><th>מניה</th><th>סקטור</th><th>מחיר</th><th>פיבוט</th>"
            "<th>מרחק</th><th>אורך</th><th>עומק</th><th>שלב</th><th>כיווץ</th>"
            "<th>מחזור יבש</th><th>כוח יחסי</th><th>מחזור יחסי</th><th>קנייה</th><th>סטופ (מהפיבוט)</th><th>הערות</th>"
            + head_extra + "</tr></thead><tbody>" + body + "</tbody></table></div>"
        )

    table_block = table_for(near, "אין שורות בטבלה, כי לא נמצאו בסיסים קרובים לפריצה שעברו את כל הפילטרים.")
    partial_block = table_for(
        partial, "אין מניות שנכשלו בפילטר אחד בלבד.", with_missing=True
    )
    summary_html = "".join(f"<li>{html.escape(line)}</li>" for line in summary_lines(near, broke, market))
    funnel = (
        f'<div class="chips"><div class="chip">בסיס תקף וקרוב לפיבוט <b>{ltr(str(coverage.get("base_near", 0)))}</b></div>'
        f'<div class="chip">עברו את כל הפילטרים <b>{ltr(str(len(near)))}</b></div>'
        f'<div class="chip">נכשלו בפילטר אחד <b>{ltr(str(len(partial)))}</b></div></div>'
    )

    if broke:
        broke_cards = "".join(card(h, with_chart=True) for h in broke[:8]) + "".join(card(h, with_chart=False) for h in broke[8:])
        broke_block = f'<div class="cards">{broke_cards}</div>'
    else:
        broke_block = '<p class="muted">אין ניירות שפרצו את התקרה בשבוע או בשבועיים האחרונים.</p>'

    # ENLT sanity
    enlt_lines = []
    for item in enlt_check:
        d = item["date"]
        hit = item.get("hit")
        if hit:
            bucket_he = "קרובה לפריצה" if hit.bucket == "near" else "בפריצה טרייה"
            enlt_lines.append(
                f'<li>בתאריך {ltr(d)} הסורק סימן את מניית {ltr("ENLT.TA")} כ{bucket_he}: '
                f'ציון {ltr(f"{hit.score:.0f}")}, מחיר {ltr(fmt_px(hit.close))}, '
                f'פיבוט {ltr(fmt_px(hit.ceiling))}, מרחק {ltr(fmt_pct(hit.pct_from_pivot))}, '
                f'אורך {ltr(str(hit.base_weeks))} שבועות, עומק {ltr(fmt_pct(hit.base_depth, signed=False))}.</li>'
            )
        else:
            why = item.get("reason") or "לא עברה את הספים"
            enlt_lines.append(
                f'<li>בתאריך {ltr(d)} הסורק לא סימן את מניית {ltr("ENLT.TA")}. {html.escape(why)}</li>'
            )
    flagged = any(item.get("hit") and item["hit"].bucket in ("near", "breakout") for item in enlt_check)
    enlt_head = (
        "בדיקת התקינות על מניית ENLT.TA הצליחה, והסורק זיהה את הבסיס לפני הפריצה."
        if flagged
        else "בדיקת התקינות על מניית ENLT.TA לא זיהתה את הבסיס לפני הפריצה, ויש לבדוק את הספים."
    )

    miss_txt = ", ".join(missing[:40])
    if len(missing) > 40:
        miss_txt += " …"
    miss_block = (
        f'<p class="muted">חסרים נתונים ל־{ltr(str(n_miss))} ניירות: {ltr(html.escape(miss_txt))}.</p>'
        if missing
        else '<p class="muted">כל הניירות שמופו ל־Yahoo הצליחו להיטען.</p>'
    )

    return f"""<!DOCTYPE html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>סריקת בסיסים לפני פריצה - {asof}</title>
<style>
:root{{--bg:#0b1628;--card:#13243f;--line:#24406b;--txt:#e8eef8;--mut:#93a7c6;
--green:#2ecc71;--red:#ff5c6c;--orange:#ffa940;--teal:#2ad4c0;--hot:#ff783c}}
*{{box-sizing:border-box}}
body{{margin:0;background:var(--bg);color:var(--txt);font-family:system-ui,-apple-system,"Segoe UI",Arial,sans-serif;font-size:15px}}
.wrap{{max-width:1160px;margin:0 auto;padding:16px 14px 40px}}
h1{{margin:0 0 4px;font-size:22px}} .sub{{color:var(--mut);margin:0 0 16px;font-size:13px}}
h2{{margin:22px 0 10px;font-size:17px}}
.chips{{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px}}
.chip{{background:var(--card);border:1px solid var(--line);border-radius:999px;padding:6px 12px;font-size:13px}}
.chip b{{color:var(--teal)}}
.cards{{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:12px}}
.card{{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:12px 14px}}
.hotcard{{border-color:rgba(255,120,60,.7);background:linear-gradient(180deg,rgba(255,120,60,.12),var(--card) 70%)}}
.warmcard{{border-color:rgba(255,169,64,.5)}}
.lead{{font-weight:800;letter-spacing:.2px;margin-inline-end:8px}}
.row1{{display:flex;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap}}
.row2,.row3{{color:var(--mut);font-size:13px;margin-top:3px;line-height:1.45}}
.flags{{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 4px}}
.pill{{display:inline-block;border-radius:999px;padding:2px 9px;font-size:12px;font-weight:700;border:1px solid transparent}}
.pill.hot{{background:rgba(255,120,60,.2);color:#ffb38a;border-color:rgba(255,120,60,.55)}}
.pill.warm{{background:rgba(255,169,64,.16);color:#ffc27a;border-color:rgba(255,169,64,.45)}}
.pill.mid{{background:rgba(42,212,192,.12);color:#7ff0e1;border-color:rgba(42,212,192,.35)}}
.pill.cold{{background:rgba(138,155,181,.12);color:#b7c4d8;border-color:rgba(138,155,181,.3)}}
.pill.green{{background:rgba(46,204,113,.16);color:var(--green)}}
.pill.red{{background:rgba(255,92,108,.16);color:var(--red)}}
.pill.orange{{background:rgba(255,169,64,.16);color:var(--orange)}}
.pill.gray{{background:rgba(138,155,181,.14);color:#b7c4d8}}
.muted{{color:var(--mut)}}
.chart{{margin-top:10px}}
.chart img{{width:100%;border-radius:10px;border:1px solid var(--line);display:block}}
.table-wrap{{overflow:auto;border:1px solid var(--line);border-radius:14px}}
table{{width:100%;border-collapse:collapse;min-width:980px}}
th,td{{padding:8px 10px;text-align:right;border-bottom:1px solid rgba(36,64,107,.55);white-space:nowrap}}
th{{background:#1b335a;color:#cfe0f7;font-size:12px;position:sticky;top:0}}
tr:hover td{{background:rgba(77,163,255,.07)}}
td.tkc{{font-weight:700}}
footer{{margin-top:16px;color:var(--mut);font-size:12px}}
.summary{{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:6px 18px;margin-bottom:14px}}
.summary li{{margin:6px 0;line-height:1.5}}
@page{{size:A4;margin:8mm}}
@media print{{html,body{{background:#0b1628 !important;-webkit-print-color-adjust:exact;print-color-adjust:exact}}
.card,.summary{{break-inside:avoid}}.wrap{{max-width:none;padding:0 8px}}
table{{min-width:0;font-size:9px}}th,td{{white-space:normal;padding:4px 5px}}th{{position:static}}}}
ul.check{{margin:8px 0 0;padding-inline-start:18px;color:var(--mut);font-size:13px;line-height:1.55}}
</style>
</head>
<body>
<div class="wrap">
<h1>סריקת בסיסים לפני פריצה</h1>
<p class="sub">נכון ל־{ltr(asof)} · חיפוש בסיסים של שלושה חודשים ומעלה, כשהמחיר קרוב לתקרה ועדיין לא פרץ</p>
<div class="summary"><ul>{summary_html}</ul></div>
<div class="chips">
  <div class="chip">נסרקו <b>{ltr(str(n_scan))}</b> ניירות</div>
  <div class="chip">נטענו <b>{ltr(str(n_ok))}</b></div>
  <div class="chip">חסרים <b>{ltr(str(n_miss))}</b></div>
  <div class="chip">קרובים לפריצה <b>{ltr(str(len(near)))}</b></div>
  <div class="chip">פרצו לאחרונה <b>{ltr(str(len(broke)))}</b></div>
</div>

<h2>מועמדות מובילות</h2>
{top_block}

{funnel}
<h2>כל הבסיסים הקרובים לפריצה (עברו את כל הפילטרים)</h2>
{table_block}

<h2>כמעט: נכשלו בפילטר אחד</h2>
{partial_block}

<h2>פריצות טריות בשבוע או בשבועיים האחרונים</h2>
{broke_block}

<h2>בדיקת תקינות על מניית אנלייט</h2>
<p>{enlt_head}</p>
<ul class="check">
{''.join(enlt_lines)}
</ul>

<h2>כיסוי נתונים</h2>
<p>הסריקה רצה על רשימת המעקב של הרדאר (Google Sheet), אחרי הורדת כפילויות ואינדקסים. נסרקו {ltr(str(n_scan))} ניירות, נטענו {ltr(str(n_ok))}, וחסרו {ltr(str(n_miss))}.</p>
{miss_block}

<footer>
<p>הסריקה מחפשת בסיס עם תקרה ברורה שנבחנה לפחות פעמיים בטווח של 3%, אורך של 13 שבועות לפחות, ומחיר עד 10% מתחת לפיבוט. ממוצע 200 צריך להיות שטוח או עולה, והמחיר מעליו. בסיס עמוק מ־35% מסומן ולא נפסל אוטומטית. הסטופ הראשוני יושב מתחת לשפל של הכיווץ האחרון, והכלל הוא עד 8% ובאופן אידיאלי עד 5%.</p>
<p>פקודת הרצה שבועית: {ltr("scripts/base-scan/run.sh --send")}. הסריקה מוצאת מועמדים בלבד, ההחלטה תלויה גם במצב השוק הכללי.</p>
</footer>
</div>
</body>
</html>
"""


# ---------------------------------------------------------------------------
# ENLT sanity check
# ---------------------------------------------------------------------------
ENLT_DATES = ("2025-06-27", "2025-07-18")


def run_enlt_check(
    data: dict[str, pd.DataFrame],
    benches: dict[str, pd.DataFrame],
    meta: dict,
) -> list[dict]:
    tk = "ENLT.TA"
    df = data.get(tk)
    if df is None:
        # fetch standalone with a long history
        df = _download_one(tk, "2018-01-01", "2026-12-31")
        if df is not None:
            data[tk] = df
    results = []
    if df is None:
        for d in ENLT_DATES:
            results.append({"date": d, "hit": None, "reason": "לא הצלחתי לטעון את נתוני המניה לבדיקה."})
        return results
    lists = (meta.get(tk) or {}).get("lists") or ["ai-chain", "tlv-125"]
    tv = (meta.get(tk) or {}).get("tv") or "TASE:ENLT"
    bench = benches.get(BENCH_TASE)
    for d in ENLT_DATES:
        asof = pd.Timestamp(d)
        try:
            hit = analyze_ticker(tk, df, asof, lists, tv, bench)
        except Exception as exc:
            results.append({"date": d, "hit": None, "reason": f"שגיאה במהלך הבדיקה: {exc}"})
            continue
        results.append({"date": d, "hit": hit, "reason": None if hit else "המניה לא עמדה בכללי הבסיס או במצב הממוצעים בתאריך הזה."})
    return results


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
def _num(v: float | int | None, digits: int = 6) -> float | None:
    """JSON-safe number: NaN / inf / None become None."""
    if v is None:
        return None
    f = float(v)
    return round(f, digits) if np.isfinite(f) else None


def hit_to_row(hit: Hit, bucket: str) -> dict:
    """One dashboard row. bucket: near (all filters) | partial (one failed) | breakout."""
    return {
        "ticker": hit.ticker,
        "bucket": bucket,
        "sector": lists_he(hit.lists),
        "score": _num(hit.score, 1),
        "close": _num(hit.close, 4),
        "pivot": _num(hit.ceiling, 4),
        "dist_pct": _num(hit.pct_from_pivot * 100, 2),
        "base_weeks": int(hit.base_weeks),
        "base_depth_pct": _num(hit.base_depth * 100, 1),
        "touches": int(hit.touches),
        "stage": hit.stage_name,
        "tight": int(bool(hit.contraction.get("tight"))),
        "dryup": int(bool(hit.contraction.get("dryup"))),
        "rs_improving": int(bool(hit.rs.get("rs_improving"))),
        "rvol": _num(hit.rvol, 2),
        "buy_pivot": _num(hit.buy_pivot, 4),
        "stop": _num(hit.stop, 4),
        "stop_pct": _num(hit.stop_pct_from_pivot * 100, 2),
        "stop_wide": int(bool(hit.stop_wide)),
        "deep": int(bool(hit.deep)),
        "low_liquidity": int(bool(hit.low_liquidity)),
        "breakout_vol_ratio": _num(hit.breakout_vol_ratio, 2),
        "filters_failed": ",".join(hit.filters_failed),
        "notes": " | ".join(hit.notes),
    }


def fetch_names(tickers: list[str]) -> dict[str, str]:
    """Company names for the dashboard. A name that cannot be fetched is left out, never guessed."""
    names: dict[str, str] = {}
    for tk in tickers:
        try:
            info = yf.Ticker(tk).get_info()
            name = info.get("longName") or info.get("shortName")
        except Exception as exc:
            print(f"name lookup failed {tk}: {exc}", flush=True)
            continue
        if name:
            names[tk] = str(name)
    return names


def hit_series(hit: Hit, weekly: pd.DataFrame, name: str | None = None) -> dict | None:
    """Weekly candles, volume, SMA10w and SMA30w for the dashboard chart, from 16 weeks before the first touch."""
    start = pd.Timestamp(hit.first_touch) - pd.Timedelta(weeks=16)
    w = weekly.loc[weekly.index >= start]
    if len(w) < 12:
        w = weekly.tail(80)
    if w.empty:
        return None
    close = weekly["Close"]
    ma10, ma30 = sma(close, 10).reindex(w.index), sma(close, 30).reindex(w.index)
    return {
        "d": [t.strftime("%Y-%m-%d") for t in w.index],
        "o": [_num(v, 4) for v in w["Open"]],
        "h": [_num(v, 4) for v in w["High"]],
        "l": [_num(v, 4) for v in w["Low"]],
        "v": [_num(v, 0) for v in w["Volume"]],
        "name": name,
        "c": [_num(v, 4) for v in w["Close"]],
        "m10": [_num(v, 4) for v in ma10],
        "m30": [_num(v, 4) for v in ma30],
        "adv50": _num(hit.adv50, 0),
        "rs_10w_pct": _num(hit.rs.get("rs_10w", float("nan")) * 100, 1),
        "mas_ok": int(bool(hit.ma.get("mas_converge_or_flat"))),
        "ma30w_ok": int(bool(hit.ma.get("ma30w_ok"))),
        "first_touch": hit.first_touch,
    }


def missing_lines(coverage: dict) -> list[str]:
    missing = coverage.get("missing_list") or []
    return [f"חסרו נתונים ל-{len(missing)} סימולים: {', '.join(missing)}."] if missing else []


def build_payload(
    near: list[Hit], partial: list[Hit], broke: list[Hit], asof: str, coverage: dict, market: list[dict],
    data: dict[str, pd.DataFrame] | None = None, asof_ts: pd.Timestamp | None = None,
    names: dict[str, str] | None = None,
) -> dict:
    rows = (
        [hit_to_row(h, "near") for h in near]
        + [hit_to_row(h, "partial") for h in partial]
        + [hit_to_row(h, "breakout") for h in broke]
    )
    series: dict[str, dict] = {}
    if data is not None and asof_ts is not None:
        for h in [*near, *partial, *broke]:
            df = data.get(h.ticker)
            if df is None:
                continue
            ser = hit_series(h, to_weekly(slice_asof(df, asof_ts)), (names or {}).get(h.ticker))
            if ser:
                series[h.ticker] = ser
    return {
        "asof": asof,
        "series": series,
        "summary": summary_lines(near, broke, market) + missing_lines(coverage),
        "coverage": {k: coverage[k] for k in ("scanned", "fetched", "missing", "base_near")},
        "rows": rows,
    }


def resolve_asof(date_str: str | None, data: dict[str, pd.DataFrame]) -> pd.Timestamp:
    if date_str:
        return pd.Timestamp(date_str)
    # last date that appears commonly in the data (prefer TASE/US last complete)
    last_dates = []
    for df in data.values():
        if df is not None and not df.empty:
            last_dates.append(df.index.max())
    if not last_dates:
        return pd.Timestamp.now().normalize()
    # mode-ish: median of last dates, then floor
    mx = pd.Timestamp(max(last_dates))
    # "last completed trading day": a bar dated today may still be forming
    if mx.normalize() >= pd.Timestamp.now().normalize() and pd.Timestamp.now().hour < 23:
        earlier = [d for d in last_dates if pd.Timestamp(d).normalize() < pd.Timestamp.now().normalize()]
        if earlier:
            return pd.Timestamp(max(earlier))
    return mx


def pick_bench(ticker: str, benches: dict[str, pd.DataFrame]) -> pd.DataFrame | None:
    if ticker.endswith(".TA"):
        bench = benches.get(BENCH_TASE)
        if bench is not None and not bench.empty:
            return bench
    return benches.get(BENCH_US)


def main() -> None:
    parser = argparse.ArgumentParser(description="Base-near-breakout weekly scanner")
    parser.add_argument("--date", dest="date", default=None, help="As-of date YYYY-MM-DD")
    parser.add_argument("--html", dest="html", default=None, help="Output HTML path")
    parser.add_argument("--universe", dest="universe", default=None, help="Local file of symbols instead of the Google Sheet")
    parser.add_argument("--send", action="store_true", help="Send the PDF to Telegram (TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID)")
    parser.add_argument("--no-pdf", action="store_true", help="Skip PDF rendering")
    parser.add_argument("--refresh", action="store_true", help="Ignore price cache")
    parser.add_argument("--json-out", dest="json_out", default=None, help="Output JSON path (rows for the dashboard)")
    parser.add_argument("--top-charts", type=int, default=8, help="Weekly chart count for top candidates")
    args = parser.parse_args()

    universe = load_universe(args.universe)
    meta = {u["ticker"]: u for u in universe}
    tickers = [u["ticker"] for u in universe]

    if args.date:
        asof_req = pd.Timestamp(args.date)
        end = (asof_req + pd.Timedelta(days=2)).strftime("%Y-%m-%d")
    else:
        asof_req = None
        end = (pd.Timestamp.now() + pd.Timedelta(days=1)).strftime("%Y-%m-%d")
    start = (pd.Timestamp(end) - pd.DateOffset(years=HISTORY_YEARS)).strftime("%Y-%m-%d")

    fetch_list = list(dict.fromkeys(tickers + [BENCH_US, BENCH_TASE, "ENLT.TA"]))
    data, failed = fetch_prices(fetch_list, start, end, refresh=args.refresh)

    benches = {}
    for b in (BENCH_US, BENCH_TASE):
        if b in data:
            benches[b] = data[b]
        else:
            one = _download_one(b, start, end)
            if one is not None:
                benches[b] = one
                data[b] = one

    asof = resolve_asof(args.date, data)
    print(f"asof={asof.date()} start={start}", flush=True)

    # ENLT sanity (always)
    enlt_check = run_enlt_check(data, benches, meta)
    for item in enlt_check:
        hit = item.get("hit")
        if hit:
            print(
                f"ENLT_CHECK {item['date']} FLAG bucket={hit.bucket} score={hit.score} "
                f"close={hit.close:.0f} ceiling={hit.ceiling:.0f} dist={hit.pct_from_pivot*100:.1f}% "
                f"weeks={hit.base_weeks} depth={hit.base_depth*100:.1f}% stage={hit.stage_name}",
                flush=True,
            )
        else:
            print(f"ENLT_CHECK {item['date']} MISS {item.get('reason')}", flush=True)

    near: list[Hit] = []
    partial: list[Hit] = []     # passed base + proximity, failed exactly one pre-breakout filter
    broke: list[Hit] = []
    n_base_near = 0             # passed base + proximity (before the pre-breakout filters)
    scanned = 0
    fetched = 0
    missing = []
    for u in universe:
        tk = u["ticker"]
        df = data.get(tk)
        if df is None or df.empty or is_stale(df, asof):
            missing.append(tk)
            continue
        fetched += 1
        scanned += 1
        try:
            hit = analyze_ticker(tk, df, asof, u["lists"], u["tv"], pick_bench(tk, benches))
        except Exception as exc:
            print(f"analyze error {tk}: {exc}", flush=True)
            continue
        if not hit:
            continue
        if hit.bucket == "breakout":
            broke.append(hit)
            continue
        n_base_near += 1
        if not hit.filters_failed:
            near.append(hit)
        elif len(hit.filters_failed) == 1:
            partial.append(hit)

    # also count failed fetches that were in the universe
    for tk in tickers:
        if tk not in data and tk not in missing:
            missing.append(tk)

    near.sort(key=lambda h: -h.score)
    partial.sort(key=lambda h: -h.score)
    broke.sort(key=lambda h: -h.score)
    market = market_context(benches, asof)

    print(f"hits near={len(near)} breakout={len(broke)} fetched={fetched} missing={len(missing)}", flush=True)
    for h in near[:12]:
        print(
            f"NEAR {h.ticker:12} score={h.score:5.1f} dist={h.pct_from_pivot*100:+5.1f}% "
            f"weeks={h.base_weeks:3d} depth={h.base_depth*100:4.1f}% stage={h.stage_name} "
            f"tight={h.contraction.get('tight')} dry={h.contraction.get('dryup')} rs={h.rs.get('rs_improving')}",
            flush=True,
        )
    for h in broke[:8]:
        print(
            f"BO   {h.ticker:12} score={h.score:5.1f} dist={h.pct_from_pivot*100:+5.1f}% "
            f"weeks={h.base_weeks:3d} stage={h.stage_name}",
            flush=True,
        )

    # charts for top candidates
    CHART_DIR.mkdir(parents=True, exist_ok=True)
    chart_paths: dict[str, Path] = {}
    for h in near[: args.top_charts] + broke[: args.top_charts]:
        df = data.get(h.ticker)
        if df is None:
            continue
        daily = slice_asof(df, asof)
        weekly = to_weekly(daily)
        path = CHART_DIR / f"{h.ticker.replace('/', '_')}_{asof.strftime('%Y%m%d')}.png"
        saved = draw_weekly_chart(h, weekly, path)
        if saved is not None:
            chart_paths[h.ticker] = saved

    asof_str = asof.strftime("%Y-%m-%d")

    coverage = {
        "scanned": len(tickers),
        "fetched": fetched,
        "missing": len(missing),
        "missing_list": missing,
        "base_near": n_base_near,
    }
    html_doc = build_html(near, partial, broke, asof_str, coverage, enlt_check, chart_paths, market)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    json_path = Path(args.json_out) if args.json_out else OUT_DIR / f"base_scan_{asof_str.replace('-', '')}.json"
    names = fetch_names([h.ticker for h in [*near, *partial, *broke]])
    payload = build_payload(near, partial, broke, asof_str, coverage, market, data, asof, names)
    json_path.write_text(json.dumps(payload, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"wrote {json_path} rows={len(payload['rows'])}", flush=True)
    out = Path(args.html) if args.html else OUT_DIR / f"base_scan_{asof_str.replace('-', '')}.html"
    out.write_text(html_doc, encoding="utf-8")
    print(f"wrote {out} bytes={out.stat().st_size} charts={len(chart_paths)}", flush=True)

    pdf_path = None
    if not args.no_pdf:
        pdf_path = render_pdf(out)
    if args.send:
        if pdf_path is None:
            raise SystemExit("--send needs the PDF (remove --no-pdf / fix Chrome)")
        send_telegram(pdf_path, summary_text(near, broke, asof_str, market))


if __name__ == "__main__":
    main()
