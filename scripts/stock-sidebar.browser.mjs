import { locatedPage } from './stock-location-fixture.mjs';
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
async function setup(t, mobile = false, path = '/markets/600000?date=' + date, live = false) {
  const p = await browser.newPage({
    baseURL: server.resolvedUrls.local[0],
    viewport: live
      ? { width: 1366, height: 814 }
      : mobile
        ? { width: 390, height: 844 }
        : { width: 1366, height: 768 },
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
      if (live) {
        const response = await r.fetch({ url: process.env.SIDEBAR_LIVE + pathname + '?' + q });
        return r.fulfill({ response });
      }
      const page = Number(q.get('page')),
        size = Number(q.get('page_size'));
      const next = q.has('cursor') || page > 1;
      if (state.failList || (next && state.failNext)) return fail();
      const all = stocks
        .slice(0, state.limit ?? stocks.length)
        .filter((s) => (s.stock_name + s.stock_code).includes(key));
      if (q.has('anchor_code')) return send(locatedPage(all, q));
      if (page) {
        if (page === 2 && state.delayPage) await state.delayPage;
        return send({
          items: all.slice((page - 1) * size, page * size),
          page,
          page_size: size,
          total: all.length,
        });
      }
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
  await p.goto(path, { timeout: 20_000 });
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
  await p.locator('.stock-sidebar a[aria-current=page]').waitFor();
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
  await side.getByLabel('搜索股票').fill('测试');
  await side.getByText('测试银行').waitFor();
  await side.getByText('浦发银行').waitFor({ state: 'hidden' });
  assert.equal(await side.locator('a[aria-current]').count(), 0);
  assert.ok(await p.locator('h1').getByText('浦发银行').isVisible());
});
test('1.3 keep source, date, page and cache across switches', async (t) => {
  const { p, side, row, button, state } = await setup(t, false, '/markets/stocks?q=6000&date=' + date);
  await p.locator('.stock-links a').first().click();
  await p.locator('h1').waitFor();
  assert.equal(await side.getByLabel('搜索股票').count(), 1, 'directory search missing');
  assert.equal(await side.getByLabel('搜索股票').inputValue(), '6000');
  await button('下一页').click();
  await side.locator('button[aria-current=page]').getByText('2', { exact: true }).waitFor();
  const first = Number(await side.locator('li small').first().innerText()) - 600000;
  assert.ok(first > 0);
  const n = state.searches.length;
  for (const i of [first, first + 1, first + 1]) {
    await row(600000 + i).click();
    await p
      .locator('h1')
      .getByText('证券' + i)
      .waitFor();
    assert.equal(await side.locator('button[aria-current=page]').innerText(), '2');
    assert.ok(p.url().endsWith('/markets/' + (600000 + i) + '?date=' + date));
  }
  assert.equal(state.searches.length, n);
  assert.deepEqual(state.codes, ['600000', String(600000 + first), String(600001 + first)]);
  await p.goBack();
  await p.waitForURL('**/markets/stocks?q=6000&date=' + date);
  assert.equal(await p.getByLabel('搜索股票').inputValue(), '6000');
  await p.goForward();
  await row(600001 + first)
    .and(side.locator('[aria-current=page]'))
    .waitFor();
  await p.locator('.stock-board-back').click();
  assert.ok(p.url().endsWith('/markets/stocks?q=6000&date=' + date));
});
test('1.4 independent retries and late results', async (t) => {
  const { p, side, row, button, state } = await setup(t);
  await p.locator('canvas').first().waitFor();
  await row(600001).waitFor();
  assert.ok(await row(600001).count(), 'second stock unavailable');
  state.failNext = true;
  await button('下一页').click();
  await button('重试翻页').waitFor();
  assert.ok(await row(600001).isVisible());
  state.failNext = false;
  await button('重试翻页').click();
  await side.locator('button[aria-current=page]').getByText('2', { exact: true }).waitFor();
  await button('上一页').click();
  await row(600001).waitFor();
  // Simulate a transport which ignores cancellation and actually delivers B late.
  await p.evaluate(async () => {
    const { marketApi } = await import('/src/api/market.ts');
    const get = marketApi.getSecurity;
    marketApi.getSecurity = (code) => get(code);
  });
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
  await p.getByText(/行情加载失败/).waitFor();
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
  await side.getByLabel('搜索股票').fill('不存在');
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
    return (
      panel && panel.getBoundingClientRect().left >= 0 && panel.getBoundingClientRect().right <= innerWidth
    );
  });
  if (process.env.SHOTS)
    await p.screenshot({ path: process.env.SHOTS + '/mobile.png', animations: 'disabled' });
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

async function panelMetrics(p) {
  return p.evaluate(async () => {
    for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame);
    const box = (selector) => document.querySelector(selector).getBoundingClientRect();
    const left = box('.stock-sidebar'),
      right = box('.stock-quote-chart');
    const area = box('.stock-sidebar-scroll');
    const rows = Array.from(document.querySelectorAll('.stock-sidebar li'), (el) =>
      el.getBoundingClientRect(),
    );
    const visible = rows.filter((r) => r.bottom > area.top + 1 && r.top < area.bottom - 1);
    return {
      error: Math.max(Math.abs(left.top - right.top), Math.abs(left.bottom - right.bottom)),
      gap: innerHeight - left.bottom,
      count: visible.length,
      partial: visible.filter((r) => r.top < area.top - 1 || r.bottom > area.bottom + 1).length,
      first: rows.indexOf(visible[0]),
      last: rows.indexOf(visible.at(-1)),
      capacity: Math.floor(area.height / 46),
      clipped: document.documentElement.scrollWidth > innerWidth,
    };
  });
}
test('2.1 equal desktop panels and accessible chart panes', async (t) => {
  const { p, button } = await setup(t);
  await p.locator('canvas').first().waitFor();
  for (const [width, height, panes] of [
    [1366, 768, 1],
    [1440, 900, 0],
    [1920, 1080, 1],
    [1366, 768, 4],
  ]) {
    await p.setViewportSize({ width, height });
    await button(panes + ' 张副图').click();
    // React renders headers before the chart library sizes the actual panes.
    await p.waitForFunction((n) => {
      const titles = [...document.querySelectorAll('.ql-pane')];
      const plots = [...document.querySelectorAll('.tv-lightweight-charts tr')]
        .map((row) => row.getBoundingClientRect())
        .filter((row) => row.height >= 80);
      return titles.length === n && plots.length === n + 1 &&
        titles.every((title, i) => Math.abs(title.getBoundingClientRect().top - plots[i + 1].top) <= 1);
    }, panes);
    await p.waitForFunction(
      () =>
        document.querySelectorAll('.stock-sidebar li').length ===
        Math.floor(document.querySelector('.stock-sidebar-scroll').getBoundingClientRect().height / 46),
    );
    const m = await panelMetrics(p);
    assert.ok(m.error <= 1, JSON.stringify(m));
    assert.ok(Math.abs(m.gap - 8) <= 1 && !m.clipped);
    const chart = p.locator('.stock-quote-chart');
    console.log(width, height, panes, m.error, m.count, m.partial);
    assert.equal(m.partial, 0);
    if (panes === 1) {
      assert.ok(
        await chart.evaluate((el) => el.scrollHeight <= el.clientHeight + 1),
        'default chart should fit',
      );
      if (process.env.SHOTS)
        await p.screenshot({ path: process.env.SHOTS + '/board-' + width + '.png', animations: 'disabled' });
    }
    await chart.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    // After scrolling, a stationary pointer can land on a historical candle.
    // Insufficient history should not push the plots or the footer out of view.
    if (panes === 4) {
      const canvas = await p.locator('.stock-chart-plot').boundingBox();
      const top = (await chart.boundingBox()).y;
      await p.mouse.move(canvas.x + 100, top + 80);
      await p.locator('.stock-quote-legend').filter({hasText: 'MA60 —'}).waitFor();
      await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    }
    assert.ok(
      await chart.evaluate(
        (el) =>
          el.querySelector('.stock-quote-footer').getBoundingClientRect().bottom <=
          el.getBoundingClientRect().bottom + 1,
      ),
    );
    await chart.evaluate((el) => {
      el.scrollTop = 0;
    });
  }
});
test('2.2 complete rows through resizing and paging', async (t) => {
  const { p, button, side, state, row } = await setup(t);
  await p.locator('canvas').first().waitFor();
  await row(600000).waitFor();
  const counts = [];

  for (const height of [768, 900, 1080, 768]) {
    await p.setViewportSize({ width: 1366, height });
    await p.waitForFunction(
      () =>
        document.querySelectorAll('.stock-sidebar li').length ===
        Math.floor(document.querySelector('.stock-sidebar-scroll').getBoundingClientRect().height / 46),
    );
    const m = await panelMetrics(p);
    assert.equal(m.partial, 0, JSON.stringify(m));
    assert.equal(m.count, m.capacity);
    counts.push(m.count);
  }
  console.log('full rows', counts);
  assert.ok(counts[0] < counts[1] && counts[1] < counts[2] && counts[0] === counts[3]);
  await button('下一页').click();
  const anchor = 600000 + counts[0];
  await row(anchor).waitFor();
  await p.setViewportSize({ width: 1366, height: 900 });
  await side
    .locator('li')
    .nth(counts[1] - 1)
    .waitFor();
  await row(anchor).waitFor();
  await side.locator('.stock-pages button').nth(-2).click();
  await row(600029).waitFor();
  assert.ok(await button('下一页').isDisabled());
  assert.equal((await panelMetrics(p)).partial, 0);
  assert.deepEqual(state.codes, ['600000']);
});
test('2.3 signed-in short list, errors, folding and compact fallback', async (t) => {
  const { p, side, button, state, row } = await setup(t);
  await p.evaluate(async () =>
    (await import('/src/store/auth.ts')).useTokenStore
      .getState()
      .login({ user_id: 17, access_token: 'fixture', refresh_token: 'fixture' }),
  );
  await side.getByText('自选 1', { exact: true }).click();
  await row(600001).waitFor();
  assert.equal(await side.locator('li').count(), 1);
  const m = await panelMetrics(p);
  assert.ok(m.error <= 1 && Math.abs(m.gap - 8) <= 1, JSON.stringify(m));
  assert.ok((await row(600001).boundingBox()).height < 65);
  await row(600001).click();
  await p.locator('h1').getByText('样例银行').waitFor();
  await side.getByText('全部股票', { exact: true }).click();
  state.failList = true;
  await side.getByLabel('搜索股票').fill('无结果');
  await side.getByText('股票列表加载失败').waitFor();
  assert.ok((await panelMetrics(p)).error <= 1);
  state.failList = false;
  await side.getByRole('button', { name: '重试' }).click();
  await side.getByText('没有找到匹配的股票').waitFor();
  await button('收起股票列表').click();
  await button('展开股票列表').click();
  assert.equal(await side.getByLabel('搜索股票').inputValue(), '无结果');
  await p.setViewportSize({ width: 390, height: 844 });
  await button('股票列表').click();
  await side.getByLabel('搜索股票').fill('600002');
  await row(600002).click();
  await p.locator('h1').getByText('测试银行').waitFor();
});

test('numeric pages jump directly, validate input, and ignore stale responses', async (t) => {
  const { p, side, row, button, state } = await setup(t);
  await row(600000).waitFor();
  assert.equal(await button('加载更多').count(), 0);
  assert.ok(await button('上一页').isDisabled());
  const jump = side.getByLabel('跳至页码');
  const before = state.searches.length;
  for (const raw of ['', '-1', '2.5', '0', '99999']) {
    await jump.fill(raw);
    await jump.press('Enter');
    await side.getByRole('alert').waitFor();
  }
  assert.equal(state.searches.length, before);
  await jump.fill('3');
  await jump.press('Enter');
  await side.locator('button[aria-current=page]').getByText('3', { exact: true }).waitFor();
  assert.equal(state.searches.length, before + 1);
  assert.deepEqual(state.codes, ['600000']);
  let release;
  state.delayPage = new Promise((resolve) => {
    release = resolve;
  });
  const pending = p.waitForRequest((r) => new URL(r.url()).searchParams.get('page') === '2');
  await button('上一页').click();
  await pending;
  assert.ok(await button('上一页').isDisabled());
  await side.getByLabel('搜索股票').fill('测试');
  await row(600002).waitFor();
  release();
  await p.waitForTimeout(100);
  assert.equal(await side.locator('li').count(), 1);
  await row(600002).waitFor();
});

test('mobile pager stays in the drawer and keeps page after selection', async (t) => {
  const { p, side, button, row } = await setup(t, true);
  await button('股票列表').tap();
  await row(600000).waitFor();
  assert.equal(await button('下一页').count(), 1);
  await button('下一页').tap();
  await side.locator('button[aria-current=page]').getByText('2', { exact: true }).waitFor();
  const link = side.locator('li a').first();
  const code = await link.locator('small').innerText();
  await link.tap();
  await p.waitForURL('**/markets/' + code + '?date=*');
  await button('股票列表').tap();
  await row(code).waitFor();
  assert.ok(await side.locator('nav').evaluate((el) => el.scrollWidth <= el.clientWidth));
});

if (process.env.SIDEBAR_LIVE)
  test('live securities through gateway, market and postgres', async (t) => {
    const { p, side, row, button, state } = await setup(t, false, undefined, true);
    await p.addStyleTag({ content: '.stock-sidebar-scroll { flex: 0 0 414px !important; }' });
    await p.waitForFunction(() => document.querySelectorAll('.stock-sidebar li').length === 9);
    await row(600008).waitFor();
    assert.equal(await side.locator('li').count(), 9);
    await side.getByText('共 586 页').waitFor();
    const before = state.searches.length;
    await side.getByLabel('跳至页码').fill('317');
    await button('跳转').click();
    await row(602844).waitFor();
    assert.deepEqual(
      await side.locator('li small').allTextContents(),
      Array.from({ length: 9 }, (_, i) => String(602844 + i)),
    );
    assert.equal(state.searches.length, before + 1);
    assert.deepEqual(state.codes, ['600000']);
    assert.ok(await side.locator('nav').evaluate((el) => el.scrollWidth <= el.clientWidth));
    if (process.env.SHOTS)
      await p.screenshot({ path: process.env.SHOTS + '/page317.png', animations: 'disabled' });
    assert.ok(
      await side.locator('button').getByText('318', { exact: true }).isVisible(),
      'neighbor page missing',
    );
    await button('586').click();
    await row(605265).waitFor();
    assert.equal(await side.locator('li').count(), 1);
    assert.ok(await button('下一页').isDisabled());
    await side.getByLabel('搜索股票').fill('银行');
    await side.getByText('共 3 页').waitFor();
    for (const n of [1, 2, 3]) {
      if (n > 1) await button('下一页').click();
      await row(600000 + (n - 1) * 9).waitFor();
      assert.equal(await side.locator('li').count(), n === 3 ? 2 : 9);
    }
    await row(600019).click();
    await p.waitForURL('**/markets/600019?date=*');
    const actions = state.searches.length;
    await button('上一只').click();
    await p.waitForURL('**/markets/600018?date=*');
    await button('上一只').click();
    await p.waitForURL('**/markets/600017?date=*');
    await side.locator('li:last-child a[aria-current=page]').getByText('600017').waitFor();
    await button('下一只').click();
    await p.waitForURL('**/markets/600018?date=*');
    await side.locator('li:first-child a[aria-current=page]').getByText('600018').waitFor();
    assert.equal(state.searches.length, actions + 3);
    const old = await p.request.get(process.env.SIDEBAR_LIVE + '/api/v1/markets/securities?limit=15');
    const { data, meta } = await old.json();
    assert.equal(data.items.length, 15);
    assert.ok(meta.has_more && meta.next_cursor);
  });

test('watchlist pages are local and shrink to the last available page', async (t) => {
  const { p, side, button, state, row } = await setup(t);
  await row(600000).waitFor();
  // Hold the original eight-row scenario independent of toolbar height.
  await p.addStyleTag({ content: '.stock-sidebar-scroll { flex: 0 0 368px !important; }' });
  await p.waitForFunction(() => document.querySelectorAll('.stock-sidebar li').length === 8);
  const requests = state.searches.length;
  await p.evaluate(
    async (stocks) => (await import('/src/store/watchlist.ts')).useWatchlistStore.getState().addGuest(stocks),
    stocks.slice(0, 20),
  );
  await side.getByText('自选 20').click();
  await button('3').click();
  await row(600019).waitFor();
  await p.evaluate(async () => {
    const store = (await import('/src/store/watchlist.ts')).useWatchlistStore.getState();
    for (let n = 600016; n < 600020; n++) store.removeGuest(String(n));
  });
  await row(600015).waitFor();
  assert.equal(await side.locator('button[aria-current]').innerText(), '2');
  await side.getByLabel('搜索股票').fill('银行');
  await row(600001).waitFor();
  assert.equal(await side.locator('li').count(), 3);
  assert.equal(state.searches.length, requests);
});

test('a smaller market refreshes a cached last page', async (t) => {
  const { p, side, button, state, row } = await setup(t);
  await row(600000).waitFor();
  await p.addStyleTag({ content: '.stock-sidebar-scroll { flex: 0 0 368px !important; }' });
  await p.waitForFunction(() => document.querySelectorAll('.stock-sidebar li').length === 8);
  await button('下一页').click();
  await row(600008).waitFor();
  state.limit = 10;
  await button('下一页').click();
  await side.getByText('共 2 页').waitFor();
  assert.equal(await side.locator('li').count(), 2);
  await row(600009).waitFor();
});
