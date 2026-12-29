import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { createServer } from 'vite';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const server = await createServer({ server: { port: 5407, host: '127.0.0.1' } });
await server.listen();
const browser = await chromium.launch();
after(async () => {
  await browser.close();
  await server.close();
});
const codes = ['600002', '600001', '600003'];
const day = '2025-01-02';
for (const scenario of [
  'sidebar',
  'adjacent',
  'return',
  'back',
  'new batch',
  'mobile',
  'pagination',
  'draft',
  'failure',
  'late',
]) {
  test('screen navigation ' + scenario, async () => {
    const paged = scenario === 'pagination';
    const results = paged ? Array.from({ length: 23 }, (_, i) => String(600100 + i)) : codes;
    const mobile = scenario === 'mobile';
    const page = await browser.newPage({ viewport: { width: mobile ? 390 : 1440, height: 940 } });
    page.setDefaultTimeout(4500);
    await page.addInitScript(() =>
      localStorage.setItem(
        'quantlab-auth',
        JSON.stringify({
          state: { accessToken: 'fixture', refreshToken: 'fixture', userId: 71, isAuthenticated: true },
          version: 0,
        }),
      ),
    );
    const delayed = Promise.withResolvers();
    let runs = 0,
      marketPages = 0;
    await page.route('**/api/v1/**', async (route) => {
      const req = route.request();
      const { pathname, searchParams } = new URL(req.url());
      let data = { items: [] };
      if (pathname.endsWith('/markets/calendar')) {
        data.items = [day, '2025-01-03'].map((trade_date) => ({ trade_date, is_open: true }));
      }
      if (pathname.endsWith('/markets/securities') && (searchParams.has('page') || searchParams.has('anchor_code'))) marketPages++;
      if (pathname.endsWith('/formulas/screen')) {
        const body = req.postDataJSON();
        const batch = ++runs === 1 ? results : ['600004'];
        if (runs === 2 && scenario === 'failure')
          return route.fulfill({ status: 400, json: { error: '选股失败' } });
        if (runs === 2 && scenario === 'late') await delayed.promise;
        data = {
          plan_type: 'FILTER',
          formula_profile: body.formula_profile,
          universe_size: batch.length,
          items: batch.map((stock_code) => ({
            stock_code,
            stock_name: '股票' + stock_code,
            exchange: 'SSE',
            selected: true,
          })),
        };
      }
      await route.fulfill({ json: { code: 0, data } });
    });
    try {
      await page.goto(server.resolvedUrls.local[0] + 'formulas/screener', { timeout: 20_000 });
      const date = page.getByLabel('选股交易日', { exact: true });
      const run = page.getByLabel('开始选股', { exact: true });
      await date.click();
      await page.locator('td[title="2025-01-02"]').first().click();
      await run.click();
      if (paged) await page.locator('.screening-results .ant-pagination-item-2').click();
      if (scenario === 'draft') await page.getByText('套用主力资金示例').click();
      const links = page.getByRole('link', { name: '查看行情' });
      if (scenario === 'failure' || scenario === 'late') {
        await links.first().waitFor();
        const request = page.waitForRequest('**/formulas/screen');
        await run.click();
        await request;
        if (scenario === 'failure')
          await page
            .getByText(/选股失败，输入已保留/)
            .first()
            .waitFor();
      }
      if (mobile) await page.getByText('更多信息', { exact: true }).nth(1).click();
      await links.nth(mobile ? 0 : 1).click();
      const back = page.locator('.stock-board-back');
      await back.waitFor();
      delayed.resolve();
      const sidebar = page.locator('.stock-sidebar .stock-links small');
      if (paged) {
        assert.equal(await page.locator('.stock-links [aria-current] small').innerText(), results[21]);
        assert.equal(marketPages, 0);
      }
      if (scenario === 'adjacent') {
        for (const [name, index] of [['上一只', 0], ['下一只', 1], ['下一只', 2]]) {
          await page.getByRole('button', { name, exact: true }).click();
          await page.waitForURL('**/markets/' + codes[index] + '?date=' + day);
          await page.locator('.quote-identity > span').filter({ hasText: codes[index] }).waitFor();
          assert.equal(await page.locator('.stock-links [aria-current] small').innerText(), codes[index]);
        }
        assert.equal(marketPages, 0);
        assert.equal(runs, 1);
      }
      if (scenario === 'new batch') {
        await back.click();
        await run.click();
        await page.locator('a[href*="/markets/600004"]').first().click();
        await sidebar.first().waitFor();
        assert.deepEqual(await sidebar.allTextContents(), ['600004']);
        return;
      }
      if (scenario === 'sidebar' || mobile) {
        if (mobile) await page.getByRole('button', { name: '股票列表' }).click();
        await sidebar.first().waitFor();
        assert.deepEqual(await sidebar.allTextContents(), codes);
        assert.equal(await page.locator('.stock-links [aria-current] small').innerText(), codes[1]);
        await sidebar.last().click();
        await page.waitForURL('**/markets/600003?date=' + day);
        assert.equal(marketPages, 0);
      }
      if (scenario === 'back' || scenario === 'adjacent') await page.goBack();
      else await back.click();
      await date.waitFor();
      assert.equal(await date.inputValue(), day);
      await page.locator('.screening-results tbody tr[data-row-key]').first().waitFor();
      assert.deepEqual(
        await page
          .locator('.screening-results tbody tr[data-row-key]')
          .evaluateAll((rows) => rows.map((row) => row.dataset.rowKey)),
        paged ? results.slice(20) : codes,
      );
      if (scenario === 'draft') {
        assert.match(await page.locator('.cm-content').first().innerText(), /MAIN_NET_INFLOW/);
        await page
          .getByText(/条件已修改/)
          .first()
          .waitFor();
      }
      if (scenario === 'failure')
        await page
          .getByText(/选股失败，输入已保留/)
          .first()
          .waitFor();
      assert.equal(runs, scenario === 'failure' || scenario === 'late' ? 2 : 1);
    } finally {
      delayed.resolve();
      await page.close();
    }
  });
}
