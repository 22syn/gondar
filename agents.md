# Smart Volume Radar — Agent Setup

For Jules and other AI agents working on this repo. Commands, branches, traps and limits: `CLAUDE.md`.

## Quick Setup (Jules VM / CI)

```bash
npm ci
npm run lint
npm run build
npm run test
```

## Run Locally (needs env vars)

```bash
# Copy .env.example to .env, fill required keys
cp .env.example .env
npm run start   # or: npm run dev
```

**Required env vars:** `FINNHUB_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `GOOGLE_SHEET_ID`

## Project Structure

- **Entry:** `src/index.ts` — main orchestration
- **Config:** `src/config/` — env, watchlist, validateConfig
- **Services:** `src/services/` — marketData, rvolCalculator, telegramBot, llmSummary
- **Standards:** See `docs/standards-for-ci.md`; no `console.log`, use `escapeHtml` for user/API content in Telegram HTML.

## Stack

Node.js ≥20, TypeScript 5.9, ESM, tsx, Jest, ESLint, Prettier

## Jules Triggers

No workflow in this repo starts Jules. `jules-pr-labels.yml` only labels pull requests from `fix/daily-scan*` and `chore/standards*` branches.

## Jules Context

- **Scopes:** Jules may touch: `src/`, `tests/`, `scripts/`, `package.json`, `.github/`, `docs/`, `CHANGELOG.md`
- **Guardrails:** Idempotent tasks; PR review is merge gate; no changes outside scopes
- **Standards:** Read `docs/standards-for-ci.md` (derived from Maestro `04-knowledge/standards/smart-volume-radar-standards.md`)
- **Forbidden:** `console.log`, bare `any`, missing `escapeHtml` for user/API content in HTML
