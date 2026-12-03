> NEXT SESSION: review this plan before making structural changes to this repo, and report status to Kobi.

# Graph-Audit Follow-up — smart-volume-radar-sync (2026-07-23)

## Graph snapshot

- **Code symbols:** 861 (1530 total nodes).
- **Top hubs (god nodes):**
  - `src/services/marketData.ts` — degree 69
  - `scripts/sync-tv-watchlist.ts` — degree 67
  - `src/types/index.ts` — degree 65
  - `src/index.ts` — degree 64
  - `src/config/index.ts` — degree 56
- **Import cycles:** none.
- **Age:** unknown (no last-commit date recorded in this audit).
- **Zero-edge nodes:** 3 (`eslint.config.js`, `jest.config.cjs`, `jest.setup.cjs`) — config/entry files, not dead code; do not remove.

## Change-risk hotspots

Largest blast radius in the graph — add/extend tests and review carefully before touching:

- `src/services/marketData.ts` — Yahoo/Twelve Data fetch layer feeding the whole scan (also a drifted file — see below).
- `scripts/sync-tv-watchlist.ts` — TradingView sync script (large, standalone).
- `src/types/index.ts` — shared interfaces; type changes touch nearly every module.
- `src/index.ts` — main orchestration/entry point.
- `src/config/index.ts` — env + watchlist loading; misconfig breaks every run.

## Context — this repo becomes the canonical Smart Volume Radar

Graph + file-level audit confirms `sync` and `smart-volume-radar-engine` are **duplicates**. 26 of 28 shared `.ts` files are byte-identical. **`engine` has zero unique files**; **this repo (`sync`) is a strict superset** = engine plus the Google-Sheets watchlist feature (`sharedWatchlist.ts`, `symbolMap.ts`, `universeSheetWriter.ts`, dep `googleapis`, script `sync-friend-watchlists`). Two files have drifted (split-brain):

- `src/utils/championScore.ts` — **newer in engine** (Jul 4 vs Jun 3 here) → needs to come into this repo.
- `src/services/marketData.ts` — **newer here** (Jul 5 vs Jul 1 in engine) → verify it already contains engine's Jul-1 fixes.

**Decision: this repo (`sync`) is canonical; `engine` gets archived** (tag + README redirect, not deleted).

## Action items — consolidation (sync side)

1. **Safety tag.** Tag this repo at current HEAD (e.g. `pre-consolidation-2026-07-23`) and push the tag before any change.
2. **Reconcile the 2 drifted files.**
   - Bring engine's newer `src/utils/championScore.ts` (Jul 4) into this repo.
   - Verify this repo's `src/services/marketData.ts` (Jul 5) already contains engine's Jul-1 fixes; if any are missing, merge them forward here.
3. **Feature-gate the Sheets services** behind `RADAR_SHEETS_SYNC=on|off`, defaulting to `off` (= engine behavior). With the flag off, this repo behaves exactly like the retired engine; with it on, the Sheets sync (`sharedWatchlist.ts`, `symbolMap.ts`, `universeSheetWriter.ts`, `sync-friend-watchlists`) runs. This lets `sync` cleanly replace `engine`.
4. **Cutover.** Point the daily-scan cron/launchd/GitHub-Actions schedule at this repo. Confirm `engine`'s schedule is disabled once this one is live.
5. **Parity check.** Verify this repo's `scan-now` output matches `engine`'s for the same watchlist/day (with `RADAR_SHEETS_SYNC=off`) before decommissioning engine.
6. **Do NOT** build a monorepo or shared package — over-engineering for a single-owner two-repo case. Consolidate into this repo directly.

_Beyond consolidation, no structural refactor of the shared scanner code is graph-justified right now — cycles are none and the hubs are legitimate (types, config, entry, market-data)._
