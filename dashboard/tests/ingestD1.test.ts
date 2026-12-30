// dashboard/tests/ingestD1.test.ts
import { buildUpsertBatches, buildDeleteBatches, buildSubSectorBatches, ingestRows } from '../src/ingestD1.js';

const STAMP = '2026-07-07T23:45:00.000Z';

const row = {
  scanDate: '2026-06-29', ticker: 'ARM', region: 'US', sector: 'Semis',
  signal: 'pullback', signals: ['pullback', 'highVolume'], signalCount: 2,
  rvol: 3.6, athPct: -22, dayPct: 2.8, stage2: 1,
  distPivot: null, score: 90, price: 343, wr14: -18.5, avwapAthPct: 11.1,
};
const PARAMS_PER_ROW = 19;

describe('buildUpsertBatches', () => {
  it('produces INSERT OR REPLACE with 19 params per row (incl. wr14, avwap_ath_pct, w_stage, tech_tags + ingested_at)', () => {
    const batches = buildUpsertBatches([row as never], STAMP, 100);
    expect(batches).toHaveLength(1);
    expect(batches[0].sql).toMatch(/INSERT OR REPLACE INTO lean_signals/);
    expect(batches[0].sql).toMatch(/signals,signal_count/);
    expect(batches[0].sql).toMatch(/ingested_at/);
    expect(batches[0].sql).toMatch(/wr14,avwap_ath_pct,w_stage,tech_tags,ingested_at/);
    expect(batches[0].params).toHaveLength(PARAMS_PER_ROW);
    expect(batches[0].params[1]).toBe('ARM');
    // signals is stored as a comma-joined string; signal_count follows it
    expect(batches[0].params[5]).toBe('pullback,highVolume');
    expect(batches[0].params[6]).toBe(2);
    // wr14, then avwap_ath_pct, sit between price and the ingested_at stamp
    expect(batches[0].params[14]).toBe(-18.5);
    expect(batches[0].params[15]).toBe(11.1);
    // ingested_at is the last param of the row
    expect(batches[0].params[16]).toBeNull(); // w_stage absent on this row
    expect(batches[0].params[18]).toBe(STAMP);
  });
  it('writes tags comma-joined, null when there are none', () => {
    expect(buildUpsertBatches([{ ...row, techTags: ['lost21', 'lost50'] } as never], STAMP, 100)[0].params[17]).toBe('lost21,lost50');
    expect(buildUpsertBatches([{ ...row, techTags: [] } as never], STAMP, 100)[0].params[17]).toBeNull();
  });
  it('writes w_stage before the ingested_at stamp', () => {
    const batches = buildUpsertBatches([{ ...row, wStage: 4 } as never], STAMP, 100);
    expect(batches[0].params[16]).toBe(4);
  });
  it('splits into multiple batches by size', () => {
    const rows = Array.from({ length: 250 }, () => row);
    const batches = buildUpsertBatches(rows as never, STAMP, 100);
    expect(batches).toHaveLength(3); // 100 + 100 + 50
    expect(batches[2].params).toHaveLength(50 * PARAMS_PER_ROW);
  });
  it('writes wr14 as null when the row has none (reconstructed rows)', () => {
    const { wr14: _omitted, ...noWr } = row;
    const batches = buildUpsertBatches([noWr as never], STAMP, 100);
    expect(batches[0].params[14]).toBeNull();
  });
  it('writes avwap_ath_pct as null when the row has none (reconstructed rows, no volume series)', () => {
    const { avwapAthPct: _omitted, ...noAvwap } = row;
    const batches = buildUpsertBatches([noAvwap as never], STAMP, 100);
    expect(batches[0].params[15]).toBeNull();
    expect(batches[0].params[18]).toBe(STAMP);
  });
  it('default batch size stays under the 100-bound-param D1 cap', () => {
    const rows = Array.from({ length: 12 }, () => row);
    const batches = buildUpsertBatches(rows as never, STAMP);
    expect(batches.length).toBeGreaterThan(1);
    for (const b of batches) expect(b.params.length).toBeLessThanOrEqual(100);
  });
  it('one more row per batch would break the cap (why the default is 5, not 6)', () => {
    expect(6 * PARAMS_PER_ROW).toBeGreaterThan(100);
  });
});

describe('buildDeleteBatches', () => {
  it('emits one DELETE per distinct scan_date, sorted', () => {
    const rows = [
      { ...row, scanDate: '2026-06-30' },
      { ...row, scanDate: '2026-06-29' },
      { ...row, scanDate: '2026-06-30', ticker: 'NVDA' },
    ];
    const batches = buildDeleteBatches(rows as never, STAMP);
    expect(batches).toHaveLength(2);
    expect(batches[0].sql).toBe('DELETE FROM lean_signals WHERE scan_date = ? AND ingested_at IS NOT ?');
    expect(batches[0].params).toEqual(['2026-06-29', STAMP]);
    expect(batches[1].params).toEqual(['2026-06-30', STAMP]);
  });
  it('returns no batches for empty input', () => {
    expect(buildDeleteBatches([], STAMP)).toHaveLength(0);
  });
});

describe('ingestRows', () => {
  const cfg = { accountId: 'test', databaseId: 'test', apiToken: 'test' };
  const realFetch = global.fetch;
  afterEach(() => { global.fetch = realFetch; });

  function mockD1(respond: (sql: string) => { success: boolean; errors?: unknown }) {
    const sent: Array<{ sql: string; params: unknown[] }> = [];
    global.fetch = jest.fn(async (_url: unknown, init?: { body?: unknown }) => {
      const body = JSON.parse(String(init?.body)) as { sql: string; params: unknown[] };
      sent.push(body);
      return { ok: true, status: 200, json: async () => respond(body.sql), text: async () => '' };
    }) as unknown as typeof fetch;
    return sent;
  }

  it('deletes only after every insert, with the same stamp the inserts carry', async () => {
    const sent = mockD1(() => ({ success: true }));
    await ingestRows(Array.from({ length: 7 }, (_, i) => ({ ...row, ticker: `T${i}` })) as never, cfg);
    expect(sent.map((b) => b.sql.split(' ')[0])).toEqual(['INSERT', 'INSERT', 'DELETE']);
    expect(sent[2].params[1]).toBe(sent[0].params[18]);
  });

  it('throws and deletes nothing when D1 rejects an insert', async () => {
    const sent = mockD1((sql) => ({ success: !sql.startsWith('INSERT'), errors: ['rejected'] }));
    await expect(ingestRows([row] as never, cfg, STAMP)).rejects.toThrow('rejected');
    expect(sent.some((b) => b.sql.startsWith('DELETE'))).toBe(false);
  });

  it('retries a failed request once', async () => {
    let calls = 0;
    const sent = mockD1(() => (calls++ === 0 ? { success: false, errors: ['busy'] } : { success: true }));
    await ingestRows([row] as never, cfg, STAMP);
    expect(sent.map((b) => b.sql.split(' ')[0])).toEqual(['INSERT', 'INSERT', 'DELETE']);
  });
});

describe('buildSubSectorBatches', () => {
  it('writes nothing for an empty map, so the old labels stay', () => {
    expect(buildSubSectorBatches({})).toEqual([]);
  });

  it('replaces the table in batches under the parameter cap', () => {
    const map = Object.fromEntries(Array.from({ length: 95 }, (_, i) => [`T${i}`, 'IT']));
    const batches = buildSubSectorBatches(map);
    expect(batches[0].sql).toBe('DELETE FROM ticker_meta');
    expect(batches.slice(1).map((b) => b.params.length)).toEqual([80, 80, 30]);
  });
});
