import assert from 'node:assert/strict';
import { createServer } from 'vite';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const server = await createServer({ server: { host: '127.0.0.1', port: 5391, open: false } });
await server.listen();
const browser = await chromium.launch();
try {
  const p = await browser.newPage();
  p.on('pageerror', (e) => console.error(e));
  const history = Array.from({ length: 240 }, (_, i) => ({
    trade_date: new Date(Date.UTC(2025, 0, i + 1)).toISOString().slice(0, 10),
    code: '000001.SZ',
    open: 10,
    high: 12,
    low: 9,
    close: 10,
    volume: 100,
    amount: 1000,
  }));
  let mode = 'timeout',
    historyReads = 0;
  await p.route('**/api/v1/**', async (r) => {
    const path = new URL(r.request().url()).pathname;
    let data = { items: [] };
    if (path.includes('securities')) data = { security: { stock_code: '000001', stock_name: '测试' } };
    if (path.endsWith('history')) historyReads++;
    if (path.endsWith('history'))
      data = { items: history, chart_ready: true, source: 'daoshare', version: '123' };
    if (path.endsWith('chart-context')) {
      if (mode === 'conflict') return r.fulfill({ status: 409, json: { code: 409, message: 'changed' } });
      if (mode === 'timeout') return r.fulfill({ status: 504, json: { code: 50005, message: 'deadline' } });
      if (mode === 'slow') {
        await new Promise((resolve) => setTimeout(resolve, 500));
        return r.abort().catch(() => {});
      }
      if (mode === 'client') return r.abort();
      if (mode === 'denied') return r.fulfill({ status: 403, json: { code: 403, message: 'denied' } });
      data = {
        version: '123',
        rows: history.map((b) => ({ trade_date: b.trade_date, bar_close: b.close, values: { winner: 0 } })),
      };
    }
    await r.fulfill({ json: { code: 0, data } });
  });
  await p.route('**/pane-test', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: '<div id="root"></div><script type="module" src="/@vite/client"></script>',
    }),
  );
  await p.goto(server.resolvedUrls.local[0] + 'pane-test');
  const mountFixture = () =>
    p.evaluate(async () => {
      const rr = await import('/@react-refresh');
      rr.default.injectIntoGlobalHook(window);
      window.$RefreshReg$ = () => {};
      window.$RefreshSig$ = () => (t) => t;
      window.__vite_plugin_react_preamble_installed__ = true;
      localStorage.setItem('ql.stock.panes.v2', JSON.stringify(['chips', 'winner', 'macd']));
      const { mount } = await import('/scripts/chart-fixture.jsx');
      mount('stock');
    });
  await mountFixture();
  const retry = p.getByRole('button', { name: '重试', exact: true });
  await retry.waitFor({ timeout: 15000 });
  const timeout = (await p.locator('body').innerText()).includes('查询超时');
  mode = 'client';
  await retry.click();
  await p.getByText('附加行情加载失败', { exact: false }).waitFor({ timeout: 4000 });
  await p.evaluate(async () => {
    (await import('/src/api/client.ts')).apiClient.defaults.timeout = 100;
  });
  mode = 'slow';
  await retry.click();
  await p.getByText('查询超时，请重试').waitFor({ timeout: 3000 });
  await p.evaluate(async () => {
    (await import('/src/api/client.ts')).apiClient.defaults.timeout = 60000;
  });
  const before = historyReads;
  mode = 'conflict';
  await retry.click();
  const refresh = p.getByRole('button', { name: '刷新行情', exact: true });
  await refresh.waitFor({ timeout: 4000 });
  await p.getByText('附加行情版本已变化，请刷新行情').waitFor();
  assert.equal(historyReads, before);
  mode = 'ok';
  const refreshed = p.waitForRequest((r) => new URL(r.url()).pathname.endsWith('/history'), {
    timeout: 4000,
  });
  await refresh.click();
  await refreshed;
  await refresh.waitFor({ state: 'hidden' });
  assert.equal(historyReads, before + 1);
  const winner = p.locator('[data-indicator="winner"]');
  await winner.getByText(/获利% 0\.00/).waitFor({ timeout: 5000 });
  const empty = await p.locator('[data-indicator="chips"]').innerText();
  assert.equal(await retry.count(), 0);
  assert.doesNotMatch(await winner.innerText(), /暂无数据/);
  assert.deepEqual({ timeout, empty: empty.includes('暂无数据') }, { timeout: true, empty: true });
  mode = 'denied';
  await p.reload();
  await mountFixture();
  await p.getByText('无权查看附加行情').waitFor({ timeout: 5000 });
  assert.equal(await retry.count(), 0);
  console.log('chart timeout, retry, empty, zero PASS');
} finally {
  await browser.close();
  await server.close();
}
