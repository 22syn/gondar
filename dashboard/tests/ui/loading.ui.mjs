import assert from 'node:assert/strict';
import { DAY_A, DAY_B, day, row } from './run.mjs';

const byDay = (map) => (url) => map[url.searchParams.get('from')] ?? { body: [] };
const text = (page, sel) => page.locator(sel).innerText();
const settle = (page) => page.waitForTimeout(150);

export default [
  ['a late answer for another day is ignored', async ({ open }) => {
    let slow = false;
    const { page } = await open({
      api: {
        '/api/signals': byDay({
          [DAY_B]: { body: [row('BBB')] },
          get [DAY_A]() { return { body: [row('OLD', { scan_date: DAY_A })], delay: slow ? 700 : 0 }; },
        }),
      },
    });
    slow = true;
    await page.click('#btn-prev-day');
    await page.click('#btn-next-day');
    await page.waitForTimeout(1000);
    assert.equal(await text(page, '#selected-date'), DAY_B.split('-').reverse().join('.'));
    assert.match(await text(page, '#grid-body'), /BBB/);
    assert.doesNotMatch(await text(page, '#grid-body'), /OLD/);
  }],

  ['a failed day shows the error, keeps it through filtering, and can be retried', async ({ open }) => {
    let fail = true;
    const { page } = await open({
      api: {
        '/api/signals': (url) => (url.searchParams.get('from') === DAY_A && fail
          ? { status: 500 } : { body: [row('BBB')] }),
      },
    });
    await page.click('#btn-prev-day');
    await settle(page);
    assert.match(await text(page, '#state-msg'), /לא הצלחנו לטעון/);
    await page.check('#f-stage2');
    assert.match(await text(page, '#state-msg'), /לא הצלחנו לטעון/);
    await page.fill('#search', 'ZZ');
    assert.equal(await page.locator('#ticker-miss').isHidden(), true);
    assert.equal(await page.locator('#grid-body tr').count(), 0);
    await page.fill('#search', '');
    fail = false;
    await page.click('#btn-date-picker');
    await page.click(`.cal-day[data-date="${DAY_A}"]`);
    await page.waitForFunction(() => document.querySelector('#grid-body').children.length > 0);
    assert.equal(await page.locator('#state-msg').isHidden(), true);
  }],

  ['without the chart library the table and watchlist still load', async ({ open }) => {
    const { page, errors } = await open({
      chart: false,
      ready: false,
      api: {
        '/api/watchlist': { updatedAt: DAY_B, watchlists: { List: [{ ticker: 'AAA', signalDate: DAY_A }] } },
      },
    });
    await page.waitForTimeout(600);
    assert.match(await text(page, '#grid-body'), /AAA/);
    await page.click('#tab-watchlist');
    assert.match(await text(page, '#watchlist-sections'), /AAA/);
    assert.deepEqual(errors, []);
  }],

  ['a ticker hidden by a filter is not reported as missing from the scan', async ({ open }) => {
    const { page } = await open({
      api: {
        '/api/tickers': [{ ticker: 'AAA', appearances: 3, last_seen: DAY_B }],
        '/api/signals': [row('AAA'), row('BBB', { signal: 'breakout', signals: 'breakout' })],
      },
    });
    await page.click('.chip[data-signal="breakout"]');
    await page.fill('#search', 'AAA');
    assert.equal(await page.locator('#ticker-miss').isHidden(), true);
    assert.match(await text(page, '#state-msg'), /סינון פעיל מסתיר/);
  }],

  ['jumping to a day from the history clears the filters', async ({ open }) => {
    const history = {
      ticker: 'AAA', total: 1, appearances: [row('AAA', { scan_date: DAY_A })], by_signal: {},
      first_seen: DAY_A, last_seen: DAY_A, scanned_days: 2,
    };
    const { page } = await open({ api: { '/api/ticker': history } });
    await page.click('.chip[data-signal="pullback"]');
    await page.click('#btn-more');
    await page.selectOption('#f-region', 'TASE');
    await page.check('#f-grad');
    await page.check('#f-hide4');
    await page.fill('#search', 'AAA');
    await page.press('#search', 'Enter');
    await page.click('.th-jump');
    await page.waitForFunction(() => document.querySelector('#grid-body').children.length > 0);
    assert.equal(await page.inputValue('#f-region'), '');
    assert.equal(await page.getAttribute('.chip[data-signal=""]', 'aria-pressed'), 'true');
    assert.equal(await page.isChecked('#f-grad'), false);
    assert.equal(await page.isChecked('#f-hide4'), false);
  }],

  ['data older than four days is flagged', async ({ open }) => {
    const api = { '/api/summary': [day(DAY_B)] };
    const old = await open({ api, now: '2027-01-02T10:00:00Z' });
    assert.match(await text(old.page, '#header-meta'), /הסריקה לא רצה מאז/);
    const fresh = await open({ api, now: '2027-01-01T10:00:00Z' });
    assert.doesNotMatch(await text(fresh.page, '#header-meta'), /הסריקה לא רצה/);
  }],
];
