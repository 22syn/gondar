import { mergeSetupRows, mergeSummary, withMergedScores, type LeanRowLike, type SetupRowD1, type RsDailyRow } from '../src/mergeSetup.js';

const lean = (over: Record<string, unknown> = {}) => ({
  scan_date: '2026-07-10',
  ticker: 'NVDA',
  region: 'US',
  sector: 'Semiconductor',
  signal: 'pullback',
  signals: 'pullback',
  signal_count: 1,
  score: 80,
  rs: null as number | null,
  ...over,
});

const setup = (over: Partial<SetupRowD1> = {}): SetupRowD1 => ({
  scan_date: '2026-07-10',
  ticker: 'NVDA',
  region: 'US',
  sector: 'Semiconductor',
  sig: 'setupClose',
  rvol: 2.1,
  ath_pct: -1.5,
  day_pct: 0.8,
  stage2: 1,
  score: 90,
  price: 500,
  rs: 92,
  ingested_at: 'setup-daily x',
  ...over,
});

describe('mergeSetupRows', () => {
  it('appends the setup signal to an existing lean row (+confluence, rs)', () => {
    const [r] = mergeSetupRows([lean()], [setup()], []);
    expect(r!.signals).toBe('pullback,setupClose');
    expect(r!.signal_count).toBe(2);
    expect(r!.score).toBe(102); // higher of lean 80 / setup 90, + 12
    expect((r as LeanRowLike).setup_score).toBe(90); // the breakdown needs to know which won
    expect(r!.rs).toBe(92);
    expect(r!.signal).toBe('pullback'); // setupClose does NOT take primary
  });

  it('keeps the lean score when it is the higher one', () => {
    const [r] = mergeSetupRows([lean()], [setup({ score: 40 })], []);
    expect(r!.score).toBe(92); // 80 + 12
    expect((r as LeanRowLike).setup_score).toBeUndefined();
  });

  it('setupFull / setupRecovery take the primary badge', () => {
    const [full] = mergeSetupRows([lean()], [setup({ sig: 'setupFull' })], []);
    expect(full!.signal).toBe('setupFull');
    const [rec] = mergeSetupRows([lean()], [setup({ sig: 'setupRecovery' })], []);
    expect(rec!.signal).toBe('setupRecovery');
  });

  it('creates a standalone row when no lean row exists for the ticker/day', () => {
    const rows = mergeSetupRows([lean()], [setup({ ticker: 'ARM', sig: 'setupFull' })], []);
    expect(rows).toHaveLength(2);
    const arm = rows.find((r) => r.ticker === 'ARM')!;
    expect(arm.signal).toBe('setupFull');
    expect(arm.signals).toBe('setupFull');
    expect(arm.signal_count).toBe(1);
    expect(arm.score).toBe(90);
  });

  it('is idempotent for backfilled dates (setup sig already in signals)', () => {
    const backfilled = lean({ signals: 'pullback,setupClose', signal_count: 2, score: 92, rs: 92 });
    const [r] = mergeSetupRows([backfilled], [setup()], []);
    expect(r!.signal_count).toBe(2);
    expect(r!.score).toBe(92); // unchanged — no double confluence
  });

  it('fills rs on lean rows from rs_daily without overriding existing rs', () => {
    const rsRows: RsDailyRow[] = [
      { scan_date: '2026-07-10', ticker: 'NVDA', rs: 77 },
      { scan_date: '2026-07-10', ticker: 'AMD', rs: 88 },
    ];
    const rows = mergeSetupRows([lean(), lean({ ticker: 'AMD', rs: 55 })], [], rsRows);
    expect(rows.find((r) => r.ticker === 'NVDA')!.rs).toBe(77);
    expect(rows.find((r) => r.ticker === 'AMD')!.rs).toBe(55); // kept
  });

  it('does not mutate the input rows', () => {
    const input = lean();
    mergeSetupRows([input], [setup()], []);
    expect(input.signals).toBe('pullback');
    expect(input.score).toBe(80);
  });
});

describe('mergeSummary', () => {
  it('adds setup counts and setup-only rows to the day total', () => {
    const merged = mergeSummary(
      [{ scan_date: '2026-07-10', total: 50, setup_full: 0, setup_other: 0, rs90: 0 }],
      [{ scan_date: '2026-07-10', setup_full: 2, setup_other: 5, setup_new: 4 }],
    );
    expect(merged[0]).toMatchObject({ total: 54, setup_full: 2, setup_other: 5 });
  });

  it('leaves dates without setup rows untouched (backfilled dates)', () => {
    const merged = mergeSummary(
      [{ scan_date: '2026-06-18', total: 90, setup_full: 8, setup_other: 12, rs90: 40 }],
      [{ scan_date: '2026-07-10', setup_full: 1, setup_other: 2, setup_new: 3 }],
    );
    expect(merged[0]).toMatchObject({ total: 90, setup_full: 8, setup_other: 12, rs90: 40 });
  });

  // Regression: RS moved to rs_daily on 2026-07-08 and the summary endpoint
  // kept reading lean_signals.rs, so every day after that reported rs90 = 0
  // while /api/signals showed the real values. RS counts must REPLACE the
  // lean value, never add to it.
  it('replaces the stale lean RS counts rather than adding to them', () => {
    const merged = mergeSummary(
      [{ scan_date: '2026-07-31', total: 43, setup_full: 0, setup_other: 0, rs80: 0, rs90: 0 }],
      [{ scan_date: '2026-07-31', setup_full: 0, setup_other: 1, setup_new: 1 }],
      [{ scan_date: '2026-07-31', rs80: 16, rs90: 11 }],
    );
    expect(merged[0]).toMatchObject({ total: 44, setup_other: 1, rs80: 16, rs90: 11 });
  });

  it('carries the RS 95 top-tier count from the rs summary', () => {
    const merged = mergeSummary(
      [{ scan_date: '2026-09-30', total: 40, rs80: 0, rs90: 0, rs95: 0 }],
      [],
      [{ scan_date: '2026-09-30', rs80: 20, rs90: 12, rs95: 5 }],
    );
    expect(merged[0]).toMatchObject({ rs80: 20, rs90: 12, rs95: 5 });
  });

  it('reports rs95 = 0 when the rs summary row predates the 95 tier', () => {
    const merged = mergeSummary(
      [{ scan_date: '2026-09-30', total: 40 }],
      [],
      [{ scan_date: '2026-09-30', rs80: 20, rs90: 12 }],
    );
    expect(merged[0]).toMatchObject({ rs80: 20, rs90: 12, rs95: 0 });
  });

  it('does not double count RS when the lean row already had a value', () => {
    const merged = mergeSummary(
      [{ scan_date: '2026-06-18', total: 90, rs80: 30, rs90: 40 }],
      [],
      [{ scan_date: '2026-06-18', rs80: 30, rs90: 40 }],
    );
    expect(merged[0]).toMatchObject({ rs80: 30, rs90: 40 });
  });

  it('leaves RS alone when the rs summary has no row for that date', () => {
    const merged = mergeSummary(
      [{ scan_date: '2026-06-18', total: 90, rs80: 30, rs90: 40 }],
      [],
      [{ scan_date: '2026-07-31', rs80: 16, rs90: 11 }],
    );
    expect(merged[0]).toMatchObject({ rs80: 30, rs90: 40 });
  });
});

describe('withMergedScores', () => {
  it('rescores history like the day rows, without touching its signals', () => {
    const history = [{ scan_date: '2026-07-10', ticker: 'NVDA', signal: 'nearPullback', signals: 'nearPullback', score: 40 }];
    const out = withMergedScores(history, [setup()]);
    expect(out).toEqual([{ ...history[0], score: 102 }]);
  });

  it('adds no rows for setup-only tickers', () => {
    expect(withMergedScores([], [setup()])).toEqual([]);
  });
});
