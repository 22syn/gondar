# Architecture

## Services

| Service | File | Purpose |
|---------|------|---------|
| Market data | `marketData.ts` | Yahoo Finance (primary) + Twelve Data (fallback); p-limit |
| RVOL | `rvolCalculator.ts` | Filter MIN_RVOL, sort desc, slice TOP_N |
| Fundamentals | `finnhubFundamentals.ts` | Finnhub earnings and financials |
| Telegram | `telegramBot.ts` | Format daily report; send |
| Ticker types | `llmSummary.ts` | Groq classifies failed tickers only |

## Concurrency

```ts
import pLimit from 'p-limit';
const limit = pLimit(3);

await Promise.all(tickers.map(t => limit(() => fetchStock(t))));
```

Do not add `sleep()` to throttle market data fetches. `telegramBot.ts` sleeps between sends and retries, for Telegram's rate limit: keep that.

## Error Handling

```ts
// Services: return null/[] on failure
async function fetchStock(ticker: string): Promise<StockData | null> {
  try { ... }
  catch (err) { logger.warn('fetchStock failed', { ticker, err }); return null; }
}

// main(): catch all, notify, exit
catch (err) {
  logger.error('Fatal', err);
  await sendTelegramMessage(formatErrorForTelegram(err));
  process.exit(1);
}
```

## Caches

- `tickerCache` — watchlist tickers, built by `fetchAndCacheWatchlist()`
- `sectorMap` — `Map<string, string>` for O(1) sector lookup, built after watchlist load

## Signal Storage & Evaluation

- Classic scan → `results/scan-YYYY-MM-DD.json` (gitignored; no scheduled run)
- `npm run evaluate-setups` → `scripts/evaluate-setups.ts` (by hand; sends to Telegram):
  1. `gh run download` — last 7 days artifacts
  2. Fetch current prices
  3. Compute % change for 🎯 signals
  4. Send summary to Telegram

## Twelve Data Fallback

When Yahoo fails: provides volume, avgVolume, RVOL, priceChange, lastPrice, RSI, SMA21, 52w high.
The 52w high is close-based, from `time_series`, not the quote's intraday high. `monthsInConsolidation` is not set on this path.
