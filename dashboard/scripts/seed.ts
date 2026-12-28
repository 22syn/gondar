// dashboard/scripts/seed.ts
import fs from 'node:fs';
import path from 'node:path';
import { ensureSchema, ingestRows, ingestSeries, ingestSubSectors, type Row, type SeriesEntry } from '../src/ingestD1.js';

const RESULTS = process.argv[2] ?? path.resolve('../results');
const cfg = {
  accountId: process.env.CF_ACCOUNT_ID!,
  databaseId: process.env.D1_DATABASE_ID!,
  apiToken: process.env.CF_API_TOKEN!,
};
if (!cfg.accountId || !cfg.databaseId || !cfg.apiToken) {
  console.error('Set CF_ACCOUNT_ID, D1_DATABASE_ID, CF_API_TOKEN'); process.exit(2);
}

await ensureSchema(cfg);

const files = fs.readdirSync(RESULTS).filter((f) => /^dashboard-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
let total = 0;
const runStamp = new Date().toISOString();
for (const f of files) {
  const rows = JSON.parse(fs.readFileSync(path.join(RESULTS, f), 'utf8')) as Row[];
  await ingestRows(rows, cfg, runStamp);
  total += rows.length;
  console.log(`✓ ${f}: ${rows.length} rows`);
}
console.log(`Seeded ${total} rows from ${files.length} days`);

// Sub-sector labels are display only, like the candles below.
const subFile = path.join(RESULTS, 'subsectors.json');
if (fs.existsSync(subFile)) {
  try {
    const map = JSON.parse(fs.readFileSync(subFile, 'utf8')) as Record<string, string>;
    await ingestSubSectors(map, cfg);
    console.log(`✓ sub-sectors: ${Object.keys(map).length} tickers`);
  } catch (e) {
    console.warn(`::warning::sub-sector ingest failed: ${(e as Error).message}`);
  }
}

// Chart candles are display only: a failure here must not hide that the rows above were ingested.
for (const f of fs.readdirSync(RESULTS).filter((n) => /^series-\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort()) {
  try {
    const entries = JSON.parse(fs.readFileSync(path.join(RESULTS, f), 'utf8')) as SeriesEntry[];
    await ingestSeries(entries, cfg);
    console.log(`✓ ${f}: ${entries.length} series`);
  } catch (e) {
    console.warn(`::warning::chart series ingest failed for ${f}: ${(e as Error).message}`);
  }
}
