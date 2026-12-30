import assert from 'node:assert/strict';
import { loadApp } from './loadApp.mjs';
import { DAY_A, DAY_B, row } from './run.mjs';

const { structureStatus, marketVerdict, buildSinceSignal } = loadApp(['structureStatus', 'marketVerdict', 'buildSinceSignal']);
const series = (closes) => ({ d: closes.map((c) => c[0]), c: closes.map((c) => c[1]) });
const pick = { scan_date: DAY_A, price: 100 };

/** One market_context row with every percentile in the middle unless overridden. */
const market = (scan_date, pct = {}, extra = {}) => ({
  scan_date, warn_count: 0, spx_close: 6100, spx_support: 6000, spx_dist_sma150: -4, spx_dist_sma200: 3,
  s5fi: 40, vix: 20,
  pct: { spx_dist_sma150: 50, rsp_slope21: 50, vix: 50, xlp_spx_slope21: 50, xly_xlp_slope21: 50, s5fi: 50, universe_breadth: 50, breadth_spread: 50, ...pct },
  ...extra,
});

export default [
  ['4: price structure breaks against the previous day support', () => {
    const prev = market(DAY_A);
    const broke = market(DAY_B, {}, { spx_close: 5900, spx_support: 5800 });
    assert.equal(structureStatus(broke, prev).word, 'נשבר');
    assert.equal(structureStatus(market(DAY_B), prev).word, 'שלם');
    assert.equal(structureStatus(broke, market(DAY_A, {}, { spx_support: null })).cls, 'unscored');
    assert.equal(structureStatus(broke).cls, 'unscored');
    assert.equal(marketVerdict(broke, prev).cls, 'hot');
    assert.equal(marketVerdict(market(DAY_B), prev).cls, 'calm');
  }],

  ['a market day without percentiles is never called fine', () => {
    const empty = { scan_date: DAY_B, warn_count: null, pct: {} };
    assert.equal(marketVerdict(empty).cls, 'unscored');
    assert.equal(marketVerdict({ ...empty, spy_wr_1w: -85 }).cls, 'hot');
  }],

  ['38: a split between the signal and today does not read as a crash', () => {
    const r = buildSinceSignal(pick, 55, DAY_B, series([[DAY_A, 50], [DAY_B, 55]]));
    assert.equal(r.then, 50);
    assert.equal(Math.round(r.pct), 10);
    assert.equal(r.split, false);
  }],

  ['38: a series that ends early is checked against the latest price', () => {
    const early = series([['2026-12-23', 48], [DAY_A, 50]]);
    const ok = buildSinceSignal(pick, 55, DAY_B, early);
    assert.equal(Math.round(ok.pct), 10);
    const split = buildSinceSignal(pick, 5, DAY_B, early);
    assert.equal(split.pct, null);
    assert.equal(split.split, true);
  }],

  ['38: without a series a deep fall hides the percent, a big rise keeps it with a note', () => {
    const fall = buildSinceSignal(pick, 11, DAY_B, null);
    assert.equal(fall.pct, null);
    assert.equal(fall.split, true);
    const rise = buildSinceSignal(pick, 190, DAY_B, null);
    assert.equal(Math.round(rise.pct), 90);
    assert.equal(rise.split, true);
    const real = buildSinceSignal(pick, 190, DAY_B, series([[DAY_A, 100], [DAY_B, 190]]));
    assert.equal(Math.round(real.pct), 90);
    assert.equal(real.split, false);
  }],

  ['38: the history panel reads the candle series', async ({ open }) => {
    const appearance = row('AAA', { scan_date: DAY_A, price: 1000 });
    const { page } = await open({
      api: {
        '/api/ticker': {
          ticker: 'AAA', total: 1, appearances: [appearance], by_signal: {}, first_seen: DAY_A, last_seen: DAY_A,
          scanned_days: 2, latest_price: 110, latest_price_date: DAY_B,
        },
        '/api/signal-series': series([[DAY_A, 100], [DAY_B, 110]]),
      },
    });
    await page.fill('#search', 'AAA');
    await page.press('#search', 'Enter');
    await page.click('.th-row');
    await page.waitForSelector('#th-since:not([hidden])');
    assert.match(await page.locator('#th-since').innerText(), /\+10\.0%/);
  }],

  ['8: pivot distance uses the bases sign, below the pivot is negative', async ({ open }) => {
    const { page } = await open({ api: { '/api/signals': [row('AAA', { dist_pivot: 2 }), row('BBB', { dist_pivot: 0, rs: 1 })] } });
    const value = () => page.locator('.dd-kv', { hasText: 'מרמת הפריצה' }).locator('.dd-v').innerText();
    await page.click('#grid-body tr >> nth=0');
    assert.equal(await value(), '-2.0%');
    await page.keyboard.press('Escape');
    await page.click('#grid-body tr >> nth=1');
    assert.equal(await value(), 'מעל הרמה');
  }],

  ['10: days on the list are never negative', async ({ open }) => {
    const { page } = await open({
      api: { '/api/watchlist': { updatedAt: DAY_B, watchlists: { List: [{ ticker: 'ZZZ', signalDate: '2026-12-29' }] } } },
    });
    await page.click('#tab-watchlist');
    assert.equal(await page.locator('#watchlist-sections tbody td >> nth=2').innerText(), '0');
  }],

  ['11: opposite-tail readings are not green and the headline is not calm', async ({ open }) => {
    for (const [pct, word] of [
      [{ vix: 99 }, 'פחד גבוה'],
      [{ s5fi: 2 }, 'רוחב חלש'],
      [{ spx_dist_sma150: 3 }, 'מתחת למגמה'],
    ]) {
      const { page } = await open({ api: { '/api/market-context': [market(DAY_A), market(DAY_B, pct)] } });
      await page.waitForSelector('#mc-status:not([hidden])');
      const strip = page.locator('#mc-status');
      assert.doesNotMatch(await strip.getAttribute('class'), /calm/, word);
      assert.match(await strip.innerText(), new RegExp(word));
      await page.click('#market-strip');
      const pill = page.locator('.mcs-pill', { hasText: word });
      assert.equal(await pill.count(), 1, word);
      assert.doesNotMatch(await pill.getAttribute('class'), /calm/);
      await page.context().close();
    }
  }],

  ['32: the phone card shows the stage and the tags', async ({ open }) => {
    const { page } = await open({
      width: 375,
      api: { '/api/signals': [row('AAA', { w_stage: 4, tech_tags: 'lost50' })] },
    });
    const card = await page.locator('.signal-card').innerText();
    assert.match(card, /ירידה/);
    assert.match(card, /שבר ממוצע 50/);
  }],
];
