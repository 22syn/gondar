// Browser checks for the static dashboard. Every /api/* call is mocked; no network, no keys.
// Usage: node dashboard/tests/ui/run.mjs [filter]   (filter = part of a *.ui.mjs file name)
// Needs Playwright from the machine (not a repo dependency). Not part of CI.
// CHARTJS_PATH = local chart.umd.min.js (4.5.1); without it a small stub stands in.
import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const PUBLIC = join(here, '../../public');

const chartFile = process.env.CHARTJS_PATH
  ? await readFile(process.env.CHARTJS_PATH, 'utf8')
  : null;
const CHART_STUB = 'window.Chart = class { destroy() {} resize() {} update() {} };';
// The icon font is not fetched: give each icon a fixed box so layout matches the real page.
const FONT_STUB = '.material-symbols-outlined{display:inline-block;width:1em;overflow:hidden;white-space:nowrap;color:transparent}';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

const server = createServer(async (req, res) => {
  const path = normalize(new URL(req.url, 'http://x').pathname).replace(/^\/$/, '/index.html');
  try {
    let body = await readFile(join(PUBLIC, path), 'utf8');
    // The stub cannot match the real file's hash.
    if (path === '/index.html' && !chartFile) body = body.replace(/\s+integrity="[^"]*"/, '');
    res.writeHead(200, { 'content-type': `${TYPES[extname(path)] ?? 'text/plain'}; charset=utf-8` });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}`;

export const DAY_B = '2026-12-28';
export const DAY_A = '2026-12-24';
export const row = (ticker, extra = {}) => ({
  ticker, scan_date: DAY_B, region: 'US', sector: 'Tech', signal: 'pullback', signals: 'pullback',
  signal_count: 1, rvol: 1.5, ath_pct: -18, day_pct: 1.2, stage2: 1, dist_pivot: 2, score: 72,
  price: 100, rs: 85, streak: 1, ...extra,
});
export const day = (scan_date, extra = {}) => ({
  scan_date, total: 1, score70: 1, rs80: 1, last_run: `${scan_date}T21:00:00Z`, ...extra,
});
const DEFAULTS = {
  '/api/summary': [day(DAY_B), day(DAY_A)],
  '/api/signals': [row('AAA')],
  '/api/tickers': [],
  '/api/watchlist': { updatedAt: null, watchlists: {} },
  '/api/market-context': [],
  '/api/subsectors': {},
  '/api/base-scan': { ready: false },
};

// The repo may carry a Playwright whose browser build is not installed; the machine-wide one is the fallback.
async function launch() {
  let error;
  for (const from of [import.meta.url, join(tmpdir(), 'resolve.js')]) {
    try {
      return await createRequire(from)('playwright').chromium.launch();
    } catch (e) {
      error = e;
    }
  }
  throw error;
}
const browser = await launch();
const contexts = [];

/**
 * Open the dashboard. `api[path]` is a JSON body, or a function (url) => ({ status, body, delay }).
 */
async function open({ api = {}, width = 1280, height = 900, now = '2026-12-29T10:00:00Z', chart = true, ready = true } = {}) {
  const context = await browser.newContext({ viewport: { width, height } });
  contexts.push(context);
  const page = await context.newPage();
  page.setDefaultTimeout(4000);
  await page.clock.setFixedTime(new Date(now));
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route((url) => !url.href.startsWith(base), (route) => {
    const url = route.request().url();
    const headers = { 'access-control-allow-origin': '*' };
    if (url.includes('chart.umd') && chart) {
      return route.fulfill({ body: chartFile ?? CHART_STUB, contentType: 'text/javascript', headers });
    }
    if (url.includes('fonts.googleapis')) return route.fulfill({ body: FONT_STUB, contentType: 'text/css', headers });
    return route.abort();
  });
  await page.route(`${base}/api/**`, async (route) => {
    const url = new URL(route.request().url());
    const given = api[url.pathname] ?? DEFAULTS[url.pathname];
    const answer = typeof given === 'function' ? given(url)
      : given === undefined ? { status: 404, body: {} } : { body: given };
    if (answer.delay) await new Promise((ok) => setTimeout(ok, answer.delay));
    await route.fulfill({ status: answer.status ?? 200, contentType: 'application/json', body: JSON.stringify(answer.body ?? {}) })
      .catch(() => {}); // the page may already be closed
  });
  await page.goto(base);
  if (ready) await page.waitForFunction(() => document.querySelector('#state-msg').hidden
    && document.querySelector('#grid-body').children.length > 0);
  return { page, errors };
}

const filter = process.argv[2] ?? '';
const files = (await readdir(here)).filter((f) => f.endsWith('.ui.mjs') && f.includes(filter)).sort();
let passed = 0;
let failed = 0;

// Imported lazily so the helpers above exist when a case file imports them.
setImmediate(async () => {
  for (const file of files) {
    const { default: cases } = await import(pathToFileURL(join(here, file)));
    for (const [name, check] of cases) {
      try {
        await check({ open });
        passed += 1;
        console.log(`ok   ${file}: ${name}`);
      } catch (e) {
        failed += 1;
        console.log(`FAIL ${file}: ${name}\n     ${String(e.message).split('\n').slice(0, 4).join('\n     ')}`);
      }
      await Promise.all(contexts.splice(0).map((c) => c.close()));
    }
  }
  await browser.close();
  server.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exitCode = failed || !files.length ? 1 : 0;
});
