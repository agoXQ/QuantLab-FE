// Run from TestCashReportHTTP. Only the development server and the
// ephemeral Go gateway are allowed, with no external login or API fixtures.
import assert from 'node:assert/strict';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const [gateway, id, cash] = process.argv.slice(2);
const baseURL = process.env.QUANTLAB_BROWSER_URL;
for (const url of [baseURL, gateway]) {
  assert.match(url, /^http:\/\/127[.]0[.]0[.]1:[0-9]+$/);
}
assert.match(id, /^[1-9][0-9]*$/);
const browser = await chromium.launch({channel:process.env.PLAYWRIGHT_CHROME_CHANNEL || undefined});
try {
  const page = await browser.newPage({ baseURL });
  page.setDefaultTimeout(8000);
  await page.addInitScript(() => localStorage.setItem('quantlab-auth', JSON.stringify({
    state: { accessToken: 'fixture', refreshToken: 'fixture', userId: 7, isAuthenticated: true }, version: 0,
  })));
  const errors = [];
  await page.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== baseURL) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.continue();
    if (req.method() !== 'GET' || !url.pathname.startsWith('/api/v1/backtests/' + id)) return route.abort();
    const response = await route.fetch({ url: gateway + url.pathname + url.search, maxRedirects: 0 });
    const envelope = await response.json();
    if (!response.ok() || envelope.code !== 0) errors.push(url.pathname);
    return route.fulfill({ response });
  });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 920 });
    await page.goto('/backtests/' + id);
    if (cash === 'delisted') {
      await page.getByText(/持仓证券已退市.*股票池/).first().waitFor();
      assert.equal(await page.getByRole('button', {name: /重试/}).count(), 0);
      assert.deepEqual(errors, []);
      continue;
    }
    await page.getByText(/订单流水/).first().click();
    await page.getByText('部分成交', { exact: true }).first().waitFor();
    const detail = await page.getByText(/取消 100 股/).first().textContent();
    assert.ok(detail.includes(cash));
    assert.ok(detail.includes('佣金'));
    assert.deepEqual(errors, []);
  }
} finally {
  await browser.close();
}
