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


def test_breakout_volume_ratio_is_the_breakout_day_not_the_loudest_day():
    idx = pd.bdate_range("2025-01-01", periods=80)
    close = np.full(80, 9.0)
    close[-4:] = 11.0                 # breaks the ceiling of 10 on day -4
    vol = np.full(80, 100.0)
    vol[-4] = 120.0
    vol[-2] = 900.0                   # louder, but not the breakout day
    d = pd.DataFrame({"Open": close, "High": close, "Low": close, "Close": close, "Volume": vol}, index=idx)
    assert scan.breakout_volume_ratio(d, 10.0, idx[-10]) == 1.2
    assert np.isnan(scan.breakout_volume_ratio(d, 12.0, idx[-10]))


def _daily_from_weekly_closes(closes, breakout_volume=1000.0):
    """One flat week of daily bars per weekly close; High = Close * 1.01."""
    idx = pd.bdate_range("2018-01-01", periods=len(closes) * 5)
    c = np.repeat(np.array(closes, float), 5)
    d = pd.DataFrame({"Open": c, "High": c * 1.01, "Low": c * 0.99, "Close": c, "Volume": 1000.0}, index=idx)
    d.loc[d.index[-5], "Volume"] = breakout_volume
    return d


def _flat_top(last, base_len=60, run_up=60):
    """Run-up, a base under 101 (two touches of close 100), then the given last weekly close."""
    base = list(np.linspace(94.0, 96.0, base_len))   # gently rising, a flat tie would read as stage 3
    base[2] = 100.0
    base[30] = 100.0
    return list(np.linspace(60, 94, run_up)) + base + [last]


def _analyze(closes, **kw):
    d = _daily_from_weekly_closes(closes, **kw)
    return scan.analyze_ticker("T", d, d.index[-1], [], "T", None)


def test_only_a_high_volume_breakout_is_stage_2a():
    strong = _analyze(_flat_top(104.0), breakout_volume=3000.0)
    weak = _analyze(_flat_top(104.0), breakout_volume=1000.0)
    assert strong.bucket == weak.bucket == "breakout"
    assert strong.stage_name == "2A"
    assert weak.stage_name != "2A"


def test_breakout_that_fell_back_under_the_pivot_is_dropped():
    assert _analyze(_flat_top(104.0)[:-1] + [104.0, 97.0]) is None


def test_base_is_never_longer_than_the_maximum():
    closes = [100.0] + list(np.linspace(60, 93, 40)) + list(np.linspace(94, 96, 300)) + [97.0]
    closes[-250] = closes[-100] = 100.0
    hit = _analyze(closes)
    assert hit is not None
    assert hit.base_weeks <= scan.MAX_BASE_WEEKS


def test_stacked_uptrend_alone_is_not_converging_or_flat():
    d = _daily_from_weekly_closes(list(np.linspace(50, 200, 80)))
    ma = scan.ma_state(d, scan.to_weekly(d))
    assert ma["stacked"] and not ma["mas_converge_or_flat"]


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
        "series": {"AAA": {"d": ["2026-12-04"], "c": [10.0], "m10": [None], "m30": [None]}},
    }
    stmts = push_d1.build_statements(payload, "2026-12-05T18:00:00Z")
    sqls = [s for s, _ in stmts]
    assert sqls[-1].startswith("INSERT INTO base_scan_meta")
    assert sqls[-2].startswith("INSERT INTO base_scan_series")
    assert any(q.startswith("INSERT INTO base_scan (") for q in sqls)
    assert any(s == "DELETE FROM base_scan WHERE scan_date = ?" for s in sqls)
    insert_sql, params = next((s, p) for s, p in stmts if s.startswith("INSERT INTO base_scan ("))
    assert insert_sql.count("?") == len(params) == len(push_d1.ROW_COLS) + 2
    assert params[0] == "2026-12-05" and params[1] == "AAA" and params[-1] == "2026-12-05T18:00:00Z"
    assert all(len(p) <= 100 for _, p in stmts)


def _market(rally_pct, rally_vol=None, drop_to=88.0, vol=1000.0):
    """Daily index: 60 rising sessions to a 100 peak, 10 falling to `drop_to`, then the given rally path."""
    closes = list(np.linspace(80, 100, 60)) + list(np.linspace(100, drop_to, 11)[1:])
    for pct in rally_pct:
        closes.append(closes[-1] * (1 + pct / 100))
    vols = [vol] * (len(closes) - len(rally_pct)) + list(rally_vol if rally_vol is not None else [vol] * len(rally_pct))
    idx = pd.bdate_range("2026-01-02", periods=len(closes))
    c = np.array(closes, float)
    return pd.DataFrame({"Open": c, "High": c * 1.005, "Low": c * 0.995, "Close": c, "Volume": vols}, index=idx)


def test_ftd_confirmed_on_day_5_with_higher_volume():
    f = scan.follow_through_day(_market([0.3, 0.2, 0.2, 0.3, 1.6], [1000, 1000, 1000, 1000, 1500]))
    assert f["state"] == "ftd" and f["ftd_day"] == 5 and f["vol_ok"] is True
    assert f["dd_pct"] > 7
    assert "FTD אושר" in scan.ftd_text(f)


def test_big_gain_before_day_4_is_not_a_ftd():
    f = scan.follow_through_day(_market([0.3, 2.0, 0.1], [1000, 1800, 1000]))
    assert f["state"] == "attempt" and f["rally_day"] == 3


def test_gain_on_lower_volume_is_not_a_ftd():
    f = scan.follow_through_day(_market([0.3, 0.2, 0.2, 0.3, 1.6], [1000, 1000, 1000, 1000, 900]))
    assert f["state"] == "attempt" and f["rally_day"] == 5


def test_rally_attempt_expires_after_day_10():
    f = scan.follow_through_day(_market([0.2] * 12))
    assert f["state"] == "expired" and f["rally_day"] == 12


def test_new_low_restarts_the_day_count():
    f = scan.follow_through_day(_market([0.3, 0.4, 0.3, -3.0, 0.5, 1.6], [1000] * 4 + [1000, 1500]))
    assert f["state"] == "attempt"
    assert f["rally_day"] == 2  # counted from the first up close after the NEW low
    assert f["trough_date"] > f["peak_date"]


def test_ftd_state_bottoming_none_and_no_volume():
    assert scan.follow_through_day(_market([]))["state"] == "bottoming"
    assert scan.follow_through_day(_market([0.3, 0.2, 0.2, 0.3, 1.6], drop_to=95.0))["state"] == "none"
    rising = _market([])
    rising["Close"] = np.linspace(80, 120, len(rising))
    rising["Low"] = rising["Close"] * 0.995
    assert scan.follow_through_day(rising)["state"] == "none"
    nov = scan.follow_through_day(_market([0.3, 0.2, 0.2, 0.3, 1.6], vol=0.0, rally_vol=[0] * 5))
    assert nov["state"] == "ftd" and nov["vol_ok"] is None
    assert "ללא אימות נפח" in scan.ftd_text(nov)


def test_gain_below_threshold_is_not_a_ftd_even_on_higher_volume():
    f = scan.follow_through_day(_market([0.3, 0.2, 0.2, 0.3, 1.0], [1000, 1000, 1000, 1000, 1500]))
    assert f["state"] == "attempt" and f["rally_day"] == 5


def test_hit_series_covers_the_base_with_moving_averages():
    from types import SimpleNamespace

    weekly = _weekly(_ramp(80))
    first_touch = weekly.index[40].strftime("%Y-%m-%d")
    hit = SimpleNamespace(first_touch=first_touch, adv50=12345.6, rs={"rs_10w": 0.052},
                          ma={"mas_converge_or_flat": True, "ma30w_ok": False})
    ser = scan.hit_series(hit, weekly)
    assert ser["d"][0] == weekly.index[24].strftime("%Y-%m-%d")      # 16 weeks before the first touch
    assert ser["d"][-1] == weekly.index[-1].strftime("%Y-%m-%d")
    assert len(ser["d"]) == len(ser["c"]) == len(ser["m10"]) == len(ser["m30"]) == 56
    assert ser["m30"][-1] == round(float(weekly["Close"].tail(30).mean()), 4)
    assert (ser["adv50"], ser["rs_10w_pct"], ser["mas_ok"], ser["ma30w_ok"]) == (12346.0, 5.2, 1, 0)


def test_rs_points_are_linear_between_floor_and_cap_and_safe_on_missing():
    assert scan.rs_points(-0.20) == 0.0
    assert scan.rs_points(0.50) == scan.RS_POINTS_MAX
    assert round(scan.rs_points(0.10), 2) == round(scan.RS_POINTS_MAX * 0.5, 2)   # midpoint of -5%..+25%
    assert scan.rs_points(float("nan")) == 0.0 and scan.rs_points(None) == 0.0
    assert scan.rs_points(0.15) > scan.rs_points(0.05)


def test_stronger_rs_always_scores_higher_all_else_equal():
    from types import SimpleNamespace as NS

    def hit(rs10):
        return NS(bucket="near", pct_from_pivot=-0.05, base_weeks=40,
                  base_depth=0.2, touches=3, ma={}, contraction={}, rs={"rs_10w": rs10, "rs_improving": rs10 > 0},
                  stage_name="2", stage=2, stop_wide=False, stop_pct_from_pivot=0.04, deep=False, low_liquidity=False, prior_up=float("nan"))
    assert scan.score_hit(hit(0.20)) > scan.score_hit(hit(0.05)) > scan.score_hit(hit(-0.10))


def _score(**kw):
    from types import SimpleNamespace as NS
    base = dict(bucket="near", pct_from_pivot=-0.08, base_weeks=40, base_depth=0.2, touches=3, ma={},
                contraction={}, rs={}, stage_name="2", stage=2, stop_wide=False, stop_pct_from_pivot=0.04,
                deep=False, low_liquidity=False, prior_up=0.0)
    return scan.score_hit(NS(**{**base, **kw}))


def test_shorter_bases_outrank_long_ones():
    assert _score(base_weeks=20) > _score(base_weeks=50) > _score(base_weeks=150)


def test_prior_uptrend_and_closeness_to_the_pivot_raise_the_score():
    assert _score(prior_up=0.31) > _score(prior_up=0.29) == _score(prior_up=float("nan"))
    assert _score(pct_from_pivot=-0.05) - _score(pct_from_pivot=-0.06) >= 8


def test_prior_uptrend_measures_the_weeks_before_the_base():
    w = _weekly([100.0] * 60)
    w.loc[w.index[:26], "Close"] = np.linspace(50, 75, 26)
    assert scan.prior_uptrend(w, w.index[26]) == 0.5
    assert np.isnan(scan.prior_uptrend(w, w.index[10]))


def test_prior_uptrend_is_tagged_and_converging_averages_no_longer_filter():
    hit = _analyze(_flat_top(97.0))
    assert hit is not None and hit.bucket == "near"
    assert "ממוצעים לא מתכנסים" not in hit.filters_failed
    assert (scan.PRIOR_UPTREND_NOTE in hit.notes) == (hit.prior_up >= 0.30)
    d = _daily_from_weekly_closes(_flat_top(97.0))
    hit.ma["mas_converge_or_flat"] = False
    real = scan.ma_state
    scan.ma_state = lambda daily, weekly: {**real(daily, weekly), "mas_converge_or_flat": False}
    try:
        again = scan.analyze_ticker("T", d, d.index[-1], [], "T", None)
    finally:
        scan.ma_state = real
    assert again.filters_failed == hit.filters_failed


def test_long_base_penalty_is_graded_and_skips_breakouts():
    got = [scan.long_base_penalty("near", w) for w in (65, 66, 104, 105, 156, 157)]
    assert got == [0, 8, 8, 16, 16, 24]
    assert scan.long_base_penalty("breakout", 250) == 0
    assert round(_score(base_weeks=100) - _score(base_weeks=200), 1) == 16.0
    assert _score(bucket="breakout", pct_from_pivot=0.02, base_weeks=100) == \
        _score(bucket="breakout", pct_from_pivot=0.02, base_weeks=200)
