import assert from 'node:assert/strict';
import { DAY_B, row } from './run.mjs';

const settle = (page) => page.waitForTimeout(150);
const history = {
  ticker: 'AAA', total: 1, appearances: [row('AAA')], by_signal: {},
  first_seen: DAY_B, last_seen: DAY_B, scanned_days: 1,
};

export default [
  ['Enter on a table row opens the panel and it stays open', async ({ open }) => {
    const { page } = await open();
    await page.focus('#grid-body tr');
    await page.keyboard.press('Enter');
    await settle(page);
    assert.equal(await page.locator('#deepdive').isVisible(), true);
  }],

  ['Enter on a phone card opens the panel and it stays open', async ({ open }) => {
    const { page } = await open({ width: 375 });
    await page.focus('.signal-card');
    await page.keyboard.press('Enter');
    await settle(page);
    assert.equal(await page.locator('#deepdive').isVisible(), true);
  }],

  ['Tab still works after closing a history view opened from a row', async ({ open }) => {
    const { page } = await open({ api: { '/api/ticker': history } });
    await page.click('#grid-body tr');
    await page.click('.dd-history-btn');
    await page.waitForSelector('.th-row');
    await page.keyboard.press('Escape');
    await page.focus('#search');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'btn-ticker-history');
  }],

  ['Enter on the jump button inside a history row jumps to that day', async ({ open }) => {
    const { page } = await open({ api: { '/api/ticker': history } });
    await page.click('#grid-body tr');
    await page.click('.dd-history-btn');
    await page.focus('.th-row [data-date]');
    await page.keyboard.press('Enter');
    await settle(page);
    assert.equal(await page.locator('#deepdive').isVisible(), false);
    assert.equal(await page.inputValue('#search'), 'AAA');
  }],

  ['the month arrows keep the calendar open', async ({ open }) => {
    const { page } = await open();
    await page.click('#btn-date-picker');
    await page.click('#cal-next-month');
    assert.equal(await page.locator('#cal-popover').isVisible(), true);
    await page.click('#cal-prev-month');
    assert.equal(await page.locator('#cal-popover').isVisible(), true);
    await page.click('#search');
    assert.equal(await page.locator('#cal-popover').isVisible(), false);
  }],
];
