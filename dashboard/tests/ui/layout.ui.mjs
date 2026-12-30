import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { full } from './fixtures.mjs';

const TABS = ['signals', 'bases', 'market', 'watchlist', 'explainer'];
const html = readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8');

export default [
  ['6: no tab scrolls sideways on a 375px phone', async ({ open }) => {
    const { page, errors } = await open({ width: 375, height: 780, api: full, ready: false });
    await page.waitForSelector('.signal-card');
    const wide = {};
    for (const tab of TABS) {
      await page.click(`#tab-${tab}`);
      if (tab === 'bases') await page.waitForSelector('.bs-card');
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      if (width > 375) wide[tab] = width;
    }
    assert.deepEqual(wide, {});
    const last = await page.locator('#tab-explainer').boundingBox();
    assert.ok(last.x >= 0 && last.x + last.width <= 375, 'every tab is on screen');
    assert.deepEqual(errors, []);
  }],

  ['9: the explainer states the rules the code applies', () => {
    assert.match(html, /15–25%/);
    assert.doesNotMatch(html, /15–30%|ליד SMA21/);
    assert.match(html, /תזוזה ≥ 3% \/ RVOL ≥ 3/);
    const list = html.match(/<ul class="explainer-card-list">[\s\S]*?<\/ul>/)[0];
    assert.doesNotMatch(list, /עמודת שלב|עמודת תגיות/);
  }],
];
