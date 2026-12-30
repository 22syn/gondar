# Smart Volume Radar

Automated stock volume monitoring. Finds unusual trading activity (RVOL), scores setups, and publishes everything to a **dashboard**. Telegram is meant for failure alerts only, and they are currently switched off in the workflows (see [Telegram](#telegram)).

## What runs

| Part | Where | When | Output |
|------|-------|------|--------|
| **Lean Radar** (daily scan) | `stable` branch: `src/lean.ts`, `src/lean/format.ts` | Mon–Fri 20:15 UTC, plus a 23:45 UTC settled-close refresh | Rows to the dashboard (D1). No Telegram report |
| **Weekly Base Scan** | `main`: `scripts/base-scan/` | Saturday 17:00 UTC (19:00 Israel in winter, 20:00 in summer) | Hebrew PDF (encrypted workflow artifact, 30 days) + rows to the dashboard "בסיסים" tab |
| **TV Sync** | `scripts/sync-tv-watchlist.ts` | Tue–Sat 00:35 UTC, plus after the Lean run | TradingView watchlist sync; watchlist health report only when a stock is flagged |
| **Weekly stats refresh** | `scripts/refresh-stats.ts` | Saturday 10:00 UTC | `results/ticker-outcomes.json`, `results/sector-outcomes.json` (committed) |
| **Criteria analysis** | `scripts/analyze-criteria-importance.ts` | Sunday 09:00 UTC | Encrypted artifact, no message |
| **Schedule watchdog** | `schedule-watchdog.yml` | Daily 07:00 UTC | Alert (separate chat) if a schedule stopped |

Scheduled GitHub workflows always run from `main`. The Lean workflow checks out `stable` to get its code.

## Encrypted run files

The repository is public, so anyone can download a run's artifacts and read its log. The workflows therefore encrypt every artifact with `scripts/artifact-crypt.mjs` and write detailed output to a file inside it (`run-log.txt`, `tv-sync.txt`), not to the log. Without the `ARTIFACT_KEY` secret a run uploads nothing and fails.

Read a run's files. The key is stored in the Infisical project of `alpha-engine`, so run this from a checkout of that repository (it has its own copy of the script):

```bash
gh run download <run-id> --repo 22syn/gondar --dir ~/Downloads/run-files
infisical run --env=prod -- node scripts/artifact-crypt.mjs decrypt ~/Downloads/run-files
```

- `ARTIFACT_KEY` is 64 hex characters, the same value in the GitHub secrets of this repository and wherever the files are read (also `alpha-engine`, which holds a copy of the script).
- A lost key means the encrypted files are lost, including the TradingView sync state (signal dates).
- To replace the key, set `new,old`. After a Lean, D1 snapshot and TV Sync run each succeeded, keep only the new one.
- Not covered: files committed under `results/`, and artifacts and logs from before the encryption.

## Telegram

The six scheduled workflows that have a Telegram step currently set `TELEGRAM_ALERTS: 'off'`, so they send nothing. The other three (`d1-snapshot`, `secrets-verify`, `watchlist-sync`) have no Telegram step. With the switch removed, these would be sent:
- Failure alerts: Lean, TV Sync, weekly stats refresh, criteria analysis, weekly base scan.
- Watchlist health report, only when something is flagged.
- Watchdog alerts, to a separate chat.

Off by default (set to `1` on the `stable` Lean run to turn back on):
- `LEAN_TELEGRAM_REPORT`: the daily Lean report.

`python scripts/base-scan/scan.py --send` still sends the base-scan summary and PDF when run by hand.

## Quick start

```bash
npm install
cp .env.example .env     # fill in the values below
npm run start            # classic daily scan
npm run test             # Jest
```

Weekly base scan (Python, locally):

```bash
pip install -r scripts/base-scan/requirements.txt
./scripts/base-scan/run.sh --no-pdf
```

Secrets live in Infisical; `infisical run -- <command>` injects them without printing values.

## Setup signals

- **Full**: strong volume in an uptrend, at a breakout, with momentum and at least one quality sign.
- **Close**: volume, momentum and a breakout, without the rest.
- **Recovery**: a breakout before the long-term trend has turned up.

Single source of truth: `src/utils/setup.ts`. Formulas: [knowledge/calculations.md](.claude/knowledge/calculations.md).

## Weekly base scan score

Finds long flat-top bases coiled just under a breakout. Score = `old_score × 0.6 + rs_points (10-week relative strength, max 55) + rs_flag_points`, so a score can go above 100. Before breakout, bases longer than 65 weeks lose points (8, 16 over 104 weeks, 24 over 156). Walk-forward test: `scripts/base-scan/backtest.py`. Unit tests: `pytest scripts/base-scan/test_scan.py`.

## Watchlist

Loaded from a Google Sheet on every run. Column A = symbol (`AAPL`, `EXA.PA`), column B = optional sector. Keep it private: share it with a Google service account, then set `GOOGLE_SHEET_ID` and the service-account credentials (below).

## Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `GOOGLE_SHEET_ID` | — | **Required.** Watchlist sheet ID |
| `GOOGLE_SHEETS_CREDENTIALS_JSON` or `GOOGLE_SHEETS_CREDENTIALS` | — | **Required for a private sheet.** Service-account key: raw JSON (CI) or file path (local) |
| `FINNHUB_API_KEY` | — | **Required.** Earnings and financials |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | — | **Required.** Failure alerts |
| `MIN_RVOL` | 2.0 | Minimum RVOL for a signal |
| `TOP_N` | 999 | Max signals in a report |
| `PRICE_CHANGE_THRESHOLD` | 2 | % threshold for "volume without price" |
| `TWELVE_DATA_API_KEY` | — | Optional. Indicators and Yahoo fallback |
| `USE_FETCHED_INDICATORS` | true | `false` = always calculate RSI/SMA locally |
| `CONSOLIDATION_MIN_MONTHS` / `_MAX_MONTHS` | 6 / 36 | Base length for full setup |
| `CONSOLIDATION_CLOSE_MIN_MONTHS` | 4 | Base length for close setup |
| `ATH_THRESHOLD_PCT` / `ATH_CLOSE_THRESHOLD_PCT` | 20 / 25 | Distance from the high |
| `SMA21_TOUCH_THRESHOLD_PCT` / `SMA21_CLOSE_THRESHOLD_PCT` | 3 / 5 | Distance from SMA21 |
| `GROQ_API_KEY` | — | Optional. Tells whether a failed symbol is an index, ETF or bond |
| `LEAN_TELEGRAM_REPORT` | off | See [Telegram](#telegram) |
| `DRY_RUN` | — | Lean Radar on `stable` only: runs everything, sends nothing. `src/` on `main` does not read it |
| `TELEGRAM_ALERTS` | — | `off` stops the Telegram sends from `src/` |

## Project structure

```
src/                 index.ts (classic scan), lean.ts + lean/ (Lean Radar, on stable)
  config/ services/ types/ utils/
scripts/             evaluation, replay, backtest, tv-sync, watchlist-health
scripts/base-scan/   weekly base scanner (Python): scan.py, push_d1.py, backtest.py
dashboard/           D1 seed (the app itself is on stable)
mcp-tv-sync/         local MCP server wrapping tv-sync
tests/               Jest tests
.github/workflows/   all schedules
CLAUDE.md            project instructions
.claude/             knowledge docs and the verify skill
```

More: [CHANGELOG.md](CHANGELOG.md), [docs/](docs/), [docs/standards-for-ci.md](docs/standards-for-ci.md).

## Related repos

`smart-volume-radar-tools` reads this repo's `results/` and `.env` by absolute path. Do not rename or move `results/` or the env vars without checking it first.

## License

MIT
