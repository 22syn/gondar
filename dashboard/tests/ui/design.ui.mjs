// The redesigned screens: sorting, chips, calendar keys, market screen, charts and narrow layouts.
import assert from 'node:assert/strict';
import { full } from './fixtures.mjs';
import { DAY_A, DAY_B, day, row } from './run.mjs';

const three = { '/api/signals': [row('AAA', { rs: 60, day_pct: 3 }), row('BBB', { rs: 90, day_pct: 1 }), row('CCC', { rs: 75, day_pct: 2 })] };
const order = (page, sel) => page.locator(`${sel} .tk`).allInnerTexts();
const LONG = {
  ...full,
  '/api/signals': [
    row('VERYLONG-B.ST', {
      sector: 'Semiconductors and Semiconductor Equipment Manufacturing', signal: 'setupClose', graduated_from: 'nearHighVol',
      signals: 'setupClose,pullback,highVolume,creep', signal_count: 4, w_stage: 4, tech_tags: 'reclaim21,reclaim50,pocketPivot,distribution',
      price: 1234567.89, day_pct: -112.4, rvol: 1234.5, ath_pct: -88.8, streak: 121, score_delta: -45, rs: 99,
    }),
    row('NUL', { sector: null, rs: null, rvol: null, ath_pct: null, day_pct: null, score: null, price: null, dist_pivot: null, wr14: null, w_stage: null }),
  ],
  '/api/subsectors': { 'VERYLONG-B.ST': 'Integrated Device Manufacturers and Foundries' },
};

export default [
  ['77: a phone can sort, and flip the direction', async ({ open }) => {
    const { page } = await open({ width: 390, api: three });
    assert.deepEqual(await order(page, '#card-list'), ['BBB', 'CCC', 'AAA']);
    await page.selectOption('#sort', 'day_pct');
    assert.deepEqual(await order(page, '#card-list'), ['AAA', 'CCC', 'BBB']);
    await page.click('#btn-sort-dir');
    assert.deepEqual(await order(page, '#card-list'), ['BBB', 'CCC', 'AAA']);
  }],

  ['96: the table sorts from the keyboard, says so, and keeps focus', async ({ open }) => {
    const { page } = await open({ api: three });
    const head = page.locator('#grid-head [data-k="rs"]');
    await head.focus();
    await page.keyboard.press('Enter');
    assert.deepEqual(await order(page, '#grid-body'), ['AAA', 'CCC', 'BBB']);
    assert.equal(await page.locator('#grid-head th[aria-sort="ascending"]').count(), 1);
    assert.equal(await page.evaluate(() => document.activeElement.dataset.k), 'rs');
  }],

  ['96: arrow keys walk the calendar across months and Enter picks a day', async ({ open }) => {
    const { page } = await open({ api: { '/api/summary': [day(DAY_B), day(DAY_A), day('2026-11-27')] } });
    await page.click('#btn-date-picker');
    const at = () => page.evaluate(() => document.activeElement.dataset.date);
    assert.equal(await at(), DAY_B);
    await page.keyboard.press('ArrowRight'); // the page is right to left: right is earlier
    assert.equal(await at(), DAY_A);
    await page.keyboard.press('ArrowRight');
    assert.equal(await at(), '2026-11-27');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await at(), DAY_A);
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#selected-date').innerText(), '24.12.2026');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'btn-date-picker');
  }],

  ['chips count and filter by any signal of a row, and the filter can be cleared', async ({ open }) => {
    const { page } = await open({ api: full });
    assert.match(await page.locator('.chip[data-signal="highVolume"]').innerText(), /נפח חריג\s*1/);
    await page.click('.chip[data-signal="highVolume"]');
    assert.deepEqual(await order(page, '#grid-body'), ['BBBB.TA']);
    await page.click('#btn-clear');
    assert.equal(await page.locator('#grid-body tr').count(), 3);
    assert.equal(await page.locator('#btn-clear').isHidden(), true);
  }],

  ['near rows stay out of the title and behind their button, and their chip shows all of them', async ({ open }) => {
    const near = (t, rs) => row(t, { signal: 'nearBreakout', signals: 'nearBreakout', rs });
    const { page } = await open({ api: { '/api/signals': [row('AAA', { is_new: true }), row('BBB', { is_new: false, score_delta: null }), near('CCC', 50), near('DDD', 40)] } });
    assert.equal(await page.locator('#page-title').innerText(), '2 איתותים, מתוכם אחד חדש');
    assert.deepEqual(await order(page, '#grid-body'), ['AAA', 'BBB']);
    await page.click('#btn-show-more');
    assert.equal(await page.locator('#grid-body tr[data-i]').count(), 4);
    await page.click('#btn-show-more');
    await page.click('.chip[data-signal="near"]');
    assert.deepEqual(await order(page, '#grid-body'), ['CCC', 'DDD']);
    assert.equal(await page.locator('#btn-show-more').isVisible(), false);
  }],

  ['all columns adds the four extra ones', async ({ open }) => {
    const { page } = await open();
    assert.equal(await page.locator('#grid-head th').count(), 8);
    await page.check('#f-all-cols');
    assert.equal(await page.locator('#grid-head th').count(), 12);
    assert.equal(await page.locator('#grid-body td').count(), 12);
  }],

  ['56: the market screen follows the chosen day', async ({ open }) => {
    const now = full['/api/market-context'][1];
    const calm = { ...now, scan_date: DAY_A, warn_count: 0, qqq_wr_1d: -40, pct: { ...now.pct, s5fi: 50 } };
    const { page, errors } = await open({ api: { ...full, '/api/market-context': [calm, now] } });
    await page.click('#market-strip');
    assert.equal(await page.locator('#view-market').isVisible(), true);
    assert.equal(await page.locator('#mc-gauges li').count(), 7);
    const title = page.locator('#page-title');
    assert.doesNotMatch(await title.innerText(), /תקין/);
    await page.click('#btn-prev-day');
    assert.match(await title.innerText(), /תקין/);
    assert.match(await page.locator('#mc-note').innerText(), /24\.12\.2026/);
    await page.click('#btn-expand-wr');
    assert.equal(await page.locator('#chart-modal').isVisible(), true);
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'btn-expand-wr');
    assert.deepEqual(errors, []);
  }],

  ['a failed market load is said on its screen and the strip stays hidden', async ({ open }) => {
    const { page } = await open({ api: { '/api/market-context': () => ({ status: 500 }) } });
    await page.click('#tab-market');
    assert.match(await page.locator('#market-empty').innerText(), /נכשלה/);
    assert.equal(await page.locator('#market-strip').isHidden(), true);
  }],

  ['the menu is one tab stop and arrows move inside it', async ({ open }) => {
    const { page } = await open();
    await page.focus('#tab-signals');
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'tab-bases');
    assert.equal(await page.locator('#view-bases').getAttribute('hidden'), null);
    assert.equal(await page.locator('.tab[tabindex="-1"]').count(), 4);
  }],

  ['85: charts read out a day, by pointer and by keyboard', async ({ open }) => {
    const { page, errors } = await open({ api: full });
    await page.click('#tab-bases');
    await page.click('.bs-card >> nth=0');
    const says = () => page.locator('.chart-readout').innerText();
    await page.waitForFunction(() => /סגירה/.test(document.querySelector('.chart-readout')?.textContent));
    const last = await says();
    await page.focus('#bs-modal canvas');
    await page.keyboard.press('ArrowLeft');
    assert.notEqual(await says(), last);
    assert.match(await page.locator('#bs-modal .chart-legend').innerText(), /10 שבועות/);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#bs-modal').count(), 0);
    assert.deepEqual(errors, []);
  }],

  ['markup in outside text is shown as text', async ({ open }) => {
    const evil = '<img src=x onerror="window.hacked=1">';
    const { page } = await open({ api: { '/api/signals': [row('AAA', { sector: evil, region: evil, signal: evil, signals: evil })] } });
    await page.click('#grid-body tr');
    assert.equal(await page.locator('#grid-body img, #deepdive img, #signal-chips img').count(), 0);
    assert.equal(await page.evaluate(() => window.hacked), undefined);
  }],

  ['nothing scrolls sideways at any width, long names and missing values included', async ({ open }) => {
    const wide = [];
    for (const width of [320, 360, 390, 720, 901, 1280]) {
      const { page, errors } = await open({ width, api: LONG, ready: false });
      await page.waitForFunction(() => document.querySelector('#grid-body').children.length > 0);
      const check = async (where) => {
        const w = await page.evaluate(() => document.documentElement.scrollWidth);
        if (w > width) wide.push(`${where} at ${width}: ${w}`);
      };
      for (const tab of ['signals', 'bases', 'market', 'watchlist', 'explainer']) {
        await page.click(`#tab-${tab}`);
        if (tab === 'bases') await page.waitForSelector('.bs-card');
        await check(tab);
      }
      await page.click('#tab-signals');
      for (const n of [0, 1]) {
        await page.locator(width > 900 ? '#grid-body tr' : '.signal-card').nth(n).click();
        const over = await page.evaluate(() => { const p = document.querySelector('#deepdive'); return p.scrollWidth - p.clientWidth; });
        if (over > 0) wide.push(`panel ${n} at ${width}: +${over}`);
        assert.doesNotMatch(await page.locator('#deepdive').innerText(), /undefined|NaN|null/);
        await page.keyboard.press('Escape');
      }
      assert.deepEqual(errors, []);
      await page.context().close();
    }
    assert.deepEqual(wide, []);
  }],

  ['the old day is never shown under the new date', async ({ open }) => {
    const signals = (url) => (url.searchParams.get('from') === DAY_A
      ? { body: [row('OLD', { scan_date: DAY_A })], delay: 400 } : { body: [row('NEW')] });
    const { page } = await open({ api: { '/api/signals': signals } });
    await page.click('#btn-prev-day');
    await page.click('.chip[data-signal=""]');
    assert.equal(await page.locator('#grid-body tr').count(), 0);
    assert.match(await page.locator('#state-msg').innerText(), /טוען/);
    assert.equal(await page.locator('#page-title').innerText(), 'איתותים');
    await page.waitForSelector('#grid-body tr');
    assert.deepEqual(await order(page, '#grid-body'), ['OLD']);
    // First day reached: its arrow is disabled and focus moved to the date.
    assert.equal(await page.locator('#btn-prev-day').isDisabled(), true);
  }],

  ['reaching the last day from the keyboard keeps focus and closes the calendar', async ({ open }) => {
    const { page } = await open();
    await page.click('#btn-date-picker');
    await page.focus('#btn-prev-day');
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#cal-popover').isHidden(), true);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'btn-date-picker');
  }],

  ['a late failure of an older bases request does not wipe the newer answer', async ({ open }) => {
    const good = full['/api/base-scan'];
    const bases = (url) => (url.searchParams.get('date') === DAY_B ? { status: 500, delay: 500 } : { body: good });
    const { page } = await open({ api: { ...full, '/api/base-scan': bases } });
    await page.click('#tab-bases');
    await page.click('#btn-prev-day');
    await page.waitForSelector('.bs-card');
    const cards = await page.locator('.bs-card').count();
    await page.waitForTimeout(700);
    assert.equal(await page.locator('.bs-card').count(), cards);
    await page.focus('[data-view="table"]');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.view), 'table');
  }],

  ['a history closed while loading stays closed', async ({ open }) => {
    const { page } = await open({ api: { '/api/ticker': () => ({ body: { ticker: 'AAA', total: 0, appearances: [] }, delay: 300 }) } });
    await page.fill('#search', 'AAA');
    await page.press('#search', 'Enter');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    assert.equal(await page.locator('#deepdive').isHidden(), true);
  }],

  ['a EURONEXT entry never opens the US stock with the same symbol', async ({ open }) => {
    const asked = [];
    const { page } = await open({
      api: {
        '/api/watchlist': { updatedAt: DAY_B, watchlists: { 'Lean Radar - Breakouts': [
          { ticker: 'AIR', exchange: 'EURONEXT', signalDate: DAY_A }, { ticker: 'XYZ', exchange: 'EURONEXT', signalDate: DAY_A }] } },
        '/api/tickers': ['AIR', 'AIR.PA', 'XYZ'].map((ticker) => ({ ticker, appearances: 1, last_seen: DAY_A })),
        '/api/ticker': (url) => { asked.push(url.searchParams.get('t')); return { body: { ticker: 'AIR.PA', total: 0, appearances: [] } }; },
      },
    });
    await page.click('#tab-watchlist');
    assert.equal(await page.locator('.tk-link').count(), 1);
    await page.click('.tk-link');
    await page.waitForTimeout(200);
    assert.deepEqual(asked, ['AIR.PA']);
  }],

  ['when nothing can load, no screen says "loading" forever', async ({ open }) => {
    const { page } = await open({ api: { '/api/summary': () => ({ status: 500 }) }, ready: false });
    await page.waitForFunction(() => /נכשלה/.test(document.querySelector('#state-msg').textContent));
    for (const tab of ['market', 'watchlist']) {
      await page.click(`#tab-${tab}`);
      assert.doesNotMatch(await page.locator('main').innerText(), /טוען/, tab);
    }
  }],

  ['the side menu closes, still works, and stays closed after a reload', async ({ open }) => {
    const { page, errors } = await open({ api: full });
    const width = () => page.evaluate(() => document.querySelector('.side').offsetWidth);
    const wide = await width();
    await page.focus('#btn-menu');
    await page.keyboard.press('Enter');
    assert.ok(await width() < wide / 2);
    assert.equal(await page.getAttribute('#btn-menu', 'aria-expanded'), 'false');
    assert.equal(await page.getAttribute('#tab-bases', 'title'), 'בסיסים');
    await page.getByRole('tab', { name: 'השוק' }).click();
    assert.equal(await page.locator('#view-market').isVisible(), true);
    await page.reload();
    await page.waitForSelector('#grid-body tr');
    assert.ok(await width() < wide / 2);
    // The phone menu is not affected by it.
    await page.setViewportSize({ width: 390, height: 800 });
    assert.equal(await page.locator('#btn-menu').isVisible(), false);
    assert.equal(await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('#tab-bases')).fontSize) > 10), true);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.click('#btn-menu');
    assert.equal(await width(), wide);
    assert.equal(await page.getAttribute('#tab-bases', 'title'), '');
    assert.deepEqual(errors, []);
  }],
];
