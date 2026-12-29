import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';

let browser, server;
before(async () => {
  server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
  await server.listen();
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

const latest = '2026-12-28';
const historical = '2026-12-25';
const snapshot = (date) => ({
  date, indices: [], active: [],
  breadth: date ? { stock_count: 2, up_count: 1, flat_count: 0, down_count: 1, amount_yuan: 1000 } : null,
});

async function setup(t, width) {
  const page = await browser.newPage({ viewport: { width, height: width === 656 ? 665 : 900 }, locale: 'zh-CN' });
  t.after(() => page.close());
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  const requests = [];
  const state = { latest };
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    let data = { items: [], total: 0 };
    if (url.pathname === '/api/v1/markets/breadth') {
      data = { date: route.request().postDataJSON().date, summary: [], series: [], benchmarks: {} };
    }
    if (url.pathname === '/api/v1/markets/overview') {
      const date = url.searchParams.get('date');
      requests.push(date);
      if (!date && state.pending) await state.pending;
      if (state.failed) return route.fulfill({ status: 503, json: { message: 'unavailable' } });
      data = date ? { date, breadth: null } : snapshot(state.latest);
    }
    await route.fulfill({ json: { code: 0, data } });
  });
  const input = page.getByLabel('交易日', { exact: true });
  const reset = page.getByRole('button', { name: '最新收盘' });
  const visit = (query = '') => page.goto(server.resolvedUrls.local[0] + 'markets' + query);
  const panel = page.locator('.market-panel').filter({ hasText: /市场涨跌分布|收盘快照/ });
  const stamp = (date) => panel.getByText(date + ' 收盘', { exact: true }).waitFor();
  return { page, state, requests, input, reset, visit, stamp };
}

for (const width of [656, 1280]) {
  test(`latest close follows the overview without pinning a date at ${width}px`, async (t) => {
    const { page, state, requests, input, reset, visit, stamp } = await setup(t, width);
    await visit();
    await stamp(latest);
    assert.equal(await input.inputValue(), latest);
    assert.equal(await input.evaluate((el) => el.getBoundingClientRect().right <= innerWidth), true);
    assert.equal(await reset.count(), 0);
    assert.equal(new URL(page.url()).search, '');
    state.latest = '2026-12-29';
    await page.reload();
    await stamp(state.latest);
    assert.equal(await input.inputValue(), state.latest);
    assert.deepEqual(requests, [null, null]);
  });

  test(`manual selection, deep link and both ways back to latest at ${width}px`, async (t) => {
    const { page, requests, input, reset, visit, stamp } = await setup(t, width);
    await visit('?page=2&sector_page=2');
    await stamp(latest);
    await input.fill(historical);
    await stamp(historical);
    assert.equal(new URL(page.url()).search, '?date=' + historical);
    assert.equal(requests.at(-1), historical);
    assert.equal(await input.inputValue(), historical);
    await reset.click();
    await stamp(latest);
    assert.equal(await input.inputValue(), latest);
    assert.equal(new URL(page.url()).search, '');

    await visit('?date=' + historical);
    await page.getByText('该交易日暂无市场快照').waitFor();
    assert.equal(await input.inputValue(), historical);
    await input.clear();
    await stamp(latest);
    assert.equal(await input.inputValue(), latest);
    assert.equal(new URL(page.url()).search, '');
    assert.equal(await reset.count(), 0);
    assert.equal(requests.at(-1), null);
  });

  test(`an outstanding latest request cannot replace a selection at ${width}px`, async (t) => {
    const { page, state, input, visit, stamp } = await setup(t, width);
    let release;
    state.pending = new Promise((resolve) => { release = resolve; });
    const endpoint = '**/markets/overview';
    const started = page.waitForRequest(endpoint);
    await visit();
    await started;
    assert.equal(await input.inputValue(), '');
    await input.fill(historical);
    await stamp(historical);
    const response = page.waitForResponse(endpoint);
    release();
    await (await response).finished();
    await page.waitForLoadState('networkidle');
    assert.equal(await input.inputValue(), historical);
    await stamp(historical);
  });

  test(`missing and failed overviews leave the field empty until retry at ${width}px`, async (t) => {
    const { page, state, input, visit, stamp } = await setup(t, width);
    state.latest = null;
    await visit();
    await page.getByText('暂无已同步交易日').waitFor();
    assert.equal(await input.inputValue(), '');

    state.failed = true;
    await page.reload();
    await page.getByText('行情数据加载失败').waitFor();
    assert.equal(await input.inputValue(), '');
    state.failed = false;
    state.latest = latest;
    await page.getByRole('button', { name: /重\s*试/ }).click();
    await stamp(latest);
    assert.equal(await input.inputValue(), latest);
  });

  test(`other market views ignore the cached close at ${width}px`, async (t) => {
    const { page, requests, input, visit, stamp } = await setup(t, width);
    await visit();
    await stamp(latest);
    await page.getByRole('navigation', { name: '行情中心' }).getByText('成交额榜').click();
    await page.getByRole('heading', { name: '个股成交额排行' }).waitFor();
    assert.equal(await input.inputValue(), '');
    assert.equal(new URL(page.url()).search, '?ranking=turnover');
    await visit('?q=600000');
    await page.waitForURL((url) => url.pathname === '/markets/stocks');
    assert.deepEqual(requests, [null]);
  });
}
