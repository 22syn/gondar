// Made-up data that fills every tab.
import { DAY_A, DAY_B, day, row } from './run.mjs';

const dates = Array.from({ length: 70 }, (_, i) => new Date(Date.parse('2026-10-20') + i * 86400000).toISOString().slice(0, 10));
const closes = dates.map((_, i) => 100 + i / 2 + Math.sin(i / 3) * 4);
export const series = {
  d: dates, o: closes.map((c) => c - 1), h: closes.map((c) => c + 2), l: closes.map((c) => c - 2), c: closes,
  v: dates.map((_, i) => 1000 + (i % 7) * 300), m10: closes, m30: closes.map((c) => c - 5),
};

const base = (ticker, bucket, extra = {}) => ({
  ticker, bucket, sector: 'Industrials', score: 80, close: 134.5, pivot: 138, buy_pivot: 138.1, dist_pct: -2.5,
  base_weeks: 14, base_depth_pct: 18, stage: '2A', tight: 1, dryup: 1, rs_improving: 1, rvol: 1.3, stop: 127, stop_pct: -8,
  breakout_vol_ratio: bucket === 'breakout' ? 1.8 : null, ...extra,
});

const market = (scan_date) => ({
  scan_date, warn_count: 1, spx_close: 6100, spx_support: 5950, spx_dist_sma150: 6.2, spx_dist_sma200: 8,
  rsp_close: 182.4, rsp_slope21: 1.1, s5fi: 61, s5th: 66, vix: 15.2, xlp_spx_ratio: 0.013, xlp_spx_slope21: -1.2,
  xly_xlp_ratio: 2.5, xly_xlp_slope21: 1.4, universe_breadth: 55, universe_breadth_n: 300, breadth_spread: 6,
  spy_wr_1w: -30, spy_wr_1d: -45, qqq_wr_1w: -25, qqq_wr_1d: -85,
  pct: { spx_dist_sma150: 60, rsp_slope21: 40, vix: 55, xlp_spx_slope21: 30, xly_xlp_slope21: 45, s5fi: 92, universe_breadth: 50, breadth_spread: 50 },
});

export const full = {
  '/api/summary': [day(DAY_B, { total: 3, setup_full: 1, rs90: 1 }), day(DAY_A)],
  '/api/signals': [
    row('AAA', { w_stage: 2, tech_tags: 'reclaim21,pocketPivot', rs: 96, sector: 'Information Technology' }),
    row('BBBB.TA', { w_stage: 4, tech_tags: 'lost50', signals: 'pullback,highVolume', signal_count: 2, score: 55, rs: 62, region: 'TASE' }),
    row('CCC', { signal: 'breakout', signals: 'breakout', graduated_from: 'nearBreakout', score: 40, streak: 3 }),
  ],
  '/api/subsectors': { AAA: 'Semiconductor Equipment' },
  '/api/market-context': [market(DAY_A), market(DAY_B)],
  '/api/watchlist': {
    updatedAt: DAY_B,
    watchlists: { 'List - Breakouts': [{ ticker: 'AAA', signalDate: DAY_A }], 'List - Near': [{ ticker: 'DDD', signalDate: DAY_A }] },
  },
  '/api/base-scan': {
    ready: true, asof: DAY_A, dates: [DAY_A], summary: ['סיכום לדוגמה של הסריקה השבועית'],
    coverage: { base_near: 4, fetched: 590, scanned: 600 },
    rows: [base('AAA', 'near'), base('EEE', 'partial', { filters_failed: 'volume' }), base('FFF', 'breakout')],
  },
  '/api/base-scan-series': (url) => ({
    body: url.searchParams.get('ticker') ? series : { series: { AAA: series, EEE: series, FFF: series } },
  }),
  '/api/signal-series': series,
};
