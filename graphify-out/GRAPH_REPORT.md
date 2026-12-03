# Graph Report - smart-volume-radar-engine-stable  (2026-08-25)

## Corpus Check
- 154 files · ~220,263 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 1395 nodes · 2864 edges · 78 communities (71 shown, 7 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 17 edges (avg confidence: 0.61)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `4fcc9547`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- reconstruct-lean.ts
- query.ts
- marketData.ts
- app.js
- telegramBot.ts
- rebuild-history.ts
- sync-tv-watchlist.ts
- config/index.ts
- scripts
- devDependencies
- Albert Daily Alerts — Design Spec
- backtest-watchlist.ts
- monitor-update.ts
- Criteria Importance Analysis — 2026-05-05
- evaluate-retro-advanced.ts
- Lean Radar Dashboard Implementation Plan
- devDependencies
- compilerOptions
- oosLog.ts
- purpleFragility.ts
- dashboardRows.ts
- championScore.ts
- Task Breakdown
- finnhubFundamentals.ts
- fragilityD1Ingest.ts
- Brainstorm: Newlogic Tagging System for Daily Report
- regenerate-results.ts
- tradingViewWatchlist.ts
- Unreleased
- Smart Volume Radar
- src/index.ts
- newsService.ts
- ingestD1.ts
- One-time setup (5 minutes)
- Signal Sharpening v2 Implementation Plan
- analyze-criteria-importance.ts
- logger.ts
- types/index.ts
- Tasks
- dependencies
- lean.ts
- compilerOptions
- Plan: ChampionScan Phase 3 — Fundamentals (Earnings Date + EPS/Rev Acceleration)
- Tasks
- Albert Daily Alerts — Implementation Plan
- Lean Radar Dashboard — Design (Cloudflare Pages + D1)
- fetchYahooChartAsOfDate
- rvolCalculator.ts
- Tasks
- StockData
- setupD1Ingest.ts
- GONDAR Dashboard
- Plan — Dashboard Color Semantics Audit
- עקרונות בדיקה אחורה, סיכום תקופתי ויכולת חקירה
- package.json
- snapshotWriter.ts
- חקירה: NBIS לא הופיעה ברדאר ב־11.03.2026
- evaluate-retro.ts
- Smart Volume Radar — Agent Setup
- purpleFragility.test.ts
- keywords
- body.md
- backtest-60d-since-alert.py
- oos-log.ts
- replay-missing-days.ts
- Jules Scheduled Task — Standards Sweep
- watchlist.ts
- gen-seed-sql.mjs
- check-ticker-history.ts
- debug-tv-dom.ts
- nbis-deep-diagnostic.ts
- standards-for-ci.md
- install-tv-sync-launchagent.sh
- buildBreakoutWatchlist

## God Nodes (most connected - your core abstractions)
1. `fetchAndCacheWatchlist()` - 44 edges
2. `StockData` - 43 edges
3. `loadWatchlist()` - 39 edges
4. `main()` - 39 edges
5. `parseYahooChartResult()` - 31 edges
6. `main()` - 30 edges
7. `scripts` - 29 edges
8. `fetchYahooChartAsOfDate()` - 25 edges
9. `logger` - 25 edges
10. `evaluateMomentumSetup()` - 25 edges

## Surprising Connections (you probably didn't know these)
- `buildTelegramSummary()` --indirect_call--> `b()`  [INFERRED]
  scripts/analyze-criteria-importance.ts → src/utils/oosLog.ts
- `main()` --indirect_call--> `returnPct()`  [INFERRED]
  src/index.ts → scripts/monitor-update.ts
- `rowsFromReconstructed()` --indirect_call--> `day()`  [INFERRED]
  src/lean/dashboardRows.ts → tests/fragilityD1Ingest.test.ts
- `main()` --calls--> `fetchAndCacheWatchlist()`  [EXTRACTED]
  scripts/analyze-60d-coverage.ts → src/config/index.ts
- `main()` --calls--> `loadWatchlist()`  [EXTRACTED]
  scripts/analyze-60d-coverage.ts → src/config/index.ts

## Import Cycles
- None detected.

## Communities (78 total, 7 thin omitted)

### Community 0 - "reconstruct-lean.ts"
Cohesion: 0.06
Nodes (67): dateToTs(), DaySignal, fetchRawChart(), FROM, HORIZON, main(), ohlcFromChart(), RawChart (+59 more)

### Community 1 - "query.ts"
Cohesion: 0.06
Nodes (57): Env, FragilityRow, onRequestGet(), DayRow, Env, onRequestGet(), Env, onRequestGet() (+49 more)

### Community 2 - "marketData.ts"
Cohesion: 0.06
Nodes (60): dateToTs(), fetchRawChart(), FROM, main(), OUTDIR, precomputeRegime(), RawChart, sliceChart() (+52 more)

### Community 3 - "app.js"
Cohesion: 0.07
Nodes (70): allRows, badgeHTML(), boot(), buildSummaryIndex(), closeCalPopover(), closeDeepDive(), closeFragilityModal(), closeImgLightbox() (+62 more)

### Community 4 - "telegramBot.ts"
Cohesion: 0.08
Nodes (55): config, buildPrompt(), buildSingleStockPrompt(), callGemini(), callGroq(), callLlm(), callOpenAI(), callPerplexity() (+47 more)

### Community 5 - "rebuild-history.ts"
Cohesion: 0.07
Nodes (42): avg(), __dirname, fmt(), fmtPct(), loadAllScans(), loadMonitor(), main(), median() (+34 more)

### Community 6 - "sync-tv-watchlist.ts"
Cohesion: 0.09
Nodes (38): addSymbolsBulk(), BREAKOUTS_FILE, __dirname, dismissPopups(), downloadLatestArtifact(), downloadLatestArtifactDir(), DRY_RUN, __filename (+30 more)

### Community 7 - "config/index.ts"
Cohesion: 0.11
Nodes (27): dateFromTs(), FALLBACK_TICKERS, fetchYahooChart(), getTickersToCheck(), limit, main(), findLatestScanDate(), limit (+19 more)

### Community 8 - "scripts"
Cohesion: 0.07
Nodes (29): scripts, analyze-criteria-importance, backtest-momentum, backtest-watchlist, build, dev, evaluate-retro, evaluate-retro-advanced (+21 more)

### Community 9 - "devDependencies"
Cohesion: 0.07
Nodes (27): @cloudflare/workers-types, devDependencies, @cloudflare/workers-types, jest, ts-jest, tsx, @types/jest, typescript (+19 more)

### Community 10 - "Albert Daily Alerts — Design Spec"
Cohesion: 0.07
Nodes (27): 10. Running the Script, 11. Testing, 12. v2 Enhancements (out of scope now), 1. Goal, 2. Scope, 3. File Layout, 4.1 Raw Bar (internal to analysis module), 4.2 AlbertSignal (output of analysis) (+19 more)

### Community 11 - "backtest-watchlist.ts"
Cohesion: 0.13
Nodes (27): aggregate(), AlertRecord, Args, COMMON_TYPO_FALLBACKS, dateToTs(), fetchRawChart(), fmtPct(), main() (+19 more)

### Community 12 - "monitor-update.ts"
Cohesion: 0.16
Nodes (19): __dirname, fmtPct(), main(), parseAsOf(), RESULTS_DIR, returnPct(), statusEmoji(), main() (+11 more)

### Community 13 - "Criteria Importance Analysis — 2026-05-05"
Cohesion: 0.07
Nodes (26): 2026-05-05 attempt — extending to 87 days (Jan 2 → May 4), 2026-05-05 update — extended dataset (66 days), 2026-05-06 update — extended to 86 days (Jan 5 → May 4), Automation — weekly criteria analysis (deployed 2026-05-05), Caveats (read these before acting), Criteria Importance Analysis — 2026-05-05, Decision (still): no criteria changes yet, Decisions (+18 more)

### Community 14 - "evaluate-retro-advanced.ts"
Cohesion: 0.14
Nodes (25): addTradingDays(), callGroq(), computeStats(), EnrichedSignal, fetchArtifactsViaApi(), fetchArtifactsViaGh(), fetchPriceHistory(), findScanJsonFiles() (+17 more)

### Community 15 - "Lean Radar Dashboard Implementation Plan"
Cohesion: 0.08
Nodes (21): File Structure, Lean Radar Dashboard Implementation Plan, Phase 1 — Shared row-building + scoring (radar repo), Phase 2 — Dashboard package scaffold + D1, Phase 3 — API (Pages Functions), Phase 4 — Front-end (RTL, 4 views), Phase 5 — Deploy, automation, access, Self-Review notes (resolved) (+13 more)

### Community 16 - "devDependencies"
Cohesion: 0.08
Nodes (25): eslint, globals, devDependencies, eslint, globals, jest, playwright, prettier (+17 more)

### Community 17 - "compilerOptions"
Cohesion: 0.08
Nodes (23): dist, ES2022, node_modules, src/**/*, tests, compilerOptions, declaration, declarationMap (+15 more)

### Community 18 - "oosLog.ts"
Cohesion: 0.18
Nodes (20): __dirname, file, main(), pct(), printTier(), FragilityResult, appendOosLogRow(), b() (+12 more)

### Community 19 - "purpleFragility.ts"
Cohesion: 0.22
Nodes (19): alignOnCommonDates(), buildFragilityDays(), CapitulationComponents, computeFragilityFromSeries(), fetchMemberOhlcv(), fetchPurpleOhlcv(), FragilityComponents, PURPLE_LIST_PATH (+11 more)

### Community 20 - "dashboardRows.ts"
Cohesion: 0.17
Nodes (17): BASE, buildRow(), FOREIGN_SUFFIXES, isETFSector(), isStage2(), orderByBase(), ReconRecord, regionOf() (+9 more)

### Community 21 - "championScore.ts"
Cohesion: 0.19
Nodes (14): AnalyzedEntry, BreakoutStage, MomentumCriteria, ACTION_EMOJI, ACTION_LABEL_HE, applyChampionScore(), computeBreakoutStage(), computeChampionScore() (+6 more)

### Community 22 - "Task Breakdown"
Cohesion: 0.11
Nodes (17): Deliberate non-changes, ⚠️ Design changed mid-flight — read this first, Notes, Overview, Plan — Fragility Signal Calibration, Success Criteria, 🟩 T0 — SOLUTIONING: confirm the mechanism, 🟩 T1 — Baseline capture (+9 more)

### Community 23 - "finnhubFundamentals.ts"
Cohesion: 0.18
Nodes (15): CACHE_DIR, CachedFundamentals, cachePath(), EarningsCalendarEntry, ensureCacheDir(), fetchEarningsCalendar(), fetchQuarterlyEarnings(), fetchQuarterlyRevenue() (+7 more)

### Community 24 - "fragilityD1Ingest.ts"
Cohesion: 0.24
Nodes (11): FragilityDay, Batch, D1Config, d1ConfigFromEnv(), runBatch(), buildFragilityBatches(), ingestFragilityToD1(), buildRsBatches() (+3 more)

### Community 25 - "Brainstorm: Newlogic Tagging System for Daily Report"
Cohesion: 0.12
Nodes (16): 1. Entry (unchanged), 2. SMA21 Touch, 3. Pullback 15%, 4. 1M Breakout, A. Replace Setup with Tags (recommended), Approaches, B. Tags Alongside Setup, Brainstorm: Newlogic Tagging System for Daily Report (+8 more)

### Community 26 - "regenerate-results.ts"
Cohesion: 0.20
Nodes (14): getExistingScanDates(), limit, main(), resultsDir, DAYS, limit, main(), resultsDir (+6 more)

### Community 27 - "tradingViewWatchlist.ts"
Cohesion: 0.18
Nodes (13): BreakoutKind, BreakoutsEntry, buildBreakoutsList(), buildCreepList(), buildNearList(), CreepEntry, EXCHANGE_PREFIX, NearEntry (+5 more)

### Community 28 - "Unreleased"
Cohesion: 0.12
Nodes (15): Added, Added, Added, Added, Added, Added (March 2026), Changed, Changed (+7 more)

### Community 29 - "Smart Volume Radar"
Cohesion: 0.12
Nodes (15): 1. Clone and Install, 2. Configure Environment, 3. Run Locally, 4. Deploy to GitHub Actions, Configuration, Documentation, Features, License (+7 more)

### Community 30 - "src/index.ts"
Cohesion: 0.23
Nodes (12): getIndexSkippedFromWatchlist(), getInvalidTickersFromWatchlist(), checkMarketStatus(), __dirname, main(), enrichWithFundamentals(), classifyTickersWithGroq(), loadMonitorState() (+4 more)

### Community 31 - "newsService.ts"
Cohesion: 0.21
Nodes (12): __dirname, enrichWithNews(), fetchHebrewNews(), fetchNewsForStock(), formatDate(), getIsraeliNames(), xmlParser, FinnhubNewsResponse (+4 more)

### Community 32 - "ingestD1.ts"
Cohesion: 0.22
Nodes (12): cfg, files, runStamp, Batch, buildDeleteBatches(), buildUpsertBatches(), D1Config, ensureSchema() (+4 more)

### Community 33 - "One-time setup (5 minutes)"
Cohesion: 0.13
Nodes (14): Architecture, Daily operation, One-time setup (5 minutes), Optional flags, Security notes, Step 1 — Verify prerequisites, Step 2 — Install dependencies and Chromium, Step 3 — Create the watchlist in TradingView (+6 more)

### Community 34 - "Signal Sharpening v2 Implementation Plan"
Cohesion: 0.14
Nodes (13): Self-Review (completed), Signal Sharpening v2 Implementation Plan, Task 0: Branch + worktree setup, Task 10: Full verification + PR, Task 1: Pullback depth — cut the deep end (−30 → −25), Task 2: Climax guard — RVOL ≥ 8 is a warning, not strength, Task 3: HV-LEADER — A-tier high-volume (mom63 ≥ 20 & pctATH ≥ −15), Task 4: Signal history helper (21-day dedup infrastructure) (+5 more)

### Community 35 - "analyze-criteria-importance.ts"
Cohesion: 0.23
Nodes (13): addTradingDays(), buildTelegramSummary(), CRITERIA_KEYS, __dirname, fmtPct(), FORWARD_WINDOWS, main(), median() (+5 more)

### Community 36 - "logger.ts"
Cohesion: 0.20
Nodes (9): attachGraduated(), loadYesterdayNears(), YesterdayNear, loadRecentSignalTickers(), getTimestamp(), log(), LOG_PREFIXES, logger (+1 more)

### Community 37 - "types/index.ts"
Cohesion: 0.16
Nodes (12): MarketStatus, MomentumResult, MonitorEvent, ScanResults, TelegramApiError, TradePlan, buyCriteria, buyTradePlan (+4 more)

### Community 38 - "Tasks"
Cohesion: 0.15
Nodes (12): Context, Dependencies, Notes, Out of scope, Phase 1: Branch setup, Phase 2: Three signal detectors (`src/lean/signals.ts`, new file), Phase 3: Lean entrypoint (`src/lean.ts`), Phase 4: Lean Telegram report (`src/lean/format.ts`) (+4 more)

### Community 39 - "dependencies"
Cohesion: 0.15
Nodes (13): dotenv, fast-xml-parser, p-limit, dependencies, dotenv, fast-xml-parser, p-limit, rss-parser (+5 more)

### Community 40 - "lean.ts"
Cohesion: 0.31
Nodes (12): writeDashboardRows(), fetchOHLCSeries(), main(), __moduleDir, NOTE: an ADR>=2% floor was trialled here and REJECTED by the, isHvLeader(), momentum63(), passesLeaderGate() (+4 more)

### Community 41 - "compilerOptions"
Cohesion: 0.17
Nodes (11): compilerOptions, esModuleInterop, module, moduleResolution, skipLibCheck, strict, target, types (+3 more)

### Community 42 - "Plan: ChampionScan Phase 3 — Fundamentals (Earnings Date + EPS/Rev Acceleration)"
Cohesion: 0.17
Nodes (11): Context, Dependencies, Notes, Out of scope (Phase 4 candidates), Phase 1: Finnhub fundamentals service, Phase 2: Type extensions + populate, Phase 3: Acceleration computation logic, Phase 4: Champion Score v3 + Telegram (+3 more)

### Community 43 - "Tasks"
Cohesion: 0.17
Nodes (11): Context, Out of scope (until day 30), Phase 1: Daily logging, Phase 2: Forward-return measurement, Phase 3: Aggregation, Phase 4: Decision criteria (set up front, don't move goalposts), Phase 5: Weekly comparison Telegram message, Phase X: Verification (+3 more)

### Community 44 - "Albert Daily Alerts — Implementation Plan"
Cohesion: 0.17
Nodes (11): Albert Daily Alerts — Implementation Plan, File Map, Self-Review Checklist, Task 1: EMA21 in technicalAnalysis.ts, Task 2: Types + Candle Patterns, Task 3: Volume Ratio 20d + High Lookbacks, Task 4: AVWAP from ATH Bar, Task 5: Decision Engine — `computeAlbertSignal` (+3 more)

### Community 45 - "Lean Radar Dashboard — Design (Cloudflare Pages + D1)"
Cohesion: 0.17
Nodes (11): Architecture, Data model (D1), Decisions (defaults — confirm during review), Goal, Lean Radar Dashboard — Design (Cloudflare Pages + D1), Rollout, Scope, Scoring (documented — the dashboard surfaces it, it is not a hard filter) (+3 more)

### Community 46 - "fetchYahooChartAsOfDate"
Cohesion: 0.39
Nodes (11): CliArgs, fetchForwardReturn(), fmtPct(), levelEmoji(), main(), parseArgs(), runDateSweep(), runWalkForward() (+3 more)

### Community 47 - "rvolCalculator.ts"
Cohesion: 0.26
Nodes (9): FALLBACK_TICKERS, getTickers(), limit, main(), calculateRVOL(), isBullish(), RVOLCalcResult, ScanDebugEntry (+1 more)

### Community 48 - "Tasks"
Cohesion: 0.18
Nodes (10): Context, Dependencies, Out of scope (Phase 3 candidates), Phase 1: Foundation indicators, Phase 2: RS percentile service, Phase 3: Champion Score v2, Phase 4: Telegram block enhancements, Phase X: Verification (always last) (+2 more)

### Community 49 - "StockData"
Cohesion: 0.25
Nodes (7): FetchAllStocksResult, RVOLResult, StockData, ALL_THREE_TAGS, getTagCount(), hasAllThreeTags(), baseStock

### Community 50 - "setupD1Ingest.ts"
Cohesion: 0.29
Nodes (8): buildSetupBatches(), buildSetupRows(), FOREIGN_SUFFIXES, ingestSetupToD1(), LEVEL_TO_SIG, regionOf(), SETUP_BASE, SetupRow

### Community 51 - "GONDAR Dashboard"
Cohesion: 0.20
Nodes (9): Access:  Cloudflare Zero Trust → Access → email allowlist (Kobi + friend)., Deploy:  `wrangler pages deploy public --project-name radar-dashboard`  (live: https://radar-dashboard-c9o.pages.dev), GONDAR Dashboard, Local dev (no login, no Cloudflare account needed), Names that are deliberately still "Lean", Schema:  `wrangler d1 execute lean-radar --remote --file schema.sql`, Secrets (GitHub Actions), Seed:    `npx tsx scripts/seed.ts ../results` (+1 more)

### Community 52 - "Plan — Dashboard Color Semantics Audit"
Cohesion: 0.20
Nodes (9): Non-goals of this session, Open questions for the next conversation, Plan — Dashboard Color Semantics Audit, Recommended semantic tiers (for the other conversation to skin), Root cause, The mismatch — badges colored by category, not by evidence, The reference model (already correct — copy this logic, don't reinvent it), TL;DR (+1 more)

### Community 53 - "עקרונות בדיקה אחורה, סיכום תקופתי ויכולת חקירה"
Cohesion: 0.20
Nodes (9): 1. שמירת תוצאות לכל הרצה, 2. Replay: אותה לוגיקה על נתונים היסטוריים, 3. סיכום תקופתי אוטומטי, 4. יכולת חקירה לאחור, 5. AI על כשל — דוח מובנה + הנחיות, 6. סטנדרטים ל־automation, סיכום עקרונות, עקרונות בדיקה אחורה, סיכום תקופתי ויכולת חקירה (+1 more)

### Community 54 - "package.json"
Cohesion: 0.20
Nodes (9): author, description, engines, node, license, main, name, type (+1 more)

### Community 55 - "snapshotWriter.ts"
Cohesion: 0.33
Nodes (8): ActionLabel, ensureDir(), LeanSnapshot, RadarSnapshot, sanitizeStock(), SnapshotMeta, writeLeanSnapshot(), writeRadarSnapshot()

### Community 56 - "חקירה: NBIS לא הופיעה ברדאר ב־11.03.2026"
Cohesion: 0.22
Nodes (8): חקירה: NBIS לא הופיעה ברדאר ב־11.03.2026, לוגים לעתיד, מה לא בוצע, סיבות אפשריות (בלי לוגים מ־11.03 אי אפשר לאשר), סימולציה (check-day-ranking), סקריפטים לחקירה, עובדות, רקע

### Community 57 - "evaluate-retro.ts"
Cohesion: 0.39
Nodes (8): fridayOfWeek(), getTickers(), getTradingDays(), limit, main(), OutputRow, Signal, weekStartForDate()

### Community 58 - "Smart Volume Radar — Agent Setup"
Cohesion: 0.25
Nodes (7): Jules Context, Jules Triggers, Project Structure, Quick Setup (Jules VM / CI), Run Locally (needs env vars), Smart Volume Radar — Agent Setup, Stack

### Community 59 - "purpleFragility.test.ts"
Cohesion: 0.39
Nodes (7): OhlcvSeries, Bar, blowOffBar(), blowOffSeries(), dateAt(), makeSeries(), quietBar()

### Community 60 - "keywords"
Cohesion: 0.29
Nodes (7): keywords, market-analysis, rvol, stocks, telegram, trading, volume

### Community 61 - "body.md"
Cohesion: 0.33
Nodes (5): אובדן נתונים אמיתי, אתמול בלילה, בדיקות, התיקון, מה קרה, נותר לטיפול נפרד

### Community 62 - "backtest-60d-since-alert.py"
Cohesion: 0.47
Nodes (3): line(), print_cohort(), stats()

### Community 63 - "oos-log.ts"
Cohesion: 0.40
Nodes (5): __dirname, main(), resultsDir, computePurpleFragility(), loadPurpleList()

### Community 64 - "replay-missing-days.ts"
Cohesion: 0.53
Nodes (5): getExistingDates(), getTradingDays(), limit, main(), resultsDir

### Community 65 - "Jules Scheduled Task — Standards Sweep"
Cohesion: 0.40
Nodes (4): Cadence, Jules Scheduled Task — Standards Sweep, Labels, Prompt (paste into Jules task)

### Community 68 - "check-ticker-history.ts"
Cohesion: 0.83
Nodes (3): dateFromTs(), fetchYahooChart(), main()

## Knowledge Gaps
- **545 isolated node(s):** `Env`, `FragilityRow`, `Env`, `DayRow`, `Env` (+540 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **7 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `StockData` connect `StockData` to `reconstruct-lean.ts`, `marketData.ts`, `logger.ts`, `rebuild-history.ts`, `telegramBot.ts`, `types/index.ts`, `lean.ts`, `monitor-update.ts`, `fetchYahooChartAsOfDate`, `rvolCalculator.ts`, `setupD1Ingest.ts`, `dashboardRows.ts`, `championScore.ts`, `snapshotWriter.ts`, `finnhubFundamentals.ts`, `fragilityD1Ingest.ts`, `regenerate-results.ts`, `src/index.ts`?**
  _High betweenness centrality (0.015) - this node is a cross-community bridge._
- **Why does `fetchAndCacheWatchlist()` connect `config/index.ts` to `reconstruct-lean.ts`, `replay-missing-days.ts`, `marketData.ts`, `analyze-criteria-importance.ts`, `rebuild-history.ts`, `lean.ts`, `backtest-watchlist.ts`, `monitor-update.ts`, `fetchYahooChartAsOfDate`, `evaluate-retro-advanced.ts`, `rvolCalculator.ts`, `evaluate-retro.ts`, `regenerate-results.ts`, `src/index.ts`?**
  _High betweenness centrality (0.013) - this node is a cross-community bridge._
- **Why does `loadWatchlist()` connect `config/index.ts` to `reconstruct-lean.ts`, `replay-missing-days.ts`, `marketData.ts`, `rebuild-history.ts`, `lean.ts`, `backtest-watchlist.ts`, `monitor-update.ts`, `fetchYahooChartAsOfDate`, `rvolCalculator.ts`, `evaluate-retro.ts`, `regenerate-results.ts`, `src/index.ts`?**
  _High betweenness centrality (0.008) - this node is a cross-community bridge._
- **What connects `Env`, `FragilityRow`, `Env` to the rest of the system?**
  _545 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `reconstruct-lean.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.055246913580246915 - nodes in this community are weakly interconnected._
- **Should `query.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.058126619770455384 - nodes in this community are weakly interconnected._
- **Should `marketData.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.062206572769953054 - nodes in this community are weakly interconnected._