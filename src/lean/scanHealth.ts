/**
 * Is this scan fit to publish? Pure checks used by `src/lean.ts`, which runs on
 * import and so cannot be unit-tested itself.
 */
import { appendFileSync } from 'node:fs';
import logger from '../utils/logger.js';

/** Below this share of the watchlist the RS ranking and the day's rows are not representative. */
export const MIN_COVERAGE = 0.9;

export function hasEnoughCoverage(fetched: number, total: number): boolean {
    return total > 0 && fetched / total >= MIN_COVERAGE;
}

/** No session for this ticker on the scan date: closed exchange, halted, or no volume that day. */
export function isStale(chart: { lastBarDate: string; lastBarVolume: number }, scanDate: string): boolean {
    return chart.lastBarDate !== scanDate || chart.lastBarVolume === 0;
}

/** Regime for the setup gate. Unknown takes the strict threshold; `undefined` there would mean bull. */
export function gateRegime(regime: 'bull' | 'bear' | null): 'bull' | 'bear' {
    return regime ?? 'bear';
}

/**
 * Tell the workflow that a D1 write failed, through a step output. Not an exit
 * code: that would skip the later ingest step and lose the day's signals too.
 */
export function reportD1Writes(results: boolean[]): void {
    if (results.every(Boolean)) return;
    logger.error('❌ At least one D1 ingest did not complete');
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'd1_write_failed=true\n');
}
