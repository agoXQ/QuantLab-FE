import assert from 'node:assert/strict';
import { createServer } from 'vite';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
await server.listen();
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 656, height: 665 }, hasTouch: true });
  const items = Array.from({ length: 90 }, (_, i) => ({
    code: '000001.SZ', trade_date: new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10),
    open: 10, close: 10 + Math.sin(i), low: 9, high: 11, volume: 1000, amount: 10000,
  }));
  await page.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname;
    const data = path.includes('securities')
      ? { security: { stock_code: '000001', stock_name: '平安银行', exchange: 'SZ', industry: '银行' } }
      : path.endsWith('history') ? { items, chart_ready: true } : { items: [] };
    return route.fulfill({ json: { code: 0, data } });
  });
  await page.goto(server.resolvedUrls.local[0] + 'markets/000001');
  await page.locator('.ql-board').waitFor({ timeout: 15000 });
  for (const width of [656, 320, 360, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 665 });
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    const state = await page.evaluate(() => {
      const nav = document.querySelector('.public-header nav');
      const middle = el => {
        const box = el.getBoundingClientRect();
        return box.top + box.height / 2;
      };
      const brand = middle(document.querySelector('.public-brand'));
      return {
        aligned: [...nav.children, document.querySelector('.public-account')].every(el => Math.abs(middle(el) - brand) < 2),
        merged: !!document.querySelector('.stock-quote-chart .stock-quote-heading'),
        fits: document.documentElement.scrollWidth <= innerWidth,
        linksVisible: innerWidth < 656 || nav.scrollWidth <= nav.clientWidth,
        fields: document.querySelectorAll('.ql-board dd').length,
      };
    });
    console.log(width, state);
    assert.deepEqual(state, { aligned: true, merged: true, fits: true, linksVisible: true, fields: 8 });
    await page.getByRole('link', { name: '社区', exact: true }).scrollIntoViewIfNeeded();
    await page.getByRole('button', { name: '展开看板' }).tap();
    await page.getByRole('button', { name: '收起看板' }).tap();
  }
} finally {
  await browser.close();
  await server.close();
}
