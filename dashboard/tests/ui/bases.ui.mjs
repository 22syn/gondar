import assert from 'node:assert/strict';
import { full } from './fixtures.mjs';

async function basesTab(open, seriesApi) {
  const { page } = await open({ api: { ...full, '/api/base-scan-series': seriesApi } });
  await page.click('#tab-bases');
  await page.waitForSelector('.bs-card');
  return page;
}
const card = (page) => page.locator('.bs-card').first().innerText();
async function detail(page) {
  await page.locator('.bs-card').first().click();
  await page.waitForSelector('.bs-chart-box .bs-empty');
  return page.locator('.bs-chart-box').innerText();
}

export default [
  ['43: a failed series load says so, on the card and in the details', async ({ open }) => {
    const page = await basesTab(open, () => ({ status: 500 }));
    assert.match(await card(page), /טעינת הגרף נכשלה/);
    assert.doesNotMatch(await card(page), /אין נתוני גרף/);
    const modal = await detail(page);
    assert.match(modal, /טעינת הגרף נכשלה/);
    assert.doesNotMatch(modal, /בסריקה הבאה/);
  }],

  ['43: an empty answer still says there is no data', async ({ open }) => {
    const page = await basesTab(open, (url) => (url.searchParams.get('ticker') ? { status: 404 } : { body: { series: {} } }));
    assert.match(await card(page), /אין נתוני גרף/);
    assert.match(await detail(page), /אין נתוני גרף/);
  }],
];
