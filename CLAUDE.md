# CLAUDE.md — smart-volume-radar-sync
> 📋 **Active plan (2026-07-23):** [docs/plans/2026-07-23-graph-audit-followup.md](docs/plans/2026-07-23-graph-audit-followup.md) — graph-audit follow-up; review before structural changes.

**Purpose**
Variant of the Smart Volume Radar stock-monitoring system, focused on **watchlist syncing**. Same core RVOL scan + Telegram delivery as the engine repo, plus Google Sheets integration and TradingView / friend-watchlist sync. Calculates Relative Volume, detects signals (RVOL ≥ 2.0), enriches with news and technical context, and posts daily reports to Telegram.

**Stack**
- Node.js ≥20, TypeScript 5.9, ESM
- Runtime: `tsx`; build: `tsc`
- Key deps: `yahoo-finance2` (market data), `googleapis` (Sheets watchlist), `rss-parser` + `fast-xml-parser` (news), `p-limit`, `dotenv`
- Optional LLM summary (OpenAI / Perplexity / Gemini)
- Tooling: Jest (+ ts-jest), ESLint, Prettier, Playwright (TradingView automation)

**Structure**
- `src/index.ts` — main orchestration / entry point
- `src/config/` — env, Google Sheet watchlist loader, `validateConfig`
- `src/services/` — `marketData.ts` (Yahoo, Twelve Data fallback), `rvolCalculator.ts`, `newsService.ts` (Finnhub), `telegramBot.ts`, `llmSummary`
- `src/types/`, `src/utils/` — interfaces, technical-analysis helpers, error handling
- `scripts/` — `tsx` utilities incl. `sync-tv-watchlist.ts`, `sync-friend-watchlists.ts`, backtests, retro evaluation
- `mcp-tv-sync/` — local stdio MCP server exposing a `tv_sync` tool that wraps `npm run tv-sync` (persistent Chromium profile; re-implements no sync logic)
- `watchlist-sources.json` — watchlist source config; `tests/` — Jest unit tests

**Run / dev**
- `npm run start` — run once; `npm run dev` — watch mode
- `npm run build` — `tsc`; `npm run lint`; `npm run format`
- `npm test` / `npm run test:coverage`
- `npm run tv-sync` — sync TradingView watchlist; `npm run sync-friend-watchlists`; `npm run export-tv-cookies` (see `package.json` for full script list)

**Conventions / notes**
- Required env vars: `FINNHUB_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `GOOGLE_SHEET_ID`. Copy `.env.example` → `.env`. Many optional tuning vars — see README config table.
- Watchlist loaded from a **Google Sheet** at each run (Col A = symbol, Col B = sector).
- TradingView sync needs a logged-in TV profile: `npm run tv-sync -- --login` (one-time). GUI-launched MCP clients may not inherit shell `PATH` under nvm/fnm → spawn/ENOENT errors.
- CI/agent standards (`agents.md`): no `console.log`, no bare `any`, always `escapeHtml` for user/API content in Telegram HTML. Jules AI auto-fixes failed daily scans via `.github/` workflows.
- Source of truth for docs is the Obsidian "Maestro" vault, not this repo.
