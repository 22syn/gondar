// dashboard/src/tvState.ts
//
// Current TradingView watchlist contents (Lean Radar - Breakouts / Near / ...),
// as written by tv-sync.yml to results/tv-state.json on `main` and pushed to the
// D1 table `tv_state` by scripts/push_tv_state_d1.py (same CF_* secrets as the
// other D1 ingests). The /api/watchlist function serves it.

export interface TvStateEntry { ticker: string; signalDate: string; exchange?: string; }
export interface TvState { updatedAt: string | null; watchlists: Record<string, TvStateEntry[]>; }

export const EMPTY_TV_STATE: TvState = { updatedAt: null, watchlists: {} };

/** Single-row table: id is pinned to 1, the whole tv-state.json lives in `payload`. */
export const TV_STATE_QUERY = 'SELECT payload FROM tv_state WHERE id = 1';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const TICKER = /^\^?[A-Za-z0-9.\-]{1,20}$/;

/**
 * Sanitize the stored shape. The payload is written by a CI job from a file in
 * another branch, so it sits outside this dashboard's trust boundary — a bad or
 * hostile value must not become the dashboard's problem. The client escapes
 * these fields at render too; this drops anything malformed before it is served.
 */
export function sanitizeState(raw: unknown): TvState {
  const s = (raw ?? {}) as Partial<TvState>;
  const out: TvState['watchlists'] = {};
  const lists = (s.watchlists && typeof s.watchlists === 'object') ? s.watchlists : {};
  for (const [name, entries] of Object.entries(lists)) {
    if (!Array.isArray(entries)) continue;
    out[String(name).slice(0, 60)] = entries
      .filter((e): e is TvStateEntry =>
        !!e && typeof e.ticker === 'string' && TICKER.test(e.ticker) &&
        typeof e.signalDate === 'string' && ISO_DATE.test(e.signalDate))
      .map((e) => ({
        ticker: e.ticker,
        signalDate: e.signalDate,
        ...(typeof e.exchange === 'string' ? { exchange: e.exchange.slice(0, 20) } : {}),
      }));
  }
  return { updatedAt: typeof s.updatedAt === 'string' ? s.updatedAt : null, watchlists: out };
}

/** Parse the stored JSON text; anything unparseable is "no data", never a throw. */
export function parseStoredState(payload: string | null | undefined): TvState {
  if (!payload) return EMPTY_TV_STATE;
  try {
    return sanitizeState(JSON.parse(payload));
  } catch {
    return EMPTY_TV_STATE;
  }
}
