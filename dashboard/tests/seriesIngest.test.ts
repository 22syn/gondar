import { buildSeriesBatch } from '../src/ingestD1.js';

describe('buildSeriesBatch', () => {
  const entry = { ticker: 'AAA', d: ['2026-01-02', '2026-01-05'], o: [1, 2], h: [1, 2], l: [1, 2], c: [1, 2], v: [1, 2] };

  it('stores the last bar date and the series without the ticker', () => {
    const b = buildSeriesBatch(entry);
    expect(b.params.slice(0, 2)).toEqual(['AAA', '2026-01-05']);
    expect(JSON.parse(b.params[2] as string)).not.toHaveProperty('ticker');
  });

  it('never lets an older run overwrite a newer series', () => {
    expect(buildSeriesBatch(entry).sql).toContain('WHERE excluded.last_date >= signal_series.last_date');
  });
});
