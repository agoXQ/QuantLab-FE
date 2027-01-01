import assert from 'node:assert/strict';
import test from 'node:test';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const baseURL = process.env.QUANTLAB_BROWSER_URL || 'http://127.0.0.1:5173';

test('settlement details on desktop and mobile', async () => {
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHROME_CHANNEL || undefined });
  try {
    const page = await browser.newPage({ baseURL });
    page.setDefaultTimeout(6000);
    await page.addInitScript(() => localStorage.setItem('quantlab-auth', JSON.stringify({
      state: { accessToken: 'fixture', refreshToken: 'fixture', userId: 71, isAuthenticated: true }, version: 0,
    })));
    const job = { id: 10, formula_profile: 'tdx_daily_v1', status: 'COMPLETED', settlement_version: 'cash_v1', max_position_count: 1 };
    const buy = { id: 1, stock_code: '000001', side: 'BUY', quantity: 1000, filled_qty: 900, status: 'FILLED', reason: 'reduced_cash',
      settlement: { version: 'cash_v1', cash_before: '10000', cash_after: '995', commission: '5', stamp_duty: '0', slippage: '0', gross: '9000', slots_after: 1, shares_after: 900 } };
    await page.route('**/api/v1/**', async route => {
      const path = new URL(route.request().url()).pathname;
      const orders = path.endsWith('/orders');
      const more = orders && new URL(route.request().url()).searchParams.get('cursor') === '2';
      const data = more ? { items: [{ ...buy, id: 3, reason: 'halted', side: 'SELL', filled_qty: 0, status: 'REJECTED' }] } : path.endsWith('/backtests/10') ? { job, config: {} }
        : path.endsWith('/orders') ? { items: [buy, { ...buy, id: 2, settlement: undefined, reason: 'legacy' }, { ...buy, id: 4, filled_qty: 0, reason: 'cash_gap', status: 'REJECTED', settlement: { ...buy.settlement, commission: '0', cash_after: '10000', shares_after: 0, slots_after: 0 } }] }
        : path.endsWith('/report') ? { equity_curve: [] } : { items: [], positions: [] };
      await route.fulfill({ json: { code: 0, data, meta: orders && !more ? { next_cursor: "2", has_more: true } : undefined } });
    });
    page.on('pageerror', e => console.error(e.message));
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 920 });
      await page.goto('/backtests/10');
      await page.getByText(/交易记录/).first().click();
      await page.getByText('暂无交易').first().waitFor();
      await page.getByText(/订单流水/).first().click();
      await page.getByText(/取消 100 股.*995.*佣金 5/).first().waitFor();
      assert.equal(await page.getByText('部分成交').count(), 1);
      await page.getByText('legacy').first().waitFor();
      await page.getByText(/可用资金不足/).first().waitFor();
      await page.getByText('加载更多订单').click();
      await page.getByText(/停牌/).first().waitFor();
    }
  } finally {
    await browser.close();
  }
});

test('research settlement and retries on desktop and mobile', async () => {
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHROME_CHANNEL || undefined });
  try {
    const page = await browser.newPage({ baseURL });
    page.setDefaultTimeout(6000);
    await page.addInitScript(() => localStorage.setItem('quantlab-auth', JSON.stringify({
      state: { accessToken: 'fixture', refreshToken: 'fixture', userId: 71, isAuthenticated: true }, version: 0,
    })));
    const strategy = { id: 42, title: 'Momentum', author_id: 71, created_at: 1750000000, updated_at: 1750000000 };
    const sent = [];
    let denied = false;
    await page.route('**/api/v1/**', async route => {
      const req = route.request();
      const path = new URL(req.url()).pathname;
      if (req.method() === 'POST' && path.endsWith('/backtests')) {
        sent.push(req.postDataJSON());
        if (sent.length % 3 === 0) return route.fulfill({ status: 403, json: { code: 403, message: 'Forbidden' } });
        return route.fulfill({ json: { code: 40012, message: sent.length % 3 === 1 ? 'OPENING_EVIDENCE_MISSING' : 'PREVIEW_CHANGED' } });
      }
      const data = path.endsWith('/strategies') ? { items: [strategy] }
        : path.endsWith('/strategies/42') ? { strategy }
        : path.endsWith('/versions') ? { items: denied ? [] : [{ id: 77, strategy_id: 42, version_no: 3, formula_profile: 'tdx_daily_v1' }] } : { items: [] };
      await route.fulfill({ json: { code: 0, data } });
    });
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 920 });
      await page.goto('/workspace');
      await page.getByText('Momentum').first().waitFor();
      await page.getByText('回测策略', { exact: true }).first().click();
      const modal = page.getByRole('dialog');
      await modal.getByText(/不足一手/).waitFor();
      await modal.getByText('组合轮动/再平衡').click();
      await modal.getByText('开始回测').click();
      await modal.getByText(/开盘限价证据不足/).waitFor();
      const response = page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith('/backtests'));
      await modal.getByText('开始回测').click();
      await response;
      await modal.getByText('预检条件已变化').waitFor();
      await modal.getByText('开始回测').click();
      await modal.getByText('当前账号无权使用此策略版本').waitFor();
      assert.deepEqual(sent.at(-3), sent.at(-1));
      assert.equal(sent.at(-1).version_id, 77);
      assert.equal(sent.at(-1).execution_mode, 'rebalance');
      assert.deepEqual(sent.at(-2), sent.at(-1));
    }
    denied = true;
    await page.goto('/workspace');
    await page.getByText('回测策略', { exact: true }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByText(/该策略尚无可用版本/).waitFor();
    assert.equal(await dialog.getByText('开始回测').isDisabled(), true);
    assert.equal(sent.length, 6);
  } finally { await browser.close(); }
});

test('delisting failure explains recovery and hides unchanged retry', async () => {
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHROME_CHANNEL || undefined });
  try {
    const page = await browser.newPage({ baseURL });
    page.setDefaultTimeout(6000);
    await page.addInitScript(() => localStorage.setItem('quantlab-auth', JSON.stringify({
      state: { accessToken: 'fixture', refreshToken: 'fixture', userId: 71, isAuthenticated: true }, version: 0,
    })));
    await page.route('**/api/v1/**', async route => {
      const path = new URL(route.request().url()).pathname;
      const code = path.endsWith('/11') ? 'DELISTED_HOLDING' : 'EXECUTION_FAILED';
      const job = { id: 11, status: 'FAILED', formula_profile: 'tdx_daily_v1', error_code: code, error_message: code };
      await route.fulfill({json:{code:0,data:{job, config:{},items:[]}}});
    });
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 920 });
      await page.goto('/backtests/11');
      await page.getByText(/持仓证券已退市.*股票池/).first().waitFor();
      assert.equal(await page.getByRole('button', {name:/重试/}).count(), 0);
    }
    await page.goto('/backtests/12');
    await page.getByText(/执行失败/).first().waitFor();
    assert.equal(await page.getByText('EXECUTION_FAILED').count(), 0);
    await page.getByRole('button', {name:/重试任务/}).waitFor();
  } finally { await browser.close(); }
});
