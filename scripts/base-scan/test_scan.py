"""Synthetic-data tests for the base scanner (no network)."""
import numpy as np
import pandas as pd

import scan


def _weekly(highs, lows=None, vol=1000.0):
    idx = pd.date_range("2022-01-07", periods=len(highs), freq="W-FRI")
    h = np.array(highs, float)
    lo = np.array(lows if lows is not None else h * 0.95, float)
    c = (h + lo) / 2
    return pd.DataFrame({"Open": c, "High": h, "Low": lo, "Close": c, "Volume": vol}, index=idx)


def _ramp(n, lo=50.0, hi=80.0):
    """Strictly rising highs: no accidental flat-top cluster."""
    return list(np.linspace(lo, hi, n))


def test_find_ceiling_two_touches_far_apart():
    highs = _ramp(40)
    highs[10] = 100.0
    highs[26] = 99.5  # 16 weeks later, within 3%
    got = scan.find_ceiling(_weekly(highs))
    assert got is not None
    assert got["ceiling"] == 100.0
    assert got["touches_distinct"] == 2


def test_find_ceiling_ignores_lone_spike():
    highs = _ramp(60)
    highs[5] = 150.0  # lone spike, dropped
    highs[20] = 100.0
    highs[40] = 99.0  # real ceiling, 20 weeks apart
    got = scan.find_ceiling(_weekly(highs))
    assert got is not None
    assert got["ceiling"] == 100.0


def test_find_ceiling_rejects_single_touch():
    highs = _ramp(40)
    highs[20] = 100.0
    assert scan.find_ceiling(_weekly(highs)) is None


def test_contraction_uses_whole_base_average():
    high = np.array([110.0] * 20 + [102.0] * 6)
    low = np.array([100.0] * 20 + [98.0] * 6)
    w = _weekly(high, low)
    out = scan.contraction_and_volume(w, w.index[0])
    assert bool(out["tight"])
    assert out["contraction_ratio"] < 0.8


def test_no_contraction_when_range_not_smaller():
    w = _weekly([105.0] * 26, [100.0] * 26)
    assert not bool(scan.contraction_and_volume(w, w.index[0])["tight"])


def test_dryup_needs_recent_volume_below_85pct():
    w = _weekly([100] * 26)
    w.loc[w.index[-6:], "Volume"] = 500.0
    assert bool(scan.contraction_and_volume(w, w.index[0])["dryup"])
    w.loc[w.index[-6:], "Volume"] = 1000.0
    assert not bool(scan.contraction_and_volume(w, w.index[0])["dryup"])


def test_breakout_volume_ratio():
    idx = pd.bdate_range("2025-01-01", periods=80)
    vol = np.full(80, 100.0)
    vol[-3] = 400.0
    d = pd.DataFrame({"Open": 1, "High": 1, "Low": 1, "Close": 1, "Volume": vol}, index=idx)
    assert scan.breakout_volume_ratio(d) == 4.0


def test_universe_skips_indices_and_duplicates(tmp_path):
    f = tmp_path / "u.txt"
    f.write_text("AAPL,ENLT.TA,TA125.TA,^GSPC,AAPL")
    got = {u["ticker"] for u in scan.load_universe(str(f))}
    assert got == {"AAPL", "ENLT.TA"}


def test_push_d1_statements_replace_the_scan_date_and_bind_every_column():
    import push_d1

    payload = {
        "asof": "2026-12-05",
        "summary": ["שורה"],
        "coverage": {"scanned": 10, "fetched": 9, "missing": 1, "base_near": 2},
        "rows": [{"ticker": "AAA", "bucket": "near", "score": 71.0, "base_weeks": 30}],
    }
    stmts = push_d1.build_statements(payload, "2026-12-05T18:00:00Z")
    sqls = [s for s, _ in stmts]
    assert sqls[-2].startswith("INSERT INTO base_scan (")
    assert any(s == "DELETE FROM base_scan WHERE scan_date = ?" for s in sqls)
    insert_sql, params = next((s, p) for s, p in stmts if s.startswith("INSERT INTO base_scan ("))
    assert insert_sql.count("?") == len(params) == len(push_d1.ROW_COLS) + 2
    assert params[0] == "2026-12-05" and params[1] == "AAA" and params[-1] == "2026-12-05T18:00:00Z"
    assert all(len(p) <= 100 for _, p in stmts)
