/**
 * Smart Volume Radar — Lean Radar Telegram formatter (stable branch).
 *
 * UNIFIED LINE FORMAT (2026-05-12 redesign):
 * Every stock — in any section, including Silent Watchlist — shows the SAME
 * four metrics, regardless of which signal flagged it:
 *
 *   TICKER (sector) · $price (day%)
 *     📊 RVOL Xx · 📉 ATH−X% · 🪜 S2✓/✗ · ↳ [why it appeared in this section]
 *
 * Rationale: previously each section only displayed the metric it matched on
 * (high-volume showed RVOL; pullback showed ATH%) — making cross-section
 * triage hard. Unified format lets you assess every candidate against all
 * four lenses at a glance.
 *
 * Sections (only rendered when non-empty):
 *   📈 Consolidation Breakout
 *   🔥 High Volume (3x+)
 *   📉 Healthy Pullback
 *
 * Compact mode (2026-12-04, to cut Telegram volume): each section shows at most
 * MAX_PER_SECTION stocks (the list arrives pre-sorted by strength) and the
 * Silently Watching near-misses are NOT sent — both live on the dashboard.
 */
import type { StockData } from '../types/index.js';
import { escapeHtml } from '../utils/escapeHtml.js';
import { isStage2 } from './signals.js';
import type {
    ConsolidationSignal,
    HighVolumeSignal,
    PullbackSignal,
    ConsolidationNearMiss,
    VolumeNearMiss,
    PullbackNearMiss,
    CreepSignal,
} from './signals.js';

/** Stocks shown per section; the rest is summarised as "+N" and lives on the dashboard. */
const MAX_PER_SECTION = 5;
const DASHBOARD_URL = 'https://radar-dashboard-c9o.pages.dev';

export interface LeanScanResult {
    consolidationBreakouts: Array<{ stock: StockData; signal: ConsolidationSignal }>;
    highVolume: Array<{ stock: StockData; signal: HighVolumeSignal }>;
    pullbacks: Array<{ stock: StockData; signal: PullbackSignal }>;
    /** CREEP tier (2026-07-08 study): quiet Stage-2 leaders near highs. 63d-horizon position signal. */
    creep: Array<{ stock: StockData; signal: CreepSignal }>;
    nearConsolidation: Array<{ stock: StockData; signal: ConsolidationNearMiss }>;
    nearVolume: Array<{ stock: StockData; signal: VolumeNearMiss }>;
    nearPullback: Array<{ stock: StockData; signal: PullbackNearMiss }>;
    /**
     * Stocks that were in yesterday's Silent Watchlist (any near-*) and
     * fired a REAL signal today. Highest-quality cohort empirically:
     * SNDK, MXL, LITE all came through this path in 2025-2026 (per
     * scripts/analyze-silent-watchlist-conversion.ts).
     * Populated by lean.ts if a yesterday snapshot exists; empty otherwise.
     */
    graduated?: Array<{
        stock: StockData;
        primary: 'breakout' | 'highVol' | 'pullback';
        primaryDetail: string;
        wasNear: Array<'nearBreakout' | 'nearVol' | 'nearPullback'>;
        daysOnWatchlist: number;
    }>;
    /** SPY tape context (2026-07-08 regime study). Absent if the SPY fetch failed. */
    regime?: { spyAboveSma50: boolean; spyAboveSma200: boolean };
}

/**
 * Direction tag for a high-volume day — accumulation vs distribution.
 * Empirical: UPWK 6.5x RVOL on −16.9% day = selling climax (drag).
 * SNDK 3.5x RVOL on +8% day → +1523% over 11 months (accumulation).
 * Same `RVOL ≥ 3x` signal, opposite outcomes — direction matters.
 *
 * Returns the emoji + label, or null when the day is ambiguous (|change| < 1.5%).
 */
function volumeDirection(stock: StockData): { emoji: string; label: string } {
    const pc = stock.priceChange ?? 0;
    if (pc >= 1.5) return { emoji: '🔥↑', label: 'accumulation' };
    if (pc <= -1.5) return { emoji: '🔥↓', label: 'distribution — climax risk' };
    return { emoji: '🔥➡️', label: 'mixed day' };
}

function tickerLink(stock: StockData): string {
    const isIsraeli = stock.ticker.endsWith('.TA');
    const tvTicker = stock.ticker.replace('.TA', '');
    const encTv = encodeURIComponent(isIsraeli ? 'TASE-' + tvTicker : tvTicker);
    return `<a href="https://www.tradingview.com/symbols/${encTv}">${escapeHtml(stock.ticker)}</a>`;
}

function fmtPrice(p: number | undefined): string {
    if (p == null) return '?';
    return p < 10 ? p.toFixed(3) : p < 100 ? p.toFixed(2) : p.toFixed(1);
}

function fmtRvol(r: number | undefined): string {
    if (r == null) return '?';
    return `${r.toFixed(1)}x`;
}

function fmtPct(p: number | undefined): string {
    if (p == null) return '?';
    const sign = p >= 0 ? '+' : '';
    return `${sign}${p.toFixed(1)}%`;
}

/** Render the shared metrics block — `📊 RVOL · 📉 ATH · 🪜 S2`. */
function metricsBlock(stock: StockData): string {
    const stageFlag = isStage2(stock) ? '✓' : '✗';
    const athPart = stock.pctFromAth != null ? `📉 ATH ${fmtPct(stock.pctFromAth)}` : '📉 ATH ?';
    return `📊 RVOL ${fmtRvol(stock.rvol)}  ·  ${athPart}  ·  🪜 S2${stageFlag}`;
}

/** Render the identity line — `TICKER (sector) · $price (day%)`. */
function identityLine(stock: StockData): string {
    const sectorTag = stock.sector ? ` <i>(${escapeHtml(stock.sector)})</i>` : '';
    return `${tickerLink(stock)}${sectorTag}  ·  $${fmtPrice(stock.lastPrice)}  (${fmtPct(stock.priceChange)})`;
}

/** Render a full per-stock block: identity + metrics + reason. */
function stockBlock(stock: StockData, reason: string): string {
    return (
        `${identityLine(stock)}\n` +
        `  ${metricsBlock(stock)}  ·  ↳ ${reason}`
    );
}

/**
 * Build the "also-matches" badge for a stock. Lean signals are orthogonal
 * (breakout / high-vol / pullback can all fire on the same stock), so we
 * pre-compute which extras to badge under the PRIMARY section.
 *
 * Priority: breakout > pullback > high-volume. A stock is rendered once
 * under its primary; the others become badges like "+ 🔥 5.2x" or
 * "+ 📉 -18.7%" appended to the reason line.
 */
function buildSecondaryBadges(
    ticker: string,
    primary: 'breakout' | 'volume' | 'pullback' | 'creep',
    result: LeanScanResult
): string {
    const badges: string[] = [];
    if (primary !== 'breakout') {
        const b = result.consolidationBreakouts.find((r) => r.stock.ticker === ticker);
        if (b) badges.push(`+ 📈 בסיס ${b.signal.window}`);
    }
    if (primary !== 'pullback') {
        const p = result.pullbacks.find((r) => r.stock.ticker === ticker);
        if (p) badges.push(`+ 📉 Pullback ${fmtPct(p.signal.pctFromAth)}`);
    }
    if (primary !== 'volume') {
        const v = result.highVolume.find((r) => r.stock.ticker === ticker);
        if (v) {
            const tag = v.signal.level === 'extreme' ? '⚡ EXTREME' : '🔥';
            badges.push(`+ ${tag} ${fmtRvol(v.stock.rvol)}`);
        }
    }
    return badges.length ? `  ·  <b>${badges.join('  ·  ')}</b>` : '';
}

/** "+N more" line for a section cut at MAX_PER_SECTION; empty when nothing was hidden. */
function moreLine(total: number): string {
    const hidden = total - MAX_PER_SECTION;
    return hidden > 0 ? `<i>+${hidden} נוספות בדשבורד</i>` : '';
}

/** Top-level format function. Deduplicates per ticker — same stock appears
 * once, in its primary section, with badges for other matching signals. */
export function formatLeanReport(date: string, result: LeanScanResult): string {
    const parts: string[] = [];

    // Header
    parts.push(
        `🪶 <b>LEAN RADAR</b>\n` +
            `📅 <code>${date}</code>\n` +
            `<i>סדר: 🎓 graduated → 📉 pullback → 🐢 creep → 📈 breakout → 🔥 volume</i>\n` +
            `<i>כל מנייה: 📊 RVOL · 📉 ATH% · 🪜 Stage2 · + badge אם תואם כמה</i>\n` +
            `━━━━━━━━━━━━━━━━━━━━━━`
    );

    // Tape context (2026-07-08 regime study): pullbacks of leaders in weak
    // tape were the strongest measured setup — surface the regime up top.
    if (result.regime) {
        const tape = result.regime.spyAboveSma50
            ? '🌡️ שוק: SPY מעל SMA50 — מצב רגיל'
            : '🌡️ <b>שוק חלש</b>: SPY מתחת SMA50 — 📉 פולבקים של מובילים = הסטאפ החזק ביותר (win 79% במחקר)';
        parts.push(tape);
    }

    const graduated = result.graduated ?? [];
    const totalReal =
        graduated.length +
        result.consolidationBreakouts.length +
        result.highVolume.length +
        result.pullbacks.length +
        result.creep.length;

    if (totalReal === 0) {
        parts.push(`\n📭 <i>אין איתותים היום — לא breakouts, לא RVOL גבוה, לא pullbacks תקינים.</i>`);
        return parts.join('\n');
    }

    // ─── Dedup: track which tickers we've already rendered. A graduated
    // stock appears in section #1 only (the primary signal that fired
    // today); we suppress its later appearance in pullback/breakout/vol
    // sections AND in Silent Watchlist.
    const renderedTickers = new Set<string>();

    // ─── 1. GRADUATED — yesterday's Silent Watchlist → today's real signal.
    // Empirically the highest-quality cohort. Lead with it.
    if (graduated.length > 0) {
        parts.push(`\n🎓 <b>Graduated מ-Silent Watchlist</b>  ·  ${graduated.length}\n━━━━━━━━━━━━━━━━━━━━━━`);
        for (const g of graduated) {
            const wasNearLabels = g.wasNear.map((n) =>
                n === 'nearBreakout' ? '📈 near-pivot' : n === 'nearVol' ? '🔥 near-3x' : '📉 near-pullback'
            ).join(', ');
            const reason =
                `🎓 אתמול ב-watchlist (${wasNearLabels}, ${g.daysOnWatchlist}d) → היום ${g.primaryDetail}`;
            parts.push(stockBlock(g.stock, reason));
            renderedTickers.add(g.stock.ticker);
        }
    }

    // ─── 2. PULLBACK — best base rate (73% hit, +7.7% median, mdd −2%).
    if (result.pullbacks.length > 0) {
        const items = result.pullbacks.filter((r) => !renderedTickers.has(r.stock.ticker));
        if (items.length > 0) {
            // Stop calibration (2026-07-08 study): median trough after a pullback
            // signal is −8.6% — a −5% stop dies in normal noise (stopped 45%).
            parts.push(
                `\n📉 <b>Pullback תקין (15-25% מ-52w high)</b>  ·  ${items.length}\n` +
                    `<i>🛑 סטופ −10..−12% / SMA50 · אופק 63 יום (הבור החציוני −8.6% — סטופ −5% נזרק ברעש)</i>\n━━━━━━━━━━━━━━━━━━━━━━`
            );
            for (const { stock, signal } of items.slice(0, MAX_PER_SECTION)) {
                const reason =
                    `📉 Pullback בריא (${fmtPct(signal.pctFromAth)} מ-ATH $${fmtPrice(stock.ath)}, מעל SMA200)` +
                    buildSecondaryBadges(stock.ticker, 'pullback', result);
                parts.push(stockBlock(stock, reason));
                renderedTickers.add(stock.ticker);
            }
            for (const { stock } of items.slice(MAX_PER_SECTION)) renderedTickers.add(stock.ticker);
            if (items.length > MAX_PER_SECTION) parts.push(moreLine(items.length));
        }
    }

    // ─── 2b. CREEP — quiet Stage-2 leaders near highs (2026-07-08 study:
    // covers the 58% of explosive moves that launch with NO volume anomaly;
    // +13.25% med63 with the $10M liquidity floor). 63-day position signal.
    if (result.creep.length > 0) {
        const items = result.creep.filter((r) => !renderedTickers.has(r.stock.ticker));
        if (items.length > 0) {
            parts.push(`\n🐢 <b>זחילה שקטה — מוביל על שיא, נפח רדום</b>  ·  ${items.length}\n<i>אופק 63 יום</i>\n━━━━━━━━━━━━━━━━━━━━━━`);
            for (const { stock, signal } of items.slice(0, MAX_PER_SECTION)) {
                const reason =
                    `🐢 mom63 +${signal.mom63.toFixed(0)}% · ${signal.pctFromAth.toFixed(1)}% מהשיא · RVOL רדום` +
                    buildSecondaryBadges(stock.ticker, 'creep', result);
                parts.push(stockBlock(stock, reason));
                renderedTickers.add(stock.ticker);
            }
            for (const { stock } of items.slice(MAX_PER_SECTION)) renderedTickers.add(stock.ticker);
            if (items.length > MAX_PER_SECTION) parts.push(moreLine(items.length));
        }
    }

    // ─── 3. BREAKOUT — rarest (211/yr) but signature setup.
    if (result.consolidationBreakouts.length > 0) {
        const items = result.consolidationBreakouts.filter((r) => !renderedTickers.has(r.stock.ticker));
        if (items.length > 0) {
            parts.push(`\n📈 <b>פריצת קונסולידציה</b>  ·  ${items.length}\n━━━━━━━━━━━━━━━━━━━━━━`);
            for (const { stock, signal } of items.slice(0, MAX_PER_SECTION)) {
                const reason =
                    `📈 שובר בסיס ${signal.window} (טווח ${signal.baseRangePct.toFixed(1)}%, פיבוט $${fmtPrice(signal.windowHigh)})` +
                    buildSecondaryBadges(stock.ticker, 'breakout', result);
                parts.push(stockBlock(stock, reason));
                renderedTickers.add(stock.ticker);
            }
            for (const { stock } of items.slice(MAX_PER_SECTION)) renderedTickers.add(stock.ticker);
            if (items.length > MAX_PER_SECTION) parts.push(moreLine(items.length));
        }
    }

    // ─── 4. HIGH VOLUME — context with direction tag (accumulation vs distribution).
    if (result.highVolume.length > 0) {
        const items = result.highVolume.filter((r) => !renderedTickers.has(r.stock.ticker));
        if (items.length > 0) {
            parts.push(`\n🔥 <b>נפח גבוה — 3x+</b>  ·  ${items.length}\n━━━━━━━━━━━━━━━━━━━━━━`);
            for (const { stock, signal } of items.slice(0, MAX_PER_SECTION)) {
                const dir = volumeDirection(stock);
                const extreme = signal.level === 'extreme' ? '⚡ EXTREME ' : '';
                // A-tier (2026-07-08 study): Stage2 leader near highs — 2x forward returns.
                const leaderTag = signal.leader ? '🥇 מוביל ' : '';
                // 2026-07-08 study: rvol>=8 = climax/news spike (+0.58% med21) — warn.
                const climaxTag = signal.climax ? ' ⚠️ קליימקס' : '';
                const reason =
                    `${leaderTag}${extreme}${dir.emoji} ${dir.label} (${fmtRvol(stock.rvol)})${climaxTag}` +
                    buildSecondaryBadges(stock.ticker, 'volume', result);
                parts.push(stockBlock(stock, reason));
                renderedTickers.add(stock.ticker);
            }
            for (const { stock } of items.slice(MAX_PER_SECTION)) renderedTickers.add(stock.ticker);
            if (items.length > MAX_PER_SECTION) parts.push(moreLine(items.length));
        }
    }

    // Silently Watching (near-misses) is deliberately not sent to Telegram any
    // more: those stocks have no real signal yet. They stay on the dashboard.
    parts.push(`\n<a href="${DASHBOARD_URL}">📊 הכל בדשבורד</a>`);

    return parts.join('\n');
}
