// dashboard/src/baseScan.ts
import type { Query } from './query.js';

export type BaseBucket = 'near' | 'partial' | 'breakout';

export interface BaseScanRow {
  ticker: string; bucket: BaseBucket; sector: string | null; score: number | null;
  close: number | null; pivot: number | null; dist_pct: number | null;
  base_weeks: number | null; base_depth_pct: number | null; touches: number | null;
  stage: string | null; tight: number; dryup: number; rs_improving: number;
  rvol: number | null; buy_pivot: number | null; stop: number | null; stop_pct: number | null;
  stop_wide: number; deep: number; low_liquidity: number; breakout_vol_ratio: number | null;
  filters_failed: string | null; notes: string | null;
}

export interface BaseScanMetaRow {
  scan_date: string; summary: string | null;
  scanned: number | null; fetched: number | null; missing: number | null; base_near: number | null;
}

export interface BaseScanPayload {
  /** False until the first weekly scan has been pushed (tables missing or empty). */
  ready: boolean;
  asof: string | null;
  dates: string[];
  summary: string[];
  coverage: { scanned: number; fetched: number; missing: number; base_near: number } | null;
  rows: BaseScanRow[];
}

export const MAX_SCAN_DATES = 26; // half a year of weekly scans
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const EMPTY_PAYLOAD: BaseScanPayload = {
  ready: false, asof: null, dates: [], summary: [], coverage: null, rows: [],
};

export function isValidDate(s: string | null | undefined): s is string {
  return typeof s === 'string' && DATE_RE.test(s);
}

export function buildBaseScanDatesQuery(): Query {
  return { sql: `SELECT DISTINCT scan_date FROM base_scan ORDER BY scan_date DESC LIMIT ${MAX_SCAN_DATES}`, params: [] };
}

export function buildBaseScanRowsQuery(date: string): Query {
  return {
    sql: 'SELECT ticker,bucket,sector,score,close,pivot,dist_pct,base_weeks,base_depth_pct,touches,stage,'
      + 'tight,dryup,rs_improving,rvol,buy_pivot,stop,stop_pct,stop_wide,deep,low_liquidity,'
      + 'breakout_vol_ratio,filters_failed,notes FROM base_scan WHERE scan_date = ? ORDER BY score DESC',
    params: [date],
  };
}

export function buildBaseScanMetaQuery(date: string): Query {
  return {
    sql: 'SELECT scan_date,summary,scanned,fetched,missing,base_near FROM base_scan_meta WHERE scan_date = ?',
    params: [date],
  };
}

export function buildBaseScanSeriesQuery(date: string, ticker: string): Query {
  return { sql: 'SELECT series FROM base_scan_series WHERE scan_date = ? AND ticker = ?', params: [date, ticker] };
}

export function buildBaseScanAllSeriesQuery(date: string): Query {
  return { sql: 'SELECT ticker, series FROM base_scan_series WHERE scan_date = ?', params: [date] };
}

/** Ticker -> series for one scan; rows that cannot be parsed are left out. */
export function parseAllSeries(rows: readonly { ticker: string; series: string }[]): Record<string, BaseSeries> {
  const out: Record<string, BaseSeries> = {};
  for (const r of rows) {
    const s = parseSeries(r.series);
    if (s) out[r.ticker] = s;
  }
  return out;
}

/** Weekly chart series as stored by the scanner; null when the stored text is not usable. */
export interface BaseSeries {
  d: string[]; c: (number | null)[]; m10: (number | null)[]; m30: (number | null)[];
  adv50: number | null; rs_10w_pct: number | null; mas_ok: number; ma30w_ok: number; first_touch: string;
  /** Candles and volume; missing in scans stored before 2026-12-07. */
  o?: (number | null)[]; h?: (number | null)[]; l?: (number | null)[]; v?: (number | null)[];
  name?: string | null;
}

export function parseSeries(raw: string | null | undefined): BaseSeries | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<BaseSeries>;
    const ok = Array.isArray(v.d) && Array.isArray(v.c) && v.d.length === v.c.length
      && Array.isArray(v.m10) && v.m10.length === v.d.length && Array.isArray(v.m30) && v.m30.length === v.d.length;
    if (!ok) return null;
    const n = (v.d as string[]).length;
    const candles = [v.o, v.h, v.l, v.v].every((a) => Array.isArray(a) && a.length === n);
    if (!candles) { delete v.o; delete v.h; delete v.l; delete v.v; }
    return v as BaseSeries;
  } catch (e) {
    console.error('base_scan_series.series is not valid JSON', e);
    return null;
  }
}

/** The latest scan on or before the requested date (the oldest one if all are newer); latest when none is asked. */
export function pickDate(requested: string | null | undefined, dates: readonly string[]): string | undefined {
  if (!isValidDate(requested)) return dates[0];
  return dates.find((d) => d <= requested) ?? dates[dates.length - 1];
}

function parseSummary(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch (e) {
    console.error('base_scan_meta.summary is not valid JSON', e);
    return [];
  }
}

export function shapePayload(
  date: string, dates: string[], rows: BaseScanRow[], meta: BaseScanMetaRow | undefined,
): BaseScanPayload {
  return {
    ready: true,
    asof: date,
    dates,
    summary: parseSummary(meta?.summary),
    coverage: meta
      ? { scanned: meta.scanned ?? 0, fetched: meta.fetched ?? 0, missing: meta.missing ?? 0, base_near: meta.base_near ?? 0 }
      : null,
    rows,
  };
}
