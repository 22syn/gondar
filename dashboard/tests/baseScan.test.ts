// dashboard/tests/baseScan.test.ts
import {
  buildBaseScanDatesQuery, buildBaseScanRowsQuery, buildBaseScanMetaQuery,
  pickDate, isValidDate, shapePayload, MAX_SCAN_DATES, type BaseScanRow,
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
  it('uses a requested date only if it exists', () => {
    expect(pickDate('2026-11-28', dates)).toBe('2026-11-28');
    expect(pickDate('2026-01-01', dates)).toBe('2026-12-05');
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
