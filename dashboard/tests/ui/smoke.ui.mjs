import assert from 'node:assert/strict';

export default [
  ['the signals table renders a mocked row', async ({ open }) => {
    const { page, errors } = await open();
    assert.equal(await page.locator('#grid-body tr').count(), 1);
    assert.match(await page.locator('#grid-body').innerText(), /AAA/);
    assert.deepEqual(errors, []);
  }],
];
