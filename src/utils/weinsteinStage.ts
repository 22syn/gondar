/**
 * Approximate Weinstein stage (1-4) from daily closes — Lean Radar only.
 *
 * Port of weinstein_stage() in scripts/base-scan/scan.py so the daily signals table and the
 * bases tab classify a series the same way. Keep the two in step. DISPLAY ONLY: nothing gates
 * or scores on it.
 */
export type WeinsteinStage = 1 | 2 | 3 | 4;

const MIN_BARS = 200;
const SLOPE_LOOKBACK = 20;

function meanEndingAt(values: number[], n: number, end: number): number {
    let sum = 0;
    for (let i = end - n; i < end; i++) sum += values[i]!;
    return sum / n;
}

/** null when fewer than 200 closes (the average that defines the stages does not exist yet). */
export function weinsteinStage(closes: number[]): WeinsteinStage | null {
    const len = closes.length;
    if (len < MIN_BARS) return null;
    const c = closes[len - 1]!;
    const m50 = meanEndingAt(closes, 50, len);
    const m150 = meanEndingAt(closes, 150, len);
    const m200 = meanEndingAt(closes, 200, len);
    if (![c, m50, m150, m200].every(Number.isFinite)) return null;
    const slope200 = len >= MIN_BARS + SLOPE_LOOKBACK + 1
        ? m200 - meanEndingAt(closes, 200, len - SLOPE_LOOKBACK)
        : 0;

    if (c > m50 && m50 > m150 && m150 > m200 && slope200 > 0) return 2;
    if (c < m50 && m50 < m150 && m150 < m200 && slope200 < 0) return 4;
    if (c > m200 && m50 < m200) return 1;
    if (c < m50 && c > m200) return 3;
    if (c < m200) return slope200 < 0 ? 4 : 1;
    return 3;
}
