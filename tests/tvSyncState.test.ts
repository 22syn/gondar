/** Tests for the pure decisions of the TradingView watchlist sync. */
import {
    expectedContents,
    parseScanDate,
    pickScanRun,
    resolveFirstSeen,
    signalDateOf,
    syncFailed,
    type TvStateEntry,
} from '../src/utils/tvSyncState.js';

const SCAN = '2026-12-15';
const OLD = '2026-06-30';
const entry = (ticker: string, signalDate = OLD): TvStateEntry => ({ ticker, signalDate });

describe('parseScanDate', () => {
    it('reads the date from the title header, not from the Generated line', () => {
        const file = [
            '###Lean Radar — Near (MONITOR) — 2026-12-24',
            '###Generated: 2026-12-25T00:10:00.000Z',
            '###Total: 1 symbols',
            '',
            '###Near Pivot — within 2% of base high',
            'NYSE:AAA',
        ].join('\n');
        expect(parseScanDate(file)).toBe('2026-12-24');
    });

    it('returns null when no title carries a date', () => {
        expect(parseScanDate('###Generated: 2026-12-25T00:10:00.000Z\nNYSE:AAA\n')).toBeNull();
    });
});

describe('resolveFirstSeen', () => {
    const base = { target: ['NYSE:AAA'], firstSeen: { AAA: OLD }, scanDate: SCAN };

    it('restarts the date of a ticker absent from both TradingView and the previous state', () => {
        expect(resolveFirstSeen({ ...base, current: ['BBB'], previous: [entry('BBB')] })).toEqual({ AAA: SCAN });
    });

    it('keeps the date of a ticker still in TradingView', () => {
        expect(resolveFirstSeen({ ...base, current: ['AAA'], previous: [] })).toEqual({ AAA: OLD });
    });

    it('keeps the date when a partial read misses a ticker the previous state holds', () => {
        expect(resolveFirstSeen({ ...base, current: [], previous: [entry('AAA')] })).toEqual({ AAA: OLD });
    });

    it('keeps the date when there is no previous state to prove the ticker left', () => {
        expect(resolveFirstSeen({ ...base, current: [], previous: undefined })).toEqual({ AAA: OLD });
    });

    it('recovers a lost date from the previous state', () => {
        expect(resolveFirstSeen({ ...base, firstSeen: {}, current: ['AAA'], previous: [entry('AAA')] }))
            .toEqual({ AAA: OLD });
    });

    it('gives a new ticker the scan date and leaves tickers outside the target alone', () => {
        expect(resolveFirstSeen({ ...base, firstSeen: { ZZZ: OLD }, current: [], previous: [] }))
            .toEqual({ ZZZ: OLD, AAA: SCAN });
    });
});

describe('signalDateOf', () => {
    it('keeps the previous date of a ticker without a first-seen record', () => {
        expect(signalDateOf('AAA', {}, [entry('AAA')], SCAN)).toBe(OLD);
    });

    it('falls back to the scan date when nothing is known', () => {
        expect(signalDateOf('AAA', {}, undefined, SCAN)).toBe(SCAN);
    });
});

describe('expectedContents', () => {
    const base = { current: ['AAA'], toAdd: ['NYSE:NEW'], toRemove: ['AAA', 'OLD'], previous: [entry('UNREAD'), entry('OLD')] };

    it('is the read list plus additions minus removals', () => {
        expect(expectedContents({ ...base, partialRead: false })).toEqual(['NEW']);
    });

    it('carries unread tickers forward after a partial read, so the next run does not see them as returned', () => {
        expect(expectedContents({ ...base, partialRead: true })).toEqual(['NEW', 'UNREAD']);
    });
});

describe('pickScanRun', () => {
    it('skips a newer pull_request run', () => {
        expect(pickScanRun([
            { databaseId: 3, event: 'pull_request' },
            { databaseId: 2, event: 'schedule' },
            { databaseId: 1, event: 'workflow_dispatch' },
        ])?.databaseId).toBe(2);
    });

    it('accepts a manual run and returns undefined when no run qualifies', () => {
        expect(pickScanRun([{ databaseId: 1, event: 'workflow_dispatch' }])?.databaseId).toBe(1);
        expect(pickScanRun([{ databaseId: 1, event: 'push' }])).toBeUndefined();
    });
});

describe('syncFailed', () => {
    it('fails when no list was synced, even if none reported a failure', () => {
        expect(syncFailed(0)).toBe(true);
    });

    it('succeeds when a list synced, including a day with nothing to change', () => {
        expect(syncFailed(3)).toBe(false);
        expect(syncFailed(1)).toBe(false);
    });
});
