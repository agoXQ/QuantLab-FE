import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { test, after } from 'node:test';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const server = await createServer({ server: { port: 5399, host: '127.0.0.1' } });
await server.listen();
const browser = await chromium.launch();
after(async () => {
  await browser.close();
  await server.close();
});
const stocks = Array.from({ length: 30 }, (_, i) => ({
  stock_code: String(600000 + i),
  stock_name: ['浦发银行', '样例银行', '测试银行'][i] ?? '证券' + i,
  exchange: 'SSE',
}));
const date = '2026-12-14';
async function setup(t, mobile = false, path = '/markets/600000?date=' + date) {
  const p = await browser.newPage({
    baseURL: server.resolvedUrls.local[0],
    viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 768 },
    hasTouch: mobile,
  });
  t.after(() => p.close());
  p.setDefaultTimeout(5000);
  const state = { searches: [], codes: [], errors: [], account: 1 };
  p.on('pageerror', (e) => state.errors.push(e.message));
  await p.route('**/api/v1/**', async (r) => {
    const { pathname, searchParams: q } = new URL(r.request().url());
    const send = (data) => r.fulfill({ json: { code: 0, data } });
    const fail = () => r.fulfill({ status: 500, json: { code: 500, message: 'fixture failure' } });
    if (pathname.endsWith('/securities')) {
      const key = q.get('keyword') ?? '';
      state.searches.push(key);
      const next = q.has('cursor');
      if (state.failList || (next && state.failNext)) return fail();
      const all = stocks.filter((s) => (s.stock_name + s.stock_code).includes(key));
      return send({
        items: next ? all.slice(14) : all.slice(0, 15),
        cursor: { has_more: !next && all.length > 15, next_cursor: '15' },
      });
    }
    if (pathname.endsWith('/watchlist')) return send({ items: [stocks[state.account]] });
    if (pathname.includes('/securities/')) {
      const code = pathname.split('/').at(-1);
      state.codes.push(code);
      if (code === state.delayCode) await state.delay;
      return send({ security: stocks.find((s) => s.stock_code === code) });
    }
    if (pathname.endsWith('/bars')) {
      if (state.failBars) return fail();
      const code = q.get('stock_code');
      return send({
        items: state.empty
          ? []
          : Array.from({ length: 80 }, (_, i) => {
              const base = 10 + Number(code.slice(-1));
              const close =
                i === 79 ? base : base - (79 - i) * 0.013 + Math.sin(i / 5) * 0.36 + Math.cos(i * 3.1) * 0.06;
              const open = close + 0.13 * Math.sin(i * 1.8);
              return {
                stock_code: code,
                trade_date: new Date(Date.parse(date) - (79 - i) * 86400000).toISOString().slice(0, 10),
                open,
                close,
                low: Math.min(open, close) - 0.06,
                high: Math.max(open, close) + 0.07,
                volume: 1000 + i * 25,
                amount: 10000 + i * 250,
              };
            }),
      });
    }
    return send({ items: [] });
  });
  await p.goto(path);
  await p
    .locator('h1,h2')
    .filter({ hasText: /浦发银行|所有股票/ })
    .first()
    .waitFor({ timeout: 12000 });
  const side = p.locator('.stock-sidebar');
  const row = (code) => side.getByRole('link', { name: new RegExp(code) });
  const button = (name) => p.getByRole('button', { name, exact: true });
  t.after(() => assert.deepEqual(state.errors, []));
  return { p, side, row, button, state };
}

test('1.1 directory pagination, search, guest and account isolation', async (t) => {
  const { p, button, state } = await setup(t, false, '/markets/stocks');
  await button('加载更多').click();
  await p.getByText('证券29', { exact: true }).waitFor();
  assert.equal(await p.locator('.stock-links li').count(), 30);
  const search = p.getByPlaceholder('输入股票代码或名称');
  await search.fill('浦');
  await search.fill('银行');
  await p.getByText('测试银行', { exact: true }).waitFor();
  await p.locator('.stock-links li:nth-child(4)').waitFor({ state: 'detached' });
  await p.locator('.stock-links li').first().waitFor();
  assert.deepEqual(state.searches, ['', '', '银行']);
  await button('加入自选 浦发银行').click();
  await p.getByText('自选 1', { exact: true }).click();
  await p.locator('.stock-links').getByText('浦发银行').waitFor();
  await p.locator('.stock-links a').first().click();
  await p.locator('.stock-sidebar [aria-current=page]').waitFor();
  assert.equal(await p.locator('.stock-sidebar li').count(), 1);
  await p.locator('.stock-board-back').click();
  await p.locator('.stock-links').getByText('浦发银行').waitFor();
  for (const id of [1, 2]) {
    state.account = id;
    await p.evaluate(
      async (user_id) =>
        (await import('/src/store/auth.ts')).useTokenStore.getState().login({
          user_id,
          access_token: 'fixture',
          refresh_token: 'fixture',
        }),
      id,
    );
    if (id === 1) await p.getByText('自选 1', { exact: true }).click();
    await p.locator('.stock-links').getByText(stocks[id].stock_name).waitFor();
    assert.equal(await p.locator('.stock-links li').count(), 1);
  }
});
test('1.2 selected row, filters, folding and chart resize', async (t) => {
  const { p, side, button } = await setup(t);
  await p.locator('canvas').first().waitFor();
  assert.ok(await side.isVisible(), 'desktop sidebar missing');
  await side.locator('[aria-current=page]').getByText('浦发银行').waitFor();
  const width = () =>
    p
      .locator('canvas')
      .first()
      .evaluate((c) => c.clientWidth);
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/desktop.png' });
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await p.locator('.ql-pane').first().waitFor();
  const before = await width();
  await button('收起股票列表').click();
  await p.waitForFunction((w) => document.querySelector('canvas').clientWidth > w, before);
  await button('展开股票列表').click();
  await p.waitForFunction((w) => document.querySelector('canvas').clientWidth === w, before);
  await side.getByRole('textbox').fill('测试');
  await side.getByText('测试银行').waitFor();
  await side.getByText('浦发银行').waitFor({ state: 'hidden' });
  assert.equal(await side.locator('[aria-current]').count(), 0);
  assert.ok(await p.locator('h1').getByText('浦发银行').isVisible());
});
test('1.3 keep source, date, scroll and cache across switches', async (t) => {
  const { p, side, row, button, state } = await setup(t, false, '/markets/stocks?q=6000&date=' + date);
  await p.locator('.stock-links a').first().click();
  await p.locator('h1').waitFor();
  assert.equal(await side.getByRole('textbox').count(), 1, 'directory search missing');
  assert.equal(await side.getByRole('textbox').inputValue(), '6000');
  await button('加载更多').click();
  await row(600029).scrollIntoViewIfNeeded();
  const offset = () => side.locator('.stock-sidebar-scroll').evaluate((el) => el.scrollTop);
  const top = await offset();
  assert.ok(top > 0);
  const n = state.searches.length;
  for (const i of [28, 29, 29]) {
    await row(600000 + i).click();
    await p
      .locator('h1')
      .getByText('证券' + i)
      .waitFor();
    assert.equal(await offset(), top);
    assert.ok(p.url().endsWith('/markets/' + (600000 + i) + '?date=' + date));
  }
  assert.equal(state.searches.length, n);
  assert.deepEqual(state.codes, ['600000', '600028', '600029']);
  await p.goBack();
  await row(600028).and(side.locator('[aria-current=page]')).waitFor();
  await p.goForward();
  await row(600029).and(side.locator('[aria-current=page]')).waitFor();
  await p.locator('.stock-board-back').click();
  assert.ok(p.url().endsWith('/markets/stocks?q=6000&date=' + date));
});
test('1.4 independent retries and late results', async (t) => {
  const { p, side, row, button, state } = await setup(t);
  await p.locator('canvas').first().waitFor();
  assert.ok(await row(600001).count(), 'second stock unavailable');
  state.failNext = true;
  await button('加载更多').click();
  await button('重试加载更多').waitFor();
  state.failNext = false;
  await button('重试加载更多').click();
  await row(600029).waitFor();
  state.delayCode = '600001';
  let release;
  state.delay = new Promise((resolve) => {
    release = resolve;
  });
  const pending = p.waitForRequest('**/securities/600001');
  await row(600001).click();
  await pending;
  const late = p.waitForResponse('**/securities/600001');
  await row(600002).click();
  await p.locator('.ql-board').locator('strong').filter({ hasText: '12.00' }).waitFor();
  release();
  await late;
  assert.equal(await p.locator('h1').innerText(), '测试银行');
  state.failBars = true;
  await row(600003).click();
  await p.getByText('行情加载失败').waitFor();
  assert.equal(await p.locator('canvas').count(), 0);
  state.failBars = false;
  await p
    .locator('.stock-quote')
    .getByRole('button', { name: /重\s*试/ })
    .click();
  await p.locator('canvas').first().waitFor();
  state.empty = true;
  await row(600004).click();
  await p.getByText(/暂无这只股票/).waitFor();
  await side.getByText('自选', { exact: false }).first().click();
  await side.getByText(/自选暂为空/).waitFor();
  await side.getByText('全部股票', { exact: true }).click();
  state.failList = true;
  await side.getByRole('textbox').fill('不存在');
  await side.getByText('股票列表加载失败').waitFor();
  state.failList = false;
  await side.getByRole('button', { name: '重试' }).click();
  await side.getByText('没有找到匹配的股票').waitFor();
  assert.equal(await p.locator('h1').innerText(), '证券4');
});
test('1.5 mobile touch, escape, keyboard and width', async (t) => {
  const { p, row, button } = await setup(t, true);
  const open = button('股票列表');
  assert.ok(await open.isVisible(), 'drawer trigger missing');
  await open.tap();
  await row(600002).waitFor();
  await p.waitForFunction(() => {
    const panel = document.querySelector('.stock-sidebar');
    return panel && panel.getBoundingClientRect().left >= 0 && panel.getBoundingClientRect().right <= innerWidth;
  });
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/mobile.png', animations: 'disabled' });
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '股票列表');
  assert.ok(p.url().includes('600000'));
  await open.tap();
  await row(600002).press('Enter');
  await p.locator('h1').getByText('测试银行').waitFor();
  await row(600002).waitFor({ state: 'hidden' });
  await open.tap();
  await row(600001).tap();
  await p.locator('h1').getByText('样例银行').waitFor();
  await row(600001).waitFor({ state: 'hidden' });
  await p.locator('canvas').first().waitFor();
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});
