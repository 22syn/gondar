// dashboard/tests/tvState.test.ts
import { sanitizeState, parseStoredState, EMPTY_TV_STATE, TV_STATE_QUERY } from '../src/tvState.js';

describe('tv_state query', () => {
  it('reads the single pinned row and binds nothing', () => {
    expect(TV_STATE_QUERY).toBe('SELECT payload FROM tv_state WHERE id = 1');
  });
});

describe('sanitizeState', () => {
  it('keeps valid entries and the optional exchange', () => {
    const out = sanitizeState({
      updatedAt: '2026-12-04',
      watchlists: { 'Lean Radar - Near': [{ ticker: 'ALV', signalDate: '2026-12-01', exchange: 'XETR' }] },
    });
    expect(out.updatedAt).toBe('2026-12-04');
    expect(out.watchlists['Lean Radar - Near']).toEqual([{ ticker: 'ALV', signalDate: '2026-12-01', exchange: 'XETR' }]);
  });
  it('drops malformed tickers, dates and non-array lists', () => {
    const out = sanitizeState({
      watchlists: {
        A: [
          { ticker: '<img src=x onerror=1>', signalDate: '2026-12-01' },
          { ticker: 'OK', signalDate: 'not-a-date' },
          { ticker: 'GOOD', signalDate: '2026-12-01' },
          null,
        ],
        B: 'nope',
      },
    });
    expect(out.watchlists.A).toEqual([{ ticker: 'GOOD', signalDate: '2026-12-01' }]);
    expect(out.watchlists.B).toBeUndefined();
    expect(out.updatedAt).toBeNull();
  });
  it('returns the empty shape for junk input', () => {
    expect(sanitizeState(null)).toEqual(EMPTY_TV_STATE);
    expect(sanitizeState('x')).toEqual(EMPTY_TV_STATE);
  });
});

describe('parseStoredState', () => {
  it('is "no data" for empty or unparseable payloads, never a throw', () => {
    expect(parseStoredState(null)).toEqual(EMPTY_TV_STATE);
    expect(parseStoredState('')).toEqual(EMPTY_TV_STATE);
    expect(parseStoredState('{not json')).toEqual(EMPTY_TV_STATE);
  });
  it('sanitizes a stored payload', () => {
    const out = parseStoredState(JSON.stringify({ updatedAt: '2026-12-04', watchlists: { L: [{ ticker: 'V', signalDate: '2026-12-04' }] } }));
    expect(out.watchlists.L).toHaveLength(1);
  });
});
