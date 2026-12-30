/**
 * rs_daily ingest — exact SQL and batch shape, not just "it produces rows".
 *
 * These assertions started life as a byte-identical parity contract with what
 * the Smart pipeline on `main` wrote. That parity was deliberately broken on
 * 2026-08-17 by adding a `price` column (see the module header for why), so the
 * expected shape below is now 5 columns (price, ingested_at) at batch size 20. The assertions stay
 * exact for the same original reason: a refactor that quietly changes this SQL
 * changes what the dashboard reads, and this test is what says so.
 */
import {
    buildRsRows,
    buildRsBatches,
    buildRsSchemaBatches,
    ingestRsToD1,
    isDuplicateColumnError,
} from '../src/utils/rsD1Ingest.js';
import type { StockData } from '../src/types/index.js';

function stock(ticker: string, rsPercentile?: number, lastPrice?: number): StockData {
    return { ticker, rsPercentile, lastPrice } as StockData;
}

describe('buildRsRows', () => {
    it('keeps only stocks with a computed percentile', () => {
        const rows = buildRsRows(
            [stock('AAA', 90, 12.5), stock('BBB', undefined, 99), stock('CCC', 0, 3)],
            '2026-08-07'
        );
        expect(rows).toEqual([
            { scanDate: '2026-08-07', ticker: 'AAA', rs: 90, price: 12.5 },
            // rs 0 is a real percentile (weakest stock), NOT a missing value —
            // a truthiness filter here would silently drop the whole bottom rank.
            { scanDate: '2026-08-07', ticker: 'CCC', rs: 0, price: 3 },
        ]);
    });

    it('returns an empty array when nothing has a percentile', () => {
        expect(buildRsRows([stock('AAA'), stock('BBB')], '2026-08-07')).toEqual([]);
    });

    it('writes price null — not 0 — when a ranked stock has no close', () => {
        // 0 would render as a real -100% in the dashboard's since-signal maths;
        // null is what makes it show "no current price" instead.
        const [row] = buildRsRows([stock('AAA', 50)], '2026-08-07');
        expect(row!.price).toBeNull();
    });
});

describe('buildRsBatches', () => {
    it('creates the table even when there are no rows', () => {
        const batches = buildRsBatches([], 'STAMP');
        expect(batches).toHaveLength(1);
        expect(batches[0]!.sql).toContain('CREATE TABLE IF NOT EXISTS rs_daily');
        expect(batches[0]!.params).toEqual([]);
    });

    it('deletes older rows of the scan_date only after every insert, keyed on the run stamp', () => {
        // The Lean scan runs twice on weekdays (20:15 primary, 23:45 settled
        // close). The second run replaces the first, and an insert that fails
        // must stop before anything is deleted.
        const stocks = Array.from({ length: 45 }, (_, i) => stock(`T${i}`, i));
        const batches = buildRsBatches(buildRsRows(stocks, '2026-08-07'), 'STAMP');
        expect(batches.map((b) => b.sql.split(' ')[0])).toEqual(['CREATE', 'INSERT', 'INSERT', 'INSERT', 'DELETE']);
        expect(batches.at(-1)).toEqual({
            sql: 'DELETE FROM rs_daily WHERE scan_date = ? AND ingested_at IS NOT ?',
            params: ['2026-08-07', 'STAMP'],
        });
    });

    it('chunks inserts at 20 rows to stay under D1’s 100-bound-param cap', () => {
        const stocks = Array.from({ length: 633 }, (_, i) => stock(`T${i}`, i % 101));
        const batches = buildRsBatches(buildRsRows(stocks, '2026-08-07'), 'STAMP');
        const inserts = batches.filter((b) => b.sql.startsWith('INSERT'));

        expect(inserts).toHaveLength(Math.ceil(633 / 20)); // 32
        for (const b of inserts) {
            expect(b.params.length).toBeLessThanOrEqual(100);
            expect(b.params.length % 5).toBe(0);
        }
        expect(inserts.reduce((n, b) => n + b.params.length / 5, 0)).toBe(633);
    });

    it('emits one DELETE per distinct scan_date', () => {
        const rows = [
            { scanDate: '2026-08-06', ticker: 'AAA', rs: 10, price: 1 },
            { scanDate: '2026-08-07', ticker: 'AAA', rs: 20, price: 2 },
            { scanDate: '2026-08-07', ticker: 'BBB', rs: 30, price: 3 },
        ];
        const deletes = buildRsBatches(rows, 'STAMP').filter((b) => b.sql.startsWith('DELETE'));
        expect(deletes.map((d) => d.params[0]).sort()).toEqual(['2026-08-06', '2026-08-07']);
    });

    it('writes exactly (scan_date, ticker, rs, price, ingested_at) in that order', () => {
        const batches = buildRsBatches([
            { scanDate: '2026-08-07', ticker: 'AAA', rs: 77, price: 42.5 },
        ], 'STAMP');
        const insert = batches.find((b) => b.sql.startsWith('INSERT'))!;
        expect(insert.sql).toBe(
            'INSERT OR REPLACE INTO rs_daily (scan_date,ticker,rs,price,ingested_at) VALUES (?,?,?,?,?)'
        );
        expect(insert.params).toEqual(['2026-08-07', 'AAA', 77, 42.5, 'STAMP']);
    });

    it('declares price and ingested_at on the CREATE, for databases that do not exist yet', () => {
        expect(buildRsBatches([], 'STAMP')[0]!.sql).toContain('price REAL');
        expect(buildRsBatches([], 'STAMP')[0]!.sql).toContain('ingested_at TEXT');
    });
});

describe('schema migration', () => {
    it('CREATEs then ALTERs — the CREATE alone cannot add columns to an existing table', () => {
        const [create, alter, alterStamp] = buildRsSchemaBatches();
        expect(create!.sql).toContain('CREATE TABLE IF NOT EXISTS rs_daily');
        expect(create!.sql).toContain('price REAL');
        expect(alter!.sql).toBe('ALTER TABLE rs_daily ADD COLUMN price REAL');
        expect(alter!.params).toEqual([]);
        expect(alterStamp!.sql).toBe('ALTER TABLE rs_daily ADD COLUMN ingested_at TEXT');
    });

    it('swallows only duplicate-column; a real failure must still surface', () => {
        // Every run after the first hits the duplicate-column path, so it has to
        // be benign — but swallowing anything else would hide a broken ingest
        // behind a green scan, which is exactly the failure this guards.
        expect(isDuplicateColumnError('duplicate column name: price')).toBe(true);
        expect(isDuplicateColumnError('SQLITE_ERROR: duplicate column')).toBe(true);
        expect(isDuplicateColumnError('Authentication error')).toBe(false);
        expect(isDuplicateColumnError('no such table: rs_daily')).toBe(false);
        expect(isDuplicateColumnError('network timeout')).toBe(false);
    });
});

/** Mocked D1. `respond` decides each answer from the SQL; every request's SQL is recorded. */
function mockD1(respond: (sql: string) => { success: boolean; errors?: unknown }): string[] {
    const sent: string[] = [];
    global.fetch = jest.fn(async (_url: unknown, init?: { body?: unknown }) => {
        const { sql } = JSON.parse(String(init?.body)) as { sql: string };
        sent.push(sql);
        return { ok: true, status: 200, json: async () => respond(sql), text: async () => '' };
    }) as unknown as typeof fetch;
    return sent;
}

describe('ingestRsToD1', () => {
    const realFetch = global.fetch;
    const savedEnv = process.env;
    beforeEach(() => {
        process.env = { ...savedEnv, CF_ACCOUNT_ID: 'test', D1_DATABASE_ID: 'test', CF_API_TOKEN: 'test' };
    });
    afterEach(() => {
        process.env = savedEnv;
        global.fetch = realFetch;
    });

    it('returns false and deletes nothing when D1 rejects an insert', async () => {
        const sent = mockD1((sql) => ({ success: !sql.startsWith('INSERT'), errors: ['rejected'] }));
        await expect(ingestRsToD1([stock('AAA', 50, 1)], '2026-08-07')).resolves.toBe(false);
        expect(sent.some((q) => q.startsWith('INSERT'))).toBe(true);
        expect(sent.some((q) => q.startsWith('DELETE'))).toBe(false);
    });

    it('retries a failed request once, then reports success', async () => {
        let failures = 0;
        const sent = mockD1((sql) =>
            sql.startsWith('INSERT') && failures++ === 0 ? { success: false, errors: ['busy'] } : { success: true });
        await expect(ingestRsToD1([stock('AAA', 50, 1)], '2026-08-07')).resolves.toBe(true);
        expect(sent.filter((q) => q.startsWith('INSERT'))).toHaveLength(2);
        expect(sent.at(-1)).toMatch(/^DELETE/);
    });

    it('does not retry the expected duplicate-column answer', async () => {
        const sent = mockD1((sql) =>
            sql.startsWith('ALTER') ? { success: false, errors: ['duplicate column name'] } : { success: true });
        await expect(ingestRsToD1([stock('AAA', 50, 1)], '2026-08-07')).resolves.toBe(true);
        expect(sent.filter((q) => q.startsWith('ALTER'))).toHaveLength(2);
    });

    it('returns false when D1 is not configured', async () => {
        delete process.env.CF_API_TOKEN;
        await expect(ingestRsToD1([stock('AAA', 50, 1)], '2026-08-07')).resolves.toBe(false);
    });
});
