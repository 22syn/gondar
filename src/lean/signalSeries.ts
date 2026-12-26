import fs from 'node:fs';
import path from 'node:path';
import { normalizePriceUnitJumps } from '../services/marketData.js';

/** Bars kept per ticker: 6 months on screen plus warm-up for the 150-day average. */
export const SERIES_BARS = 400;

export interface OhlcInput {
    opens: number[]; highs: number[]; lows: number[]; closes: number[]; volumes: number[]; dates: string[];
}

export interface SignalSeries {
    ticker: string; d: string[]; o: number[]; h: number[]; l: number[]; c: number[]; v: number[];
}

/** Daily candles up to the scan date, in one price unit. Null when nothing is usable. DISPLAY ONLY. */
export function buildSignalSeries(ticker: string, input: OhlcInput, scanDate: string): SignalSeries | null {
    // A delayed run can already see the next session's partial bar, so cut at the scan date.
    const end = input.dates.findIndex((d) => d > scanDate);
    const cut = end === -1 ? input.closes.length : end;
    const from = Math.max(0, cut - SERIES_BARS);
    const copy = {
        opens: input.opens.slice(0, cut), highs: input.highs.slice(0, cut),
        lows: input.lows.slice(0, cut), closes: input.closes.slice(0, cut),
    };
    normalizePriceUnitJumps(copy);
    const round = (x: number): number => Math.round(x * 10000) / 10000;
    const d = input.dates.slice(from, cut);
    if (d.length === 0) return null;
    return {
        ticker, d,
        o: copy.opens.slice(from).map(round),
        h: copy.highs.slice(from).map(round),
        l: copy.lows.slice(from).map(round),
        c: copy.closes.slice(from).map(round),
        v: input.volumes.slice(from, cut),
    };
}

/** Writes results/series-{date}.json for the D1 ingest. Returns how many tickers were written. */
export function writeSignalSeries(
    scanDate: string, tickers: readonly string[], ohlc: ReadonlyMap<string, OhlcInput>, resultsDir: string,
): number {
    const out: SignalSeries[] = [];
    for (const ticker of new Set(tickers)) {
        const input = ohlc.get(ticker);
        const series = input ? buildSignalSeries(ticker, input, scanDate) : null;
        if (series) out.push(series);
    }
    fs.mkdirSync(resultsDir, { recursive: true });
    fs.writeFileSync(path.join(resultsDir, `series-${scanDate}.json`), JSON.stringify(out));
    return out.length;
}
