// dashboard/functions/api/watchlist.ts
//
// Current TradingView watchlist contents — read from the D1 table `tv_state`,
// which tv-sync.yml (main branch) refreshes after every sync. Lets the dashboard
// show what is actually on TradingView right now without opening it separately.
//
// Until 2026-12 this fetched results/tv-state.json from raw.githubusercontent.com,
// which only works while the repo is public. The raw URL stays below as a
// fallback for the window before the first D1 push; remove it once tv_state is
// populated and the repo is private.
import {
  EMPTY_TV_STATE, TV_STATE_QUERY, parseStoredState, sanitizeState, type TvState,
} from '../../src/tvState.js';

interface Env { DB: D1Database; }

const LEGACY_TV_STATE_URL =
  'https://raw.githubusercontent.com/22syn/smart-volume-radar/main/results/tv-state.json';

async function fromD1(db: D1Database): Promise<TvState | null> {
  try {
    const row = await db.prepare(TV_STATE_QUERY).first<{ payload: string }>();
    return row ? parseStoredState(row.payload) : null;
  } catch (e) {
    // Before the first push the table does not exist yet: that is "no row", not an error.
    if (e instanceof Error && /no such table/i.test(e.message)) return null;
    throw e;
  }
}

async function fromLegacyUrl(): Promise<TvState> {
  try {
    const res = await fetch(LEGACY_TV_STATE_URL, { cf: { cacheTtl: 300, cacheEverything: true } });
    if (!res.ok) throw new Error(`upstream ${res.status}`);
    return sanitizeState(await res.json());
  } catch {
    return EMPTY_TV_STATE;
  }
}

export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  const stored = await fromD1(env.DB);
  return Response.json(stored ?? await fromLegacyUrl());
};
