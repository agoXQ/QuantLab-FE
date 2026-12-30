import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { locatedPage, selectScope } from './stock-location-fixture.mjs';

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
await server.listen();
const browser = await chromium.launch();
after(async () => {
  await browser.close();
  await server.close();
});
const date = '2025-03-31';
const code = (n) => String(600000 + n);
const stocks = Array.from({ length: 24 }, (_, i) => ({
  stock_code: code(i + 1),
  stock_name: '样例' + (i + 1),
  exchange: 'SSE',
}));
const path = (n) => '/markets/' + code(n) + '?date=' + date;
async function setup(t, n = 12, size = 12, total = 24) {
  const page = await browser.newPage({
    baseURL: server.resolvedUrls.local[0],
    viewport: { width: 390, height: 800 },
  });
  page.setDefaultTimeout(5500);
  const state = { queries: [], errors: [], total, runs: 0 };
  page.on('pageerror', (e) => state.errors.push(e.message));
  t.after(async () => {
    if (t.passed === false && process.env.SHOTS)
      await page.screenshot({ path: process.env.SHOTS + '/nav-' + encodeURIComponent(n) + '.png' });
    await page.close();
    assert.deepEqual(state.errors, []);
  });
  await page.route('**/api/v1/**', async (r) => {
    const { pathname, searchParams: q } = new URL(r.request().url());
    const send = (data) => r.fulfill({ json: { code: 0, data } });
    const fail = () => r.fulfill({ status: 503, json: { code: 503, message: 'unavailable' } });
    if (pathname.endsWith('/securities')) {
      state.queries.push(Object.fromEntries(q));
      const all = stocks
        .slice(0, state.total)
        .filter((s) => (s.stock_code + s.stock_name).includes(q.get('keyword') || ''));
      if (q.has('anchor_code')) {
        if (state.wait) await state.wait;
        if (state.fail) return fail();
        return send(locatedPage(all, q));
      }
      if (!q.has('page')) return send({ items: all });
      const page = Number(q.get('page')),
        size = Number(q.get('page_size'));
      return send({
        page,
        page_size: size,
        total: all.length,
        items: all.slice((page - 1) * size, page * size),
      });
    }
    if (pathname.endsWith('/watchlist')) return send({ items: state.watch || [] });
    if (pathname.includes('/securities/'))
      return send({ security: stocks.find((s) => s.stock_code === pathname.split('/').at(-1)) });
    if (pathname.includes('screen') && r.request().method() === 'POST') state.runs++;
    return send({ items: [] });
  });
  await page.goto(typeof n === 'string' ? n : path(n), { timeout: 20000 });
  await page.locator('.quote-identity h1,.stock-entry-result').first().waitFor({ timeout: 18000 });
  await page.addStyleTag({ content: '.stock-sidebar-scroll { flex: 0 0 ' + size * 46 + 'px !important; }' });
  const button = (name) => page.getByRole('button', { name, exact: true });
  const selected = async (i) => {
    await page.waitForURL('**' + path(i));
    await page
      .locator('h1')
      .filter({ hasText: new RegExp('^样例' + i + '$') })
      .waitFor();
  };
  return { page, state, button, selected };
}

for (const [size, total] of [
  [9, 20],
  [12, 24],
])
  test('1.3 unopened drawer and first/last row at ' + size, async (t) => {
    const { page, state, button, selected } = await setup(t, size, size, total);
    assert.equal(await button('下一只').count(), 1, '下一只 available without opening drawer');
    await button('下一只').click();
    await selected(size + 1);
    assert.deepEqual(
      state.queries.map((q) => [q.anchor_code, q.step, q.page_size]),
      [
        [code(size), '0', '1'],
        [code(size), '1', '1'],
      ],
    );
    await button('股票列表').click();
    const current = page.locator('.stock-sidebar a[aria-current=page]');
    await current.waitFor();
    assert.equal(await current.locator('small').innerText(), code(size + 1));
    assert.equal(await page.locator('.stock-sidebar li:first-child small').innerText(), code(size + 1));
    assert.equal(state.queries.at(-1).step, '0');
    assert.equal(state.queries.at(-1).page_size, String(size));
    await button('上一页').click();
    await page.locator('.stock-pages [aria-current=page]').getByText('1', { exact: true }).waitFor();
    await page.keyboard.press('Escape');
    await button('上一只').click();
    await selected(size);
    await button('股票列表').click();
    await page.locator('.stock-sidebar li:last-child [aria-current=page]').waitFor();
    assert.equal(await current.locator('small').innerText(), code(size));
  });

test('1.4 directory and back retain actual scope, query and date', async (t) => {
  const { page, button } = await setup(t, 12);
  await page.goto('/markets/stocks?date=' + date);
  await page.waitForURL('**' + path(1));
  await button('股票列表').click();
  await page.getByLabel('搜索股票').fill('样例');
  await page.locator('.stock-links li a').nth(1).click();
  await page.waitForURL('**' + path(2));
  await page.goBack();
  await page.waitForURL('**' + path(12));
  await page.goForward();
  await page.waitForURL('**' + path(2));
  await button('股票列表').click();
  assert.equal(await page.getByLabel('搜索股票').inputValue(), '样例');
});

test('1.5 single PageDown starts exactly one move', async (t) => {
  const { page, state } = await setup(t);
  await page.getByLabel('全部股票 12/24').waitFor();
  await page.keyboard.press('PageDown');
  await page.waitForURL('**' + path(13));
  assert.equal(state.queries.filter((q) => q.step === '1').length, 1, 'PageDown sends one location request');
});

test('1.3 first, last, singleton and missing code', async (t) => {
  const { page, button, state } = await setup(t, 1, 12, 2);
  await page.getByLabel('全部股票 1/2').waitFor();
  assert.ok(await button('上一只').isDisabled());
  await button('下一只').click();
  await page.getByLabel('全部股票 2/2').waitFor();
  assert.ok(await button('下一只').isDisabled());
  await button('股票列表').click();
  const side = page.locator('.stock-sidebar');
  await side.getByLabel('搜索股票').fill(code(2));
  await page.getByLabel('全部股票 1/1').waitFor();
  assert.ok((await button('上一只').isDisabled()) && (await button('下一只').isDisabled()));
  await side.getByLabel('搜索股票').fill(code(1));
  await page.getByText(/不在名单/).waitFor();
  assert.ok((await button('上一只').isDisabled()) && (await button('下一只').isDisabled()));
  await side.getByRole('link').first().press('Enter');
  await page.waitForURL('**' + path(1));
  assert.equal(state.queries.at(-1).keyword, code(1));
});

test('1.3 resize during a move re-centers target without a second step', async (t) => {
  const { page, button, state, selected } = await setup(t);
  const pending = Promise.withResolvers();
  state.wait = pending.promise;
  const started = page.waitForRequest((req) => new URL(req.url()).searchParams.get('step') === '1');
  await button('下一只').click();
  await started;
  await button('股票列表').click();
  await page.locator('.stock-sidebar-scroll').waitFor();
  await page.waitForTimeout(300);
  pending.resolve();
  await selected(13);
  await page.locator('.stock-sidebar li:first-child a[aria-current=page]').waitFor();
  assert.deepEqual(
    state.queries.map((q) => q.step),
    ['0', '1', '0'],
  );
  assert.equal(state.queries.at(-1).anchor_code, code(13));
});

const privateList = [stocks[1], stocks[0], stocks[2]];
for (const source of ['guest', 'account', 'screen'])
  test('1.4 private order and date ' + source, async (t) => {
    const { page, button, state, selected } = await setup(t, '/markets/stocks?view=watchlist&date=' + date);
    state.watch = privateList;
    if (source !== 'guest') {
      await page.evaluate(async () =>
        (await import('/src/store/auth.ts')).useTokenStore
          .getState()
          .login({ user_id: 141, access_token: 'fixture', refresh_token: 'fixture' }),
      );
    } else {
      await page.evaluate(
        async (rows) => (await import('/src/store/watchlist.ts')).useWatchlistStore.getState().addGuest(rows),
        privateList,
      );
    }
    await selected(2);
    if (source === 'screen') {
      await page.evaluate(
        async ({ rows, path }) => {
          const source = '/formulas/screener?pool=watchlist';
          const runId = 'existing';
          const { remember } = await import('/src/features/research/screening/navigation.ts');
          remember({ userId: 141, source, key: 'source', last: { runId, data: { items: rows } } });
          history.pushState(
            { idx: 1, key: 'detail', usr: { stockQuoteReturn: source, screenerRunId: runId } },
            '',
            path,
          );
          dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
        },
        { rows: privateList, path: path(1) },
      );
    } else {
      await button('股票列表').click();
      await page.locator('.stock-links a').filter({hasText:'样例1'}).first().click();
    }
    await selected(1);
    for (const [direction, i] of [
      ['上一只', 2],
      ['下一只', 1],
      ['下一只', 3],
    ]) {
      await button(direction).click();
      await selected(i);
    }
    assert.equal(state.queries.length, 0);
    assert.equal(state.runs, 0);
    if (source === 'screen') {
      assert.equal(await page.evaluate(() => history.state.usr.screenerRunId), 'existing');
      assert.equal(
        await page.locator('.stock-board-back').getAttribute('href'),
        '/formulas/screener?pool=watchlist',
      );
      await page.evaluate(async () =>
        (await import('/src/features/research/screening/navigation.ts')).clearScreen(),
      );
      await page
        .getByText(/选股结果已失效/)
        .first()
        .waitFor();
    } else if (source === 'account') {
      await page.evaluate(async () =>
        (await import('/src/store/auth.ts')).useTokenStore
          .getState()
          .login({ user_id: 142, access_token: 'fixture', refresh_token: 'fixture' }),
      );
      await page.getByText(/账号已切换/).waitFor();
    } else {
      await button('移出自选').click();
      await page.getByText(/不在名单/).waitFor();
    }
    assert.ok((await button('上一只').isDisabled()) && (await button('下一只').isDisabled()));
    assert.equal(state.queries.length, 0);
    if (source !== 'screen') {
      assert.equal(await page.evaluate(() => history.state.usr.stockQuoteFilter.view), 'watchlist');
      await page.locator('.stock-board-back').click();
      await page.waitForURL('**/markets?date=' + date);
      assert.equal(new URL(page.url()).searchParams.get('date'), date);
    }
  });

test('1.4 sector and ranking keep their origin with full-market order', async (t) => {
  const { page, selected, button } = await setup(t);
  for (const source of ['/markets/sectors/123?q=x', '/markets/funds?order=1', '/markets/turnover', '/markets?ranking=turnover&page=2']) {
    await page.evaluate(
      ({ source, path }) => {
        history.pushState({ idx: 1, key: source, usr: { stockQuoteReturn: source } }, '', path);
        dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
      },
      { source, path: path(1) },
    );
    await selected(1);
    await page.getByLabel('全部股票 1/24').waitFor();
    await button('下一只').click();
    await selected(2);
    assert.equal(await page.locator('.stock-board-back').getAttribute('href'), source);
  }
});

test('1.5 keyboard event guards, de-duplication, failure and retry', async (t) => {
  const { page, state, button, selected } = await setup(t);
  await page.getByLabel('全部股票 12/24').waitFor();
  const guards = await page.evaluate(() => {
    const fire = (target, options = {}) =>
      target.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'PageDown', ...options }),
      );
    const outcomes = ['altKey', 'metaKey', 'shiftKey', 'ctrlKey', 'repeat', 'isComposing'].map((k) =>
      fire(document.body, { [k]: true }),
    );
    for (const name of ['input', 'textarea', 'select', 'div', 'dialog', 'aside']) {
      const el = document.createElement(name);
      if (name === 'div') el.contentEditable = 'true';
      if (name === 'dialog') el.open = true;
      if (name === 'aside') {
        el.setAttribute('role', 'listbox');
        el.innerText = 'abc';
      }
      document.body.append(el);
      outcomes.push(fire(el));
      el.remove();
    }
    const prevent = (event) => event.preventDefault();
    document.body.addEventListener('keydown', prevent, { once: true });
    fire(document.body);
    return outcomes;
  });
  assert.ok(guards.every(Boolean));
  await button('股票列表').click();
  await page.locator('.stock-sidebar li').first().waitFor();
  await page.keyboard.press('PageDown');
  await page.keyboard.press('Escape');
  await page.locator('.stock-sidebar').waitFor({ state: 'hidden' });
  assert.equal(state.queries.filter((q) => q.step === '1').length, 0);
  state.fail = true;
  const block = Promise.withResolvers();
  state.wait = block.promise;
  const started = page.waitForRequest((r) => new URL(r.url()).searchParams.get('step') === '1');
  await page.keyboard.press('PageDown');
  await started;
  await page.keyboard.press('PageDown');
  block.resolve();
  await button('重试定位').waitFor();
  assert.equal(state.queries.filter((q) => q.step === '1').length, 1);
  await selected(12);
  state.fail = false;
  await button('重试定位').click();
  await selected(13);
  await page.keyboard.press('PageDown');
  await selected(14);
});

for (const phase of ['loading', 'success', 'empty', 'error'])
  test('1.5 late B cannot replace C ' + phase, async (t) => {
    const { page, button, selected } = await setup(t, 1);
    const b = Promise.withResolvers(),
      c = Promise.withResolvers();
    t.after(() => {
      b.resolve();
      c.resolve();
    });
    await page.evaluate(async () => {
      const { marketApi } = await import('/src/api/market.ts');
      const get = marketApi.getBars;
      marketApi.getBars = (params) => get(params);
    });
    await page.route('**/markets/bars?**', async (r) => {
      const stock_code = new URL(r.request().url()).searchParams.get('stock_code');
      const late = stock_code === code(2);
      if (late) await b.promise;
      if (!late && phase === 'loading') await c.promise;
      if (!late && phase === 'error')
        return r.fulfill({ status: 503, json: { code: 503, message: 'failed' } });
      const close = late ? 22 : 33;
      const items =
        !late && phase === 'empty'
          ? []
          : [
              {
                stock_code,
                trade_date: date,
                open: close,
                high: close,
                low: close,
                close,
                volume: 200,
                amount: 2000,
              },
            ];
      return r.fulfill({ json: { code: 0, data: { items } } });
    });
    const isB = (r) => r.url().includes('bars?stock_code=' + code(2));
    const loading = page.waitForRequest(isB);
    await button('下一只').click();
    await loading;
    const late = page.waitForResponse(isB);
    await button('下一只').click();
    await selected(3);
    const view =
      phase === 'loading'
        ? page.locator('.stock-quote .ant-skeleton').first()
        : phase === 'success'
          ? page.locator('.ql-board strong').filter({ hasText: '33.00' })
          : page
              .locator('.quote-error')
              .filter({ hasText: phase === 'error' ? /行情加载失败/ : /暂无这只股票/ });
    await view.waitFor();
    b.resolve();
    await late;
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
    assert.equal(await page.locator('h1').innerText(), '样例3');
    assert.ok(await view.isVisible());
    assert.doesNotMatch(await page.locator('.stock-quote').innerText(), /22\.00/);
    if (phase === 'loading') {
      c.resolve();
      await page.locator('.ql-board strong').filter({ hasText: '33.00' }).waitFor();
    }
  });

test('1.4 manual watchlist survives guest-to-member shell change without market fallback', async (t) => {
  const { page, button, state } = await setup(t, 1);
  state.watch = privateList;
  await page.evaluate(
    async (rows) => (await import('/src/store/watchlist.ts')).useWatchlistStore.getState().addGuest(rows),
    privateList,
  );
  await button('股票列表').click();
  await selectScope(page, '自选 3');
  await page.getByLabel('自选 2/3').waitFor();
  const before = state.queries.length;
  await page.evaluate(async () =>
    (await import('/src/store/auth.ts')).useTokenStore.getState().login({
      user_id: 789,
      access_token: 'fixture',
      refresh_token: 'fixture',
    }),
  );
  await page.locator('.app-header').waitFor({ state: 'attached' });
  await page.waitForFunction(() => !!document.querySelector('.quote-stepper'));
  assert.equal(await page.locator('.quote-stepper small').textContent(), '自选');
  await page.getByText(/账号已切换/).waitFor();
  assert.equal(state.queries.length, before);
  assert.ok((await button('上一只').isDisabled()) && (await button('下一只').isDisabled()));
});
