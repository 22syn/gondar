// dashboard/src/ingestD1.ts
export interface Row {
  scanDate: string; ticker: string; region: string; sector: string; signal: string;
  signals: string[]; signalCount: number;
  rvol: number; athPct: number | null; dayPct: number; stage2: number;
  distPivot: number | null; score: number; price: number;
  /** Williams %R(14), daily. Null for reconstructed/back-seeded rows. */
  wr14?: number | null;
  /** Price vs AVWAP anchored at the 52w-high bar, in percent. Display only. Null when unavailable. */
  avwapAthPct?: number | null;
  /** Approximate Weinstein stage 1-4. Display only. */
  wStage?: number | null;
  /** Daily event tags. Display only. */
  techTags?: string[];
}
export interface Batch { sql: string; params: unknown[]; }

const COLS = '(scan_date,ticker,region,sector,signal,signals,signal_count,rvol,ath_pct,day_pct,stage2,dist_pivot,score,price,wr14,avwap_ath_pct,w_stage,tech_tags,ingested_at)';

/**
 * One DELETE per distinct scan_date in `rows`, for rows of any other run, so a
 * re-run of the same trading day fully replaces the earlier run — including
 * tickers that fired earlier but no longer fire (stale closes, late Yahoo
 * data). The DB keeps exactly one run per trading day: the most recent.
 * Sent after the inserts: one that fails must not leave the day empty.
 */
export function buildDeleteBatches(rows: Row[], ingestedAt: string): Batch[] {
  const dates = [...new Set(rows.map((r) => r.scanDate))].sort();
  return dates.map((d) => ({
    sql: 'DELETE FROM lean_signals WHERE scan_date = ? AND ingested_at IS NOT ?', params: [d, ingestedAt],
  }));
}

// batchSize 5: D1 caps at 100 bound params/query; 19 cols × 5 = 95 (× 6 would be 114 and fail).
export function buildUpsertBatches(rows: Row[], ingestedAt: string, batchSize = 5): Batch[] {
  const batches: Batch[] = [];
  for (let i = 0; i < rows.length; i += batchSize) {
    const slice = rows.slice(i, i + batchSize);
    const placeholders = slice.map(() => '(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').join(',');
    const params: unknown[] = [];
    for (const r of slice) {
      params.push(r.scanDate, r.ticker, r.region, r.sector, r.signal,
        r.signals.join(','), r.signalCount, r.rvol,
        r.athPct, r.dayPct, r.stage2, r.distPivot, r.score, r.price, r.wr14 ?? null,
        r.avwapAthPct ?? null, r.wStage ?? null, r.techTags?.join(',') || null, ingestedAt);
    }
    batches.push({ sql: `INSERT OR REPLACE INTO lean_signals ${COLS} VALUES ${placeholders}`, params });
  }
  return batches;
}

export interface D1Config { accountId: string; databaseId: string; apiToken: string; }

/** One retry: every statement here is idempotent. "duplicate column" is an expected answer, not a failure. */
async function runBatch(batch: Batch, cfg: D1Config): Promise<void> {
  try {
    await sendBatch(batch, cfg);
  } catch (e) {
    if (/duplicate column/i.test((e as Error).message)) throw e;
    await new Promise((resolve) => setTimeout(resolve, 500));
    await sendBatch(batch, cfg);
  }
}

async function sendBatch(batch: Batch, cfg: D1Config): Promise<void> {
  const url = `https://api.cloudflare.com/client/v4/accounts/${cfg.accountId}/d1/database/${cfg.databaseId}/query`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.apiToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ sql: batch.sql, params: batch.params }),
  });
  if (!res.ok) throw new Error(`D1 ingest failed ${res.status}: ${await res.text()}`);
  const body = (await res.json()) as { success: boolean; errors?: unknown };
  if (!body.success) throw new Error(`D1 error: ${JSON.stringify(body.errors)}`);
}

/**
 * Idempotent schema guard: adds ingested_at if missing (migration
 * 0002_add_ingested_at.sql, self-applied because the D1 lives on a CF account
 * only CI holds credentials for). "duplicate column" errors are expected
 * no-ops on every run after the first.
 */
export async function ensureSchema(cfg: D1Config): Promise<void> {
  await runBatch({
    sql: 'CREATE TABLE IF NOT EXISTS ticker_meta (ticker TEXT PRIMARY KEY, sub_sector TEXT NOT NULL)',
    params: [],
  }, cfg);
  await runBatch({
    sql: 'CREATE TABLE IF NOT EXISTS signal_series (ticker TEXT PRIMARY KEY, last_date TEXT NOT NULL, series TEXT NOT NULL)',
    params: [],
  }, cfg);
  try {
    await runBatch({ sql: 'ALTER TABLE lean_signals ADD COLUMN ingested_at TEXT', params: [] }, cfg);
  } catch (e) {
    if (!/duplicate column/i.test((e as Error).message)) throw e;
  }
  // migration 0004_add_wr14.sql, same self-applying pattern.
  try {
    await runBatch({ sql: 'ALTER TABLE lean_signals ADD COLUMN wr14 REAL', params: [] }, cfg);
  } catch (e) {
    if (!/duplicate column/i.test((e as Error).message)) throw e;
  }
  // migration 0005_add_avwap_ath_pct.sql, same self-applying pattern.
  try {
    await runBatch({ sql: 'ALTER TABLE lean_signals ADD COLUMN avwap_ath_pct REAL', params: [] }, cfg);
  } catch (e) {
    if (!/duplicate column/i.test((e as Error).message)) throw e;
  }
  // migration 0008_add_tech_tags.sql, same self-applying pattern.
  try {
    await runBatch({ sql: 'ALTER TABLE lean_signals ADD COLUMN tech_tags TEXT', params: [] }, cfg);
  } catch (e) {
    if (!/duplicate column/i.test((e as Error).message)) throw e;
  }
  // migration 0007_add_w_stage.sql, same self-applying pattern.
  try {
    await runBatch({ sql: 'ALTER TABLE lean_signals ADD COLUMN w_stage INTEGER', params: [] }, cfg);
  } catch (e) {
    if (!/duplicate column/i.test((e as Error).message)) throw e;
  }
}

/**
 * Full replace of ticker → sub-sector, so a name moved or removed in the sheet
 * does not keep a stale value. An empty map (no column, older sheet) changes
 * nothing. 40 rows × 2 params stays under D1's 100-parameter cap.
 */
export function buildSubSectorBatches(map: Record<string, string>, batchSize = 40): Batch[] {
  const entries = Object.entries(map);
  if (entries.length === 0) return [];
  const batches: Batch[] = [{ sql: 'DELETE FROM ticker_meta', params: [] }];
  for (let i = 0; i < entries.length; i += batchSize) {
    const slice = entries.slice(i, i + batchSize);
    batches.push({
      sql: `INSERT OR REPLACE INTO ticker_meta (ticker,sub_sector) VALUES ${slice.map(() => '(?,?)').join(',')}`,
      params: slice.flat(),
    });
  }
  return batches;
}

export async function ingestSubSectors(map: Record<string, string>, cfg: D1Config): Promise<void> {
  for (const batch of buildSubSectorBatches(map)) await runBatch(batch, cfg);
}

export interface SeriesEntry {
  ticker: string; d: string[]; o: number[]; h: number[]; l: number[]; c: number[]; v: number[];
}

/** One row per ticker. An older run (a re-ingested past day) never overwrites a newer series. */
export function buildSeriesBatch(entry: SeriesEntry): Batch {
  const { ticker, ...series } = entry;
  return {
    sql: 'INSERT INTO signal_series (ticker,last_date,series) VALUES (?,?,?) '
      + 'ON CONFLICT(ticker) DO UPDATE SET last_date=excluded.last_date, series=excluded.series '
      + 'WHERE excluded.last_date >= signal_series.last_date',
    params: [ticker, series.d[series.d.length - 1], JSON.stringify(series)],
  };
}

export async function ingestSeries(entries: SeriesEntry[], cfg: D1Config): Promise<void> {
  for (const e of entries) await runBatch(buildSeriesBatch(e), cfg);
}

export async function ingestRows(rows: Row[], cfg: D1Config, ingestedAt?: string): Promise<void> {
  const stamp = ingestedAt ?? new Date().toISOString();
  for (const batch of buildUpsertBatches(rows, stamp)) await runBatch(batch, cfg);
  for (const batch of buildDeleteBatches(rows, stamp)) await runBatch(batch, cfg);
}
