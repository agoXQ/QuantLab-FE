import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ baseURL: process.argv[2] });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  page.on('request', request => {
    if (request.url().includes('/forward/accounts')) errors.push('Guest requested private data');
  });
  for (const target of ['/forward', '/forward/new']) {
    await page.goto(target);
    await page.waitForURL(url => url.pathname === '/login' && url.searchParams.get('next') === target);
    await page.locator('input[type=password]').first().waitFor();
  }
  for (let i = 0; i < 2; i++) {
    const seasons = page.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/forward/seasons');
    const [, response] = await Promise.all([i ? page.reload() : page.goto('/forward/arena'), seasons]);
    assert.equal(response.status(), 200);
    assert.equal((await response.json()).code, 0);
    await page.locator('.fw strong.fw-name').filter({ hasText: '策略竞技场' }).waitFor();
    await page.locator('.fw select, .fw .ant-empty').first().waitFor();
  }
  assert.deepEqual(errors, []);
  console.log('Guest redirects and public arena verified');
} finally {
  await browser.close();
}
