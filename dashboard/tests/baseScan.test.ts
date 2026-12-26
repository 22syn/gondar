// dashboard/tests/baseScan.test.ts
import {
  buildBaseScanDatesQuery, buildBaseScanRowsQuery, buildBaseScanMetaQuery,
  pickDate, isValidDate, shapePayload, buildBaseScanSeriesQuery, parseSeries, parseAllSeries, MAX_SCAN_DATES, type BaseScanRow,
} from '../src/baseScan.js';

describe('base-scan queries', () => {
  it('lists recent scan dates, newest first, bounded', () => {
    const q = buildBaseScanDatesQuery();
    expect(q.sql).toMatch(/FROM base_scan ORDER BY scan_date DESC LIMIT 26$/);
    expect(MAX_SCAN_DATES).toBe(26);
  });
  it('binds the date and never touches lean_signals', () => {
    for (const q of [buildBaseScanRowsQuery('2026-12-05'), buildBaseScanMetaQuery('2026-12-05')]) {
      expect(q.params).toEqual(['2026-12-05']);
      expect(q.sql).not.toMatch(/lean_signals/);
      expect(q.sql).not.toContain('2026-12-05');
    }
  });
});

describe('pickDate', () => {
  const dates = ['2026-12-05', '2026-11-28'];
  it('takes the latest scan on or before the requested date', () => {
    expect(pickDate('2026-11-28', dates)).toBe('2026-11-28');
    expect(pickDate('2026-12-03', dates)).toBe('2026-11-28');
    expect(pickDate('2026-12-31', dates)).toBe('2026-12-05');
    expect(pickDate('2026-01-01', dates)).toBe('2026-11-28');
  });
  it('rejects malformed input and falls back to the latest', () => {
    expect(isValidDate("2026-12-05' OR '1'='1")).toBe(false);
    expect(pickDate("x' OR '1'='1", dates)).toBe('2026-12-05');
  });
  it('returns undefined when there are no scans', () => {
    expect(pickDate(null, [])).toBeUndefined();
  });
});

describe('shapePayload', () => {
  const row = { ticker: 'AAA', bucket: 'near' } as BaseScanRow;
  it('parses the summary and coverage', () => {
    const p = shapePayload('2026-12-05', ['2026-12-05'], [row], {
      scan_date: '2026-12-05', summary: '["שורה א","שורה ב"]', scanned: 715, fetched: 704, missing: 11, base_near: 62,
    });
    expect(p.ready).toBe(true);
    expect(p.summary).toEqual(['שורה א', 'שורה ב']);
    expect(p.coverage).toEqual({ scanned: 715, fetched: 704, missing: 11, base_near: 62 });
  });
  it('survives a corrupt summary without throwing', () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const p = shapePayload('d', ['d'], [], { scan_date: 'd', summary: '{not json', scanned: 1, fetched: 1, missing: 0, base_near: 0 });
    expect(p.summary).toEqual([]);
    spy.mockRestore();
  });
  it('has null coverage when the meta row is missing', () => {
    expect(shapePayload('d', ['d'], [], undefined).coverage).toBeNull();
  });
});

describe('base-scan series', () => {
  it('binds date and ticker', () => {
    const q = buildBaseScanSeriesQuery('2026-12-05', "A' OR '1'='1");
    expect(q.params).toEqual(['2026-12-05', "A' OR '1'='1"]);
    expect(q.sql).not.toContain('OR');
  });
  it('parses a consistent series and rejects mismatched lengths or junk', () => {
    const ok = JSON.stringify({ d: ['2026-12-04'], c: [10], m10: [null], m30: [null], first_touch: '2026-01-02' });
    expect(parseSeries(ok)?.c).toEqual([10]);
    expect(parseSeries(JSON.stringify({ d: ['a', 'b'], c: [1], m10: [], m30: [] }))).toBeNull();
    expect(parseSeries('not json')).toBeNull();
    expect(parseSeries(null)).toBeNull();
  });
});

describe('base-scan candles', () => {
  const base = { d: ['a', 'b'], c: [1, 2], m10: [1, 2], m30: [1, 2] };
  it('keeps candles only when all four arrays match the dates', () => {
    const full = { ...base, o: [1, 2], h: [1, 2], l: [1, 2], v: [1, 2] };
    expect(parseSeries(JSON.stringify(full))?.h).toEqual([1, 2]);
    expect(parseSeries(JSON.stringify({ ...full, v: [1] }))?.h).toBeUndefined();
    expect(parseSeries(JSON.stringify(base))?.c).toEqual([1, 2]);
  });
  it('maps rows by ticker and drops the unusable ones', () => {
    const got = parseAllSeries([{ ticker: 'A', series: JSON.stringify(base) }, { ticker: 'B', series: 'junk' }]);
    expect(Object.keys(got)).toEqual(['A']);
  });
});
