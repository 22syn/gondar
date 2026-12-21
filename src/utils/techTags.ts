/**
 * Daily technical event tags — Lean Radar only. DISPLAY ONLY: nothing gates or scores on them.
 *
 * Definitions (all judged on the last bar of the series):
 *  - reclaim21 / reclaim50: previous close under the SMA, this close above it, on volume.
 *  - lost21 / lost50: the mirror image, on volume.
 *  - pocketPivot: up day whose volume beats every down-day volume of the prior 10 sessions.
 *  - distribution: within 10% of the 52-week high with 5+ distribution days (close down 0.2%+
 *    on more volume than the day before) in the last 25 sessions.
 * "On volume" = at least 1.3 times the average of the prior 50 sessions.
 */
export type TechTag = 'reclaim21' | 'reclaim50' | 'lost21' | 'lost50' | 'pocketPivot' | 'distribution';

export const TAG_MIN_VOLUME_RATIO = 1.3;
const VOLUME_AVG_DAYS = 50;
const POCKET_LOOKBACK = 10;
const DIST_LOOKBACK = 25;
const DIST_MIN_DAYS = 5;
const DIST_DROP = -0.002;
const DIST_MAX_FROM_HIGH = 0.10;
const YEAR_BARS = 252;

function smaAt(values: number[], n: number, end: number): number | null {
    if (end < n) return null;
    let sum = 0;
    for (let i = end - n; i < end; i++) sum += values[i]!;
    return sum / n;
}

export function techTags(closes: number[], highs: number[], volumes: number[]): TechTag[] {
    const n = closes.length;
    if (n < VOLUME_AVG_DAYS + 2 || volumes.length !== n) return [];
    const c = closes[n - 1]!;
    const prev = closes[n - 2]!;
    const vol = volumes[n - 1]!;
    if (!(vol > 0)) return []; // indices and broken bars carry no volume

    const avg = smaAt(volumes, VOLUME_AVG_DAYS, n - 1)!;
    const onVolume = avg > 0 && vol / avg >= TAG_MIN_VOLUME_RATIO;
    const tags: TechTag[] = [];

    for (const [len, up, down] of [[21, 'reclaim21', 'lost21'], [50, 'reclaim50', 'lost50']] as const) {
        const now = smaAt(closes, len, n);
        const before = smaAt(closes, len, n - 1);
        if (!onVolume || now == null || before == null) continue;
        if (prev < before && c > now) tags.push(up);
        if (prev > before && c < now) tags.push(down);
    }

    if (c > prev) {
        let maxDownVolume = 0;
        for (let i = n - 1 - POCKET_LOOKBACK; i < n - 1; i++) {
            if (closes[i]! < closes[i - 1]!) maxDownVolume = Math.max(maxDownVolume, volumes[i]!);
        }
        if (maxDownVolume > 0 && vol > maxDownVolume) tags.push('pocketPivot');
    }

    const high52 = Math.max(...highs.slice(-YEAR_BARS));
    if (c >= high52 * (1 - DIST_MAX_FROM_HIGH)) {
        let days = 0;
        for (let i = n - DIST_LOOKBACK; i < n; i++) {
            if (closes[i]! / closes[i - 1]! - 1 <= DIST_DROP && volumes[i]! > volumes[i - 1]!) days++;
        }
        if (days >= DIST_MIN_DAYS) tags.push('distribution');
    }
    return tags;
}
