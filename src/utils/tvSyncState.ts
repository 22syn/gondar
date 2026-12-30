/** Pure decisions of the TradingView watchlist sync (scripts/sync-tv-watchlist.ts runs on import). */

export interface TvStateEntry {
    ticker: string;
    signalDate: string;
    exchange?: string;
}

export interface WorkflowRun {
    databaseId: number;
    event: string;
}

export function tickerKey(symbol: string): string {
    return symbol.split(':').pop()!.toUpperCase();
}

/** Scan date from the list file's "###Title — YYYY-MM-DD" header. */
export function parseScanDate(content: string): string | null {
    return content.match(/^###.*— (\d{4}-\d{2}-\d{2})\s*$/m)?.[1] ?? null;
}

/** First-seen date, else the date the previous state shows, else the scan date. */
export function signalDateOf(
    key: string,
    firstSeen: Record<string, string>,
    previous: TvStateEntry[] | undefined,
    scanDate: string
): string {
    return firstSeen[key] ?? previous?.find((e) => e.ticker === key)?.signalDate ?? scanDate;
}

/**
 * First-seen dates after this run. A target ticker restarts at the scan date only
 * when it is absent from both the TradingView read and the previous state: the read
 * alone can be partial. No previous state at all proves nothing, so dates are kept.
 */
export function resolveFirstSeen(input: {
    target: string[];
    current: string[];
    previous: TvStateEntry[] | undefined;
    firstSeen: Record<string, string>;
    scanDate: string;
}): Record<string, string> {
    const { previous, scanDate } = input;
    const next = { ...input.firstSeen };
    const inList = new Set([...input.current.map(tickerKey), ...(previous ?? []).map((e) => e.ticker)]);
    for (const key of input.target.map(tickerKey)) {
        next[key] = !previous || inList.has(key) ? signalDateOf(key, next, previous, scanDate) : scanDate;
    }
    return next;
}

/**
 * What the list should hold after the run: (current + added) - removed. After a
 * partial read the previous tickers stay too, or the next run would see them as returned.
 */
export function expectedContents(input: {
    current: string[];
    toAdd: string[];
    toRemove: string[];
    previous: TvStateEntry[] | undefined;
    partialRead: boolean;
}): string[] {
    const removed = new Set(input.toRemove.map(tickerKey));
    const unread = input.partialRead ? (input.previous ?? []).map((e) => e.ticker) : [];
    const keys = [...input.current, ...input.toAdd, ...unread].map(tickerKey);
    return [...new Set(keys)].filter((k) => !removed.has(k));
}

/** Newest run (gh lists newest first) started by the schedule or by hand. */
export function pickScanRun(runs: WorkflowRun[]): WorkflowRun | undefined {
    return runs.find((r) => r.event === 'schedule' || r.event === 'workflow_dispatch');
}

/** A list with nothing to change counts as synced, so zero means no list was processed. */
export function syncFailed(listsSynced: number): boolean {
    return listsSynced === 0;
}
