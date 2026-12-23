/**
 * Minimal Cloudflare D1 HTTP client, used by the maintenance scripts.
 */

export interface D1Config {
    accountId: string;
    databaseId: string;
    apiToken: string;
}

export interface Batch {
    sql: string;
    params: unknown[];
}

/**
 * Execute one SQL batch against D1.
 *
 * Throws on failure — callers decide whether that is fatal. For scan ingests it
 * is NOT: the Telegram report has already gone out by then, so a D1 outage must
 * never fail the scan.
 */
export async function runBatch(batch: Batch, cfg: D1Config): Promise<void> {
    const url = `https://api.cloudflare.com/client/v4/accounts/${cfg.accountId}/d1/database/${cfg.databaseId}/query`;
    const res = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${cfg.apiToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sql: batch.sql, params: batch.params }),
    });
    if (!res.ok) throw new Error(`D1 request failed ${res.status}: ${await res.text()}`);
    const body = (await res.json()) as { success: boolean; errors?: unknown };
    if (!body.success) throw new Error(`D1 error: ${JSON.stringify(body.errors)}`);
}
