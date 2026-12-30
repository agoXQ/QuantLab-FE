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
    if (url.pathname === '/api/v1/markets/securities') {
      const q = url.searchParams;
      const page_size = Number(q.get('page_size'));
      data = {items:[{stock_code:'600000',stock_name:'浦发银行',exchange:'SSE'}], page:1, total:1, page_size};
      if (q.has('anchor_code')) data.location = {status:'found', position:1, anchor_position:1};
    }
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
    await page.waitForURL((url) => url.pathname === '/markets/600000');
    assert.equal(new URL(page.url()).search, '');
    assert.deepEqual(requests, [null]);
  });
}

// Keep each result independent of the cached overview, including pages with a different data shape.
const days = {
  funds: '2026-12-25', turnover: '2026-12-24', sectors: '2026-12-29', 'sectors/BK1.DC': '2026-12-23',
  etfs: '2026-12-22', 'etfs/510300.SH/history': '2026-12-21', quotes: '2026-12-18',
};

async function dashboards(t, width = 656) {
  const ctx = await setup(t, width);
  const { page, state } = ctx;
  const calls = [];
  state.days = { ...days };
  await page.route('**/api/v1/markets/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.slice('/api/v1/markets/'.length);
    if (path === 'funds/rankings') {
      const params = Object.fromEntries(url.searchParams);
      return route.fulfill({ json: { code: 0, data: {
        ...params, page: Number(params.page), page_size: 10, total: 0, status: 'complete', items: [],
      } } });
    }
    if (!(path in days)) return route.fallback();
    const selected = url.searchParams.get('date') ?? url.searchParams.get('to');
    calls.push({ path, selected });
    if (path === 'funds' && !selected && state.hold) await state.hold;
    if (state.fail === path) return route.fulfill({ status: 503, json: { message: 'unavailable' } });
    const date = selected ?? state.days[path];
    let data = { date, items: [], total: 0 };
    if (path === 'funds') {
      data = { date, groups: [], trend: [{ trade_date: '2026-12-17', net_amount: 1000 }] };
    } else if (path.startsWith('sectors/')) {
      data = { date, members: [], history: [] };
    } else if (path === 'etfs') {
      data.indices = [];
    } else if (path.endsWith('/history')) {
      data = { items: [{ trade_date: '2026-12-16', close: 2 }, { trade_date: days[path], close: 3 }] };
    }
    await route.fulfill({ json: { code: 0, data } });
  });
  const close = (date) => page.getByText(date + ' 收盘', { exact: true }).first().waitFor();
  return { ...ctx, calls, close };
}

for (const width of [360, 656, 1280]) {
  test(`unselected dashboards show their own close at ${width}px`, async (t) => {
    const { page, visit, calls, input, reset, close, requests } = await dashboards(t, width);
    await page.addInitScript(() => localStorage.setItem('quantlab-watchlists', JSON.stringify({
      version: 0, state: { lists: { guest: [{ stock_code: '600000', stock_name: '样例股' }] }, imported: {} },
    })));
    const readings = {};
    for (const [path, day] of Object.entries(days)) {
      const route = path === 'quotes' ? 'watchlist' : path.replace('/history', '');
      await visit('/' + route);
      await close(day);
      readings[path] = await input.inputValue();
      assert.equal(new URL(page.url()).search, '');
      assert.equal(await reset.count(), 0);
      assert.ok(await input.evaluate((el) => el.getBoundingClientRect().right <= innerWidth));
      assert.equal(calls.at(-1).path, path);
      assert.equal(calls.at(-1).selected, null);
    }
    assert.deepEqual(readings, days);
    assert.deepEqual(requests, []);
  });
}

test('trend selection and clear, refresh, explicit date and reset preserve the right modes', async (t) => {
  const { page, visit, input, state, reset, close, calls } = await dashboards(t);
  await visit('/funds?page=2&sector_page=3');
  await close(days.funds);
  await page.locator('.fund-trend-day').click();
  await close('2026-12-17');
  assert.equal(await input.inputValue(), '2026-12-17');
  assert.equal(new URL(page.url()).search, '?date=2026-12-17');
  await input.clear();
  await close(days.funds);
  assert.equal(await input.inputValue(), days.funds);
  state.days.funds = '2026-12-30';
  await page.reload();
  await close(state.days.funds);
  assert.equal(await input.inputValue(), state.days.funds);
  await visit('/etfs?index=000300&date=2026-12-23');
  await close('2026-12-23');
  assert.equal(await input.inputValue(), '2026-12-23');
  await reset.click();
  await close(days.etfs);
  assert.equal(await input.inputValue(), days.etfs);
  assert.equal(new URL(page.url()).search, '?index=000300');
  assert.equal(calls.at(-1).selected, null);
  await visit('/etfs/510300.SH?date=2026-12-25');
  await page.getByText(/显示此前最近记录/).waitFor();
  await close(days['etfs/510300.SH/history']);
  assert.equal(await input.inputValue(), historical);
  assert.equal(calls.at(-1).selected, historical);
});

test('a late fund response cannot leak into another view or a manual selection', async (t) => {
  const { page, state, input, visit, close } = await dashboards(t);
  let release;
  state.hold = new Promise((resolve) => { release = resolve; });
  const endpoint = '**/markets/funds';
  const started = page.waitForRequest(endpoint);
  await visit('/funds');
  await started;
  assert.equal(await input.inputValue(), '');
  await input.fill('2026-12-17');
  await close('2026-12-17');
  const response = page.waitForResponse(endpoint);
  release();
  await (await response).finished();
  assert.equal(await input.inputValue(), '2026-12-17');
  await input.clear();
  await close(days.funds);
  await page.getByRole('navigation', { name: '行情中心' }).getByText('板块轮动').click();
  await close(days.sectors);
  assert.equal(await input.inputValue(), days.sectors);
  assert.equal(new URL(page.url()).search, '');
});

test('missing dates stay empty and retries populate the active view', async (t) => {
  const { page, state, input, visit, close } = await dashboards(t);
  await visit('/watchlist');
  await page.getByText('自选列表为空').waitFor();
  assert.equal(await input.inputValue(), '');
  state.days.funds = null;
  await visit('/funds');
  await page.getByText('暂无已同步交易日').waitFor();
  assert.equal(await input.inputValue(), '');
  state.fail = 'funds';
  await page.reload();
  await page.getByText('资金数据加载失败').waitFor();
  assert.equal(await input.inputValue(), '');
  state.fail = null;
  state.days.funds = days.funds;
  await page.getByRole('button', { name: /重\s*试/ }).click();
  await close(days.funds);
  assert.equal(await input.inputValue(), days.funds);
});

test('an account snapshot supplies the date even with no watchlist symbols', async (t) => {
  const { page, visit, close, calls, input } = await dashboards(t);
  await page.addInitScript(() => localStorage.setItem('quantlab-auth', JSON.stringify({
    version: 0, state: { userId: 1, isAuthenticated: true, accessToken: 'local-test' },
  })));
  await page.route('**/api/v1/watchlist?*', (route) => route.fulfill({
    json: { code: 0, data: { date: '2026-12-22', items: [] } },
  }));
  await visit('/watchlist');
  await close('2026-12-22');
  assert.equal(await input.inputValue(), '2026-12-22');
  assert.deepEqual(calls, []);
});

test('a delayed previous dashboard cannot overwrite the turnover navigation shortcut', async (t) => {
  const { page, state, input, visit, close, calls } = await dashboards(t, 360);
  let release;
  state.hold = new Promise((resolve) => { release = resolve; });
  const endpoint = '**/markets/funds';
  const started = page.waitForRequest(endpoint);
  await visit('/funds');
  await started;
  await page.getByRole('navigation', { name: '行情中心' }).getByText('成交额榜').click();
  await close(days.turnover);
  const response = page.waitForResponse(endpoint);
  release();
  await (await response).finished();
  await page.waitForLoadState('networkidle');
  assert.equal(await input.inputValue(), days.turnover);
  assert.equal(new URL(page.url()).search, '?ranking=turnover');
  assert.deepEqual(calls.at(-1), { path: 'turnover', selected: null });
});
