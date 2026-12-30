# Indicator Data Sources — Fetch vs Calculate

Compares APIs that provide pre-calculated technical indicators vs. local calculation.

---

## Summary

| Indicator | Fetch Available? | Best Source | Notes |
|-----------|------------------|-------------|-------|
| **RVOL** | Partial | Twelve Data Quote | `volume / average_volume` from quote endpoint |
| **RSI** | ✅ Yes | Twelve Data, Alpha Vantage, Finnhub | Pre-calculated |
| **SMA21** | ✅ Yes | Twelve Data, Alpha Vantage, Finnhub | Pre-calculated |
| **ATH** | Partial | Calculated from closes | We use the close-based 52w high; the quote's 52w high is intraday, so it is not used |

---

## 1. Twelve Data (already integrated)

**Env var:** `TWELVE_DATA_API_KEY`

| Indicator | Endpoint | Example |
|-----------|----------|---------|
| RSI | `GET /rsi` | `?symbol=AAPL&interval=1day&time_period=14` |
| SMA21 | `GET /sma` | `?symbol=AAPL&interval=1day&time_period=21&series_type=close` |
| RVOL | From `GET /quote` | `rvol = volume / average_volume` |
| 52w High (ATH proxy) | From `GET /time_series` | Highest close; the quote's `fifty_two_week.high` is intraday and not used |

**Pros:** Already integrated, free tier, RSI/SMA/RVOL/52w high all available
**Cons:** Rate limits on free tier; 52w high ≠ true all-time high

---

## 2. Alpha Vantage (not integrated)

**Env var:** `ALPHAVANTAGE_API_KEY` (free at alphavantage.co)

| Indicator | Endpoint |
|-----------|----------|
| RSI | `GET /query?function=RSI&symbol=AAPL&interval=daily&time_period=14` |
| SMA | `GET /query?function=SMA&symbol=AAPL&interval=daily&time_period=21&series_type=close` |

**Pros:** 50+ technical indicators, official provider
**Cons:** Free tier ~25 req/day; may need multiple calls per symbol

---

## 3. Finnhub (already used for fundamentals)

**Env var:** `FINNHUB_API_KEY`

| Indicator | Endpoint |
|-----------|----------|
| RSI, SMA | `/indicator` — Technical indicators API |
| Quote | `/quote` — volume, price, etc. |
| Candles | `/stock/candle` — OHLCV for custom calculations |

**Pros:** Single key for fundamentals + indicators
**Cons:** Need to verify exact indicator params and rate limits per plan

---

## 4. RVOL — No Dedicated Endpoint

No mainstream free API exposes "relative volume" as a standalone metric. Always derived as:

```
RVOL = current_volume / average_volume
```

RVOL is always calculated from raw volume, regardless of data source.

---

## Current Implementation

| Path | RSI, SMA21 | RVOL | 52w high |
|---|---|---|---|
| Classic scan, Yahoo (`fetchYahooChartAsOfDate`) | Calculated locally | Calculated | Close-based, from history |
| Live Yahoo fetch (`fetchFromYahooChart`) | Twelve Data if its key is set and `USE_FETCHED_INDICATORS` is not `false`; else calculated | Calculated | Close-based, from history |
| Twelve Data fallback (`fetchFromTwelveData`) | Fetched | From quote | Close-based, from `time_series` |
