# Smart Volume Radar — Message Guide

The Telegram report of the classic scan (`src/index.ts`). That scan has no schedule; it is run by hand.

## What is sent

Stocks with an action label of BUY, WATCH or CAUTION_*, sorted by action, then RS percentile, then RVOL. Order in the message:

1. Graduations, when there are any
2. Header
3. Full blocks: BUY, CAUTION_EXTENDED, WATCH
4. One line per stock: CAUTION_DISTRIBUTION, CAUTION_NO_VOL

A list of run issues (failed or invalid tickers) can open the first message, and a monitor follow-up message may come after the report. No silent-activity list and no news.

## Source of truth

- Layout: `formatDailyReport`, `formatSingleStockBlock`, `formatNotableSection` in `src/services/telegramBot.ts`
- Setup levels: `src/utils/setup.ts`; action labels: `src/utils/championScore.ts`
- Formulas: `.claude/knowledge/calculations.md`
