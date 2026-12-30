import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { locatedPage, selectScope } from './stock-location-fixture.mjs';

const server = await createServer({ server: { host: '127.0.0.1', port: 5417 } });
await server.listen();
const browser = await chromium.launch();
after(async () => {
  await browser.close();
  await server.close();
});
const date = '2026-12-14';
const stock = (stock_code, stock_name, exchange = 'SZSE', industry = '') => ({
  stock_code,
  stock_name,
  exchange,
  industry,
});
const east = stock('600693', '东百集团', 'SSE', '百货零售');
const ying = stock('000620', '盈新发展');
const rong = stock('002493', '荣盛石化');
const wan = stock('002654', '万润科技');
const north = stock('920001', '示例北股', 'BSE');
const unknown = stock('600466', '600466', '');
const long = stock('600666', '长名称证券必须支持键盘和触控访问全部资料', 'SSE', '行业分类示例');
const all = [east, ying, rong, wan, north, unknown, long];
const directory = '/markets/stocks';
const detail = '/markets/600693';
const user = { isAuthenticated: true, userId: 12, accessToken: 'fixture', refreshToken: 'fixture' };

async function setup(t, url, opts = {}) {
  const p = await browser.newPage({
    baseURL: server.resolvedUrls.local[0],
    viewport: opts.viewport || { width: 1366, height: 768 },
    hasTouch: !!opts.viewport,
  });
  const state = { calls: [], errors: [], rows: all, ...opts };
  p.setDefaultTimeout(6000);
  p.on('pageerror', (e) => state.errors.push(e.message));
  t.after(async () => {
    if (process.env.SHOTS && !t.passed)
      await p.screenshot({ path: process.env.SHOTS + '/directory-' + t.name.split(' ')[0] + '.png' });
    await p.close();
    assert.deepEqual(state.errors, []);
  });
  await p.addInitScript(
    ({ guest, auth }) => {
      if (guest)
        localStorage.setItem(
          'quantlab-watchlists',
          JSON.stringify({ version: 0, state: { lists: { guest }, imported: {} } }),
        );
      if (auth) localStorage.setItem('quantlab-auth', JSON.stringify({ version: 0, state: auth }));
    },
    { guest: opts.guest, auth: opts.auth },
  );
  await p.route('**/api/v1/**', async (route) => {
    const { pathname, searchParams: q } = new URL(route.request().url());
    const send = (data) => route.fulfill({ json: { code: 0, data } });
    const fail = () => route.fulfill({ status: 503, json: { code: 50006, message: 'fixture' } });
    if (pathname.endsWith('/securities')) {
      state.calls.push(Object.fromEntries(q));
      if (state.live)
        return route.fulfill({ response: await route.fetch({ url: state.live + pathname + '?' + q }) });
      const exchange = q.get('exchange');
      const keyword = q.get('keyword') || '';
      const matches = state.rows.filter(
        (s) =>
          (!exchange || s.exchange === exchange) &&
          [s.stock_code, s.stock_name].some((v) => v.includes(keyword)),
      );
      const size = Number(q.get('page_size'));
      const page = Number(q.get('page'));
      if (state.fail) return fail();
      const slice = q.has('anchor_code')
        ? locatedPage(matches, q)
        : page
          ? {
              page,
              page_size: size,
              total: matches.length,
              items: matches.slice((page - 1) * size, page * size),
            }
          : { items: matches };
      return send(exchange && !state.unconfirmed ? { ...slice, applied_exchange: exchange } : slice);
    }
    if (pathname.endsWith('/watchlist') || pathname.endsWith('/watchlist/items')) {
      if (route.request().method() === 'POST') {
        state.account = [...state.account, ...route.request().postDataJSON().items];
        state.failAccount = true;
        return send({ added: 1, unchanged: 0 });
      }
      const rows = state.account ?? [];
      if (state.waitAccount) await state.waitAccount;
      if (state.failAccount) return fail();
      return send({ items: rows });
    }
    if (pathname.includes('/securities/')) {
      const code = pathname.split('/').at(-1);
      return send({ security: state.rows.find((s) => s.stock_code === code) });
    }
    if (pathname.endsWith('/bars')) {
      if (state.failBars) return fail();
      return send({
        items: state.emptyBars
          ? []
          : Array.from({ length: 80 }, (_, i) => ({
              stock_code: q.get('stock_code'),
              trade_date: new Date(Date.parse(date) - (79 - i) * 86400000).toISOString().slice(0, 10),
              open: 10,
              close: 11,
              low: 9,
              high: 12,
              volume: 10000,
              amount: 100000,
            })),
      });
    }
    return send({ items: [], total: 0 });
  });
  const button = (name) => p.getByRole('button', { name, exact: true });
  const side = p.locator('.stock-sidebar');
  const search = p.getByLabel('搜索股票', { exact: true });
  const choose = (name) => selectScope(p, name);
  await p.goto(url, { timeout: 30000 });
  await p.locator('.stock-board,.market-center').first().waitFor({ timeout: 20000 });
  return { p, state, button, side, search, choose };
}
async function entered(p, path) {
  await p.locator('.stock-links a,.stock-quote').first().waitFor();
  const url = new URL(p.url());
  assert.equal(url.pathname + url.search, path);
}

test('1.1 direct first match, no extra click, no skip when the first quote is empty', async (t) => {
  const { p, state, search } = await setup(t, directory);
  await entered(p, detail);
  await p.locator('.ql-pane').first().waitFor();
  assert.deepEqual(state.calls[0], { page: '1', page_size: '1' });
  assert.equal(await p.getByText('加载更多').count(), 0);
  state.emptyBars = true;
  await p.goto(directory + '?q=002');
  await entered(p, '/markets/002493');
  await p.getByText(/暂无这只股票的日线/).waitFor();
  assert.equal(await search.inputValue(), '002');
  state.emptyBars = false;
  await p.goto('/markets/000620?date=2026-12-15');
  await p.getByText(/无该股票日线/).waitFor();
  assert.equal(await p.locator('h1').innerText(), '盈新发展');
  await p.reload();
  await p.getByText(/无该股票日线/).waitFor();
  assert.equal(state.calls.filter((q) => q.page === '1' && q.page_size === '1').length, 2);
});

test('1.2 watchlist order, matching and late account result', async (t) => {
  const { p, state } = await setup(t, directory + '?view=watchlist&q=002', { guest: [ying, wan, rong] });
  await entered(p, '/markets/002654');
  await p.goto('/markets?view=watchlist&date=' + date);
  await entered(p, '/markets/000620?date=' + date);
  assert.equal(state.calls.length, 0);
  const gate = Promise.withResolvers();
  state.account = [east];
  state.waitAccount = gate.promise;
  await p.evaluate(
    (user) => localStorage.setItem('quantlab-auth', JSON.stringify({ version: 0, state: user })),
    user,
  );
  const pending = p.waitForRequest(/\/watchlist(\?|$)/);
  await p.goto(directory + '?view=watchlist');
  await pending;
  assert.equal(await p.locator('.stock-quote').count(), 0);
  state.account = [wan];
  state.waitAccount = null;
  await p.evaluate(async () =>
    (await import('/src/store/auth.ts')).useTokenStore.getState().login({
      user_id: 13,
      access_token: 'fixture2',
      refresh_token: 'fixture2',
    }),
  );
  await entered(p, '/markets/002654');
  gate.resolve();
  await p.waitForLoadState('networkidle');
  assert.equal(new URL(p.url()).pathname, '/markets/002654');
  assert.equal(state.calls.length, 0);
});

test('1.3 no match, empty watchlist and failed entry do not choose arbitrary stocks', async (t) => {
  const { p, state, button, choose } = await setup(t, directory + '?q=none');
  await p.getByText(/没有找到匹配/).waitFor();
  assert.equal(await button('清空搜索').count(), 1);
  await button('清空搜索').click();
  await entered(p, detail);
  await p.goto(directory + '?view=watchlist');
  await p.getByText(/自选暂为空/).waitFor();
  assert.equal(await p.getByText('用自选做公式选股').count(), 0);
  state.rows = [];
  await choose('全部股票');
  await p.getByText('暂无股票').waitFor();
  state.fail = true;
  await button('重试').click();
  await p.getByText('股票列表加载失败').waitFor();
  state.fail = false;
  state.rows = all;
  await button('重试').click();
  await entered(p, detail);
});

test('1.4 source, date and browser history bypass intermediate stocks', async (t) => {
  const origin = '/markets/funds?date=' + date + '&page=3';
  const { p, button } = await setup(t, origin);
  await p.getByRole('link', { name: '所有股票' }).click();
  await entered(p, detail + '?date=' + date);
  await p.getByLabel('全部股票 1/7').waitFor();
  await button('下一只').click();
  await p.getByLabel('全部股票 2/7').waitFor();
  await button('下一只').click();
  await p.waitForURL('**/markets/002493?date=' + date);
  await p.goBack();
  await p.waitForURL('**' + origin);
  await p.goForward();
  await p.waitForURL('**/markets/002493?date=' + date);
  await p.getByRole('link', { name: '返回资金流向' }).click();
  await p.waitForURL('**' + origin);
});

test('1.5 direct and old directory states return to a safe origin', async (t) => {
  const { p, search } = await setup(t, detail + '?date=' + date);
  const back = p.locator('.stock-board-back');
  assert.equal(await back.getAttribute('href'), '/markets?date=' + date);
  for (const source of [
    '/markets/stocks?q=002',
    '/markets?q=x',
    '//example.org',
    '/markets/sectors/%2e%2e',
  ]) {
    await p.evaluate((source) => {
      history.pushState({ idx: 1, key: source, usr: { stockQuoteReturn: source } }, '', '/markets/002493');
      dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
    }, source);
    await p.waitForFunction(
      () => document.querySelector('.stock-board-back')?.getAttribute('href') === '/markets',
    );
    if (source.includes('stocks')) assert.equal(await search.inputValue(), '002');
  }
});

test('2.1 list stars are independent from the quote and preserve page', async (t) => {
  const { p, button, side } = await setup(t, detail, {
    rows: [...all, ...Array.from({ length: 20 }, (_, i) => stock(String(300001 + i), '股' + i))],
  });
  await side.locator('.stock-links li').first().waitFor();
  await button('下一页').click();
  await side.locator('button[aria-current]').getByText('2', { exact: true }).waitFor();
  const star = side
    .locator('.stock-links li')
    .first()
    .getByRole('button', { name: /加入自选/ });
  assert.equal(await star.count(), 1);
  await star.click();
  await side
    .locator('.stock-links li')
    .first()
    .getByRole('button', { name: /移出自选/ })
    .click();
  assert.equal(await side.locator('button[aria-current]').innerText(), '2');
  assert.equal(await p.locator('h1').innerText(), '东百集团');
});

test('2.2 single code, market, long metadata and separate keyboard controls', async (t) => {
  const { side } = await setup(t, detail);
  const u = side.locator('.stock-links li').filter({ hasText: '600466' });
  const text = await u.innerText();
  assert.equal(text.match(/600466/g).length, 1);
  assert.doesNotMatch(text, /·/);
  const first = side.locator('.stock-links li').first();
  assert.match(await first.innerText(), /上交所 · 百货零售/);
  const star = first.getByRole('button', { name: /加入自选/ });
  const box = await star.boundingBox();
  assert.ok(box.width >= 44 && box.height >= 44);
  await star.press('Space');
  assert.equal(await first.getByRole('button', { name: /移出自选/ }).getAttribute('aria-pressed'), 'true');
  const info = side.getByRole('button', { name: /完整信息.*600666/ });
  await info.press('Enter');
  const pop = side.page().locator('.ant-popover:visible');
  assert.match(await pop.innerText(), /行业分类示例/);
  await side.page().keyboard.press('Escape');
  await pop.waitFor({ state: 'hidden' });
  assert.ok(await info.evaluate((el) => el === document.activeElement));
});

for (const signedIn of [false, true])
  test('2.3 full watchlist pool remains available with a zero-result filter ' + signedIn, async (t) => {
    const { p, side, search } = await setup(
      t,
      '/markets/stocks?view=watchlist',
      signedIn ? { auth: user, account: [east, ying, wan] } : { guest: [east, ying, wan] },
    );
    await p.locator('.stock-links a').first().waitFor();
    const action = side.getByRole('link', { name: '用自选做公式选股' });
    assert.equal(await action.count(), 1);
    await search.fill('无此股');
    await side.getByText(/没有找到匹配/).waitFor();
    assert.match(await side.innerText(), signedIn ? /当前账号/ : /当前浏览器/);
    const path = '/formulas/screener?pool=' + (signedIn ? 'watchlist' : 'guest-watchlist');
    assert.equal(await action.getAttribute('href'), path);
    await action.click();
    if (!signedIn) {
      // Formula screening requires sign-in. Verify the return destination and the imported local pool.
      await p.waitForURL((url) => url.pathname === '/login');
      assert.equal(new URL(p.url()).searchParams.get('next'), path);
      await p.route('**/api/v1/users/login', (route) =>
        route.fulfill({
          json: { code: 0, data: { user_id: 12, access_token: 'fixture', refresh_token: 'fixture' } },
        }),
      );
      await p.getByLabel('邮箱').fill('guest@example.test');
      await p.getByLabel('密码', { exact: true }).fill('local-fixture');
      await p.locator('form button[type=submit]').click();
    }
    await p.waitForURL('**' + path);
    const pool = p.getByPlaceholder(/也可批量粘贴股票代码/);
    await pool.waitFor();
    assert.equal(await pool.inputValue(), '600693 000620 002654');
  });

test('2.5 phone drawer keeps a complete row and reachable pager at minimal height', async (t) => {
  const { p, side, button } = await setup(t, detail, {
    viewport: { width: 320, height: 248 },
    rows: [long, east, wan],
  });
  await button('股票列表').click();
  await side.locator('.stock-links li').first().waitFor();
  assert.ok(
    await side.evaluate(
      (el) =>
        el.scrollHeight > el.clientHeight &&
        getComputedStyle(el).overflowY === 'auto' &&
        el.querySelector('.stock-sidebar-scroll').clientHeight >= 46,
    ),
  );
  await side.getByText('共 3 页').waitFor();
  await side.locator('.stock-pager').scrollIntoViewIfNeeded();
  assert.ok(
    await side.locator('.stock-pager').evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight + 1),
  );
  await p.setViewportSize({ width: 390, height: 844 });
  const info = side.getByRole('button', { name: /完整信息.*600666/ });
  await info.tap();
  await p.locator('.ant-popover:visible').waitFor();
  await p.keyboard.press('Escape');
  await p.locator('.ant-popover:visible').waitFor({ state: 'hidden' });
  assert.ok(await side.isVisible());
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '股票列表');
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});

const mixed = [
  stock('600232', '沪股', 'SSE'),
  rong,
  wan,
  unknown,
  north,
  ying,
  ...Array.from({ length: 18 }, (_, i) => [
    stock(String(2001 + i).padStart(6, '0'), '深股' + i),
    stock(String(600210 + i), '沪股' + i, 'SSE'),
  ]).flat(),
];
test('4.1 market match is chosen before the drawer opens', async (t) => {
  const { p, state, button } = await setup(t, directory + '?exchange=SZSE&q=002&date=' + date, {
    rows: mixed,
    viewport: { width: 618, height: 665 },
  });
  await entered(p, '/markets/002493?date=' + date);
  await p.getByLabel('深交所 1/20').waitFor();
  assert.equal(await p.locator('.stock-sidebar:visible').count(), 0);
  await button('下一只').click();
  await p.waitForURL('**/markets/002654?date=' + date);
  assert.ok(state.calls.every((q) => q.exchange === 'SZSE' && q.keyword === '002'));
  await p.reload();
  await p.getByLabel('深交所 2/20').waitFor();
  await p.goto(directory + '?view=watchlist&exchange=SZSE');
  await p.getByText(/自选暂为空/).waitFor();
});

test('4.2 one scope menu, no search popup, cross-market stars, current quote stays', async (t) => {
  const { p, search, choose, button, side } = await setup(t, detail, { guest: [east, wan] });
  await side.locator('.stock-links li').first().waitFor();
  const menu = side.getByRole('combobox', { name: '股票范围' });
  assert.equal(await menu.count(), 1);
  await side.locator('.ant-select').click();
  const options = p.locator('.ant-select-item-option-content');
  await options.first().waitFor();
  assert.deepEqual(await options.allInnerTexts(), ['全部股票', '自选 2', '上交所', '深交所', '北交所']);
  await p.keyboard.press('PageDown');
  await p.keyboard.press('Escape');
  await search.fill('002');
  await choose('北交所');
  assert.equal(await search.inputValue(), '');
  await p.getByText(/不在名单/).waitFor();
  assert.ok(await button('下一只').isDisabled());
  await side.getByRole('button', { name: /加入自选.*示例北股/ }).click();
  await choose('自选 3');
  await side.getByText('万润科技').waitFor();
  assert.deepEqual(await side.locator('li small').allTextContents(), ['600693', '002654', '920001']);
  await choose('深交所');
  await search.fill('002');
  await search.press('Enter');
  await p.getByLabel('深交所 0/2').waitFor();
  assert.equal(await p.locator('[role=listbox]:visible').count(), 0);
  assert.equal(new URL(p.url()).pathname, detail);
  await side.locator('li a').first().press('Enter');
  await p.waitForURL('**/markets/002493');
});

async function crossPage(t, live) {
  const { p, state, side, button } = await setup(t, directory + '?exchange=SZSE&q=002', {
    rows: mixed,
    live,
  });
  await p.locator('.stock-links a').first().waitFor();
  assert.equal(new URL(p.url()).pathname, '/markets/002493');
  await p.addStyleTag({ content: '.stock-sidebar-scroll {flex:0 0 414px!important}' });
  await p.waitForFunction(() => document.querySelectorAll('.stock-links li').length === 9);
  await side.locator('li a').last().click();
  await p.getByLabel('深交所 9/20').waitFor();
  assert.equal(new URL(p.url()).pathname, '/markets/002007');
  await button('下一页').click();
  await side.getByText('002008').waitFor();
  assert.equal(new URL(p.url()).pathname, '/markets/002007');
  await button('下一只').click();
  await p.waitForURL('**/markets/002008');
  await button('上一只').click();
  await p.waitForURL('**/markets/002007');
  await button('3').click();
  await side.getByText('002018').waitFor();
  assert.equal(await side.locator('.stock-links li').count(), 2);
  assert.ok(state.calls.every((q) => q.exchange === 'SZSE' && q.keyword === '002'));
}
test('4.3 9-10-9 across filtered pages', (t) => crossPage(t));
if (process.env.SIDEBAR_ORIGIN)
  test('4.3 real Gateway, Market and database', (t) => crossPage(t, process.env.SIDEBAR_ORIGIN));

test('4.4 distinguish confirmed empty, invalid and unavailable without broadening scope', async (t) => {
  const { p, state, button, choose } = await setup(t, directory + '?exchange=BSE', {
    rows: [east],
    unconfirmed: true,
  });
  await p.locator('.stock-links a,.stock-entry-result').first().waitFor();
  assert.equal(await p.getByText('股票列表加载失败').count(), 1);
  state.unconfirmed = false;
  await button('重试').click();
  await p.getByText('北交所暂无股票').waitFor();
  assert.ok(state.calls.every((q) => q.exchange === 'BSE'));
  for (const value of ['', 'abc', 'BSE&exchange=SSE']) {
    const count = state.calls.length;
    await p.goto(directory + '?exchange=' + value);
    await p.getByText(/股票范围无效/).waitFor();
    assert.equal(state.calls.length, count);
  }
  await choose('上交所');
  await entered(p, detail);
  state.fail = true;
  await choose('深交所');
  await p.getByText('股票列表加载失败').waitFor();
  state.fail = false;
  await p.locator('.stock-sidebar').getByRole('button', { name: '重试', exact: true }).click();
  await p.getByText('深交所暂无股票').waitFor();
  assert.equal(new URL(p.url()).pathname, detail);
});

for (const signedIn of [false, true])
  test('2.3 full watchlist pool on an unmatched entry ' + signedIn, async (t) => {
    const { p } = await setup(
      t,
      directory + '?view=watchlist&q=无匹配',
      signedIn ? { auth: user, account: [east, wan] } : { guest: [east, wan] },
    );
    await p.getByText(/没有找到匹配/).waitFor();
    assert.equal(await p.getByRole('link', { name: '用自选做公式选股' }).count(), 1);
    assert.equal(
      await p.getByRole('link', { name: '用自选做公式选股' }).getAttribute('href'),
      '/formulas/screener?pool=' + (signedIn ? 'watchlist' : 'guest-watchlist'),
    );
    assert.equal(await p.locator('.stock-quote').count(), 0);
  });
test('1.4 watchlist monitor to all stocks, retaining explicit date and monitor origin', async (t) => {
  const path = '/markets/watchlist?date=' + date;
  const { p } = await setup(t, path);
  await p.getByRole('link', { name: '浏览股票并添加自选' }).click();
  await entered(p, detail + '?date=' + date);
  await p.getByLabel('全部股票 1/7').waitFor();
  const back = p.locator('.stock-board-back');
  assert.equal(await back.getAttribute('href'), path);
  await back.click();
  await p.waitForURL('**' + path);
});

test('4.2 escape dismisses only the active menu, unknown exchanges stay in watchlist', async (t) => {
  const { p, side, choose, button } = await setup(t, detail, {
    viewport: { width: 618, height: 665 },
    guest: [east, unknown],
  });
  await button('股票列表').click();
  await side.locator('.ant-select').click();
  await p.locator('.ant-select-item-option-content').first().waitFor();
  await p.keyboard.press('Escape');
  await p.locator('.ant-select-dropdown:visible').waitFor({ state: 'hidden' });
  assert.ok(await side.isVisible());
  await choose('自选 2');
  await side.getByText('600466').waitFor();
  for (const label of ['上交所', '深交所', '北交所']) {
    await choose(label);
    await p.locator('.quote-stepper small').getByText(label).waitFor();
    await side.locator('.stock-links li').first().waitFor();
    assert.equal(await side.getByText('600466').count(), 0);
  }
  await p.keyboard.press('Escape');
  await side.waitFor({ state: 'hidden' });
  await button('股票列表').click();
  await side.getByText('示例北股').waitFor();
  assert.equal(new URL(p.url()).pathname, detail);
});

test('1.3 unavailable and malformed first matches never silently choose another stock', async (t) => {
  const { p, state, button } = await setup(t, directory, { rows: [stock('BAD', '坏代码'), east] });
  await p.getByText('股票列表加载失败').waitFor();
  assert.equal(await p.locator('.stock-quote').count(), 0);
  state.rows = all;
  state.failBars = true;
  await button('重试').click();
  await entered(p, detail);
  await p.getByText(/行情加载失败/).waitFor();
  state.failBars = false;
  await p
    .locator('.stock-quote')
    .getByRole('button', { name: /重\s*试/ })
    .click();
  await p.locator('.ql-pane').first().waitFor();
  assert.equal(new URL(p.url()).pathname, detail);
});

test('4.1 alternate stock directory spelling preserves scope and word', async (t) => {
  const { p, state } = await setup(t, directory + '/?exchange=SZSE&q=002', { rows: mixed });
  await entered(p, '/markets/002493');
  assert.equal(state.calls[0].exchange, 'SZSE');
  assert.equal(state.calls[0].keyword, '002');
});
test('1.5 returning to a sector keeps the subsequent funds return', async (t) => {
  const { p } = await setup(t, detail);
  await p.route('**/api/v1/markets/sectors/BK1*', (r) =>
    r.fulfill({
      json: {
        code: 0,
        data: {
          date,
          history: [],
          members: [{ code: '600693.SH', name: '东百集团', close: 10, pct_chg: 1, amount: 2000 }],
        },
      },
    }),
  );
  await p.evaluate(() => {
    history.pushState(
      { idx: 1, key: 'sector', usr: { sectorReturn: '/markets/funds?page=2' } },
      '',
      '/markets/sectors/BK1',
    );
    dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
  });
  await p.getByRole('link', { name: '返回资金流向' }).waitFor();
  await p.locator('a.market-instrument').first().click();
  await p.locator('a.stock-board-back').click();
  await p.waitForURL('**/markets/sectors/BK1');
  assert.equal(await p.evaluate(() => history.state.usr?.sectorReturn), '/markets/funds?page=2');
});
test('2.1 late custom monitor read must not renew a new identity', async (t) => {
  const { p } = await setup(t, '/markets/watchlist', { auth: user, account: [east] });
  const pending = Promise.withResolvers();
  const retried = [];
  await p.route('**/api/v1/users/token/refresh', async (r) => {
    retried.push(r.request().postDataJSON().refresh_token);
    return r.fulfill({ status: 401, json: { code: 401 } });
  });
  await p.route('**/api/v1/watchlist?*horizon=20', async (r) => {
    if (r.request().headers().authorization !== 'Bearer fixture')
      return r.fulfill({ json: { code: 0, data: { items: [east] } } });
    await pending.promise;
    return r.fulfill({ status: 401, json: { code: 401 } });
  });
  await p.locator('#watch-horizon').fill('20');
  const read = p.waitForRequest('**/api/v1/watchlist?*horizon=20');
  await p.locator('#watch-horizon').press('Enter');
  await read;
  const switched = p.waitForRequest(
    (req) => req.url().includes('/watchlist?') && req.headers().authorization === 'Bearer fixture2',
  );
  await p.evaluate(async () =>
    (await import('/src/store/auth.ts')).useTokenStore.getState().login({
      user_id: 13,
      access_token: 'fixture2',
      refresh_token: 'fixture2',
    }),
  );
  await switched;
  pending.resolve();
  await p.waitForLoadState('networkidle');
  assert.deepEqual(retried, []);
});

test('2.4 a failed watchlist refresh preserves confirmed rows and count, retry reads the original write', async (t) => {
  const { p, side, choose, button, state } = await setup(t, detail, { auth: user, account: [ying, wan] });
  await side.locator('.stock-links li').first().waitFor();
  await choose('自选 2');
  await side.getByText('盈新发展').waitFor();
  const gate = Promise.withResolvers();
  state.waitAccount = gate.promise;
  const read = p.waitForRequest((r) => r.method() === 'GET' && new URL(r.url()).pathname.endsWith('/watchlist'));
  await button('加入自选').click();
  await read;
  try {
    await side.getByText('正在更新，当前显示上次数据…').waitFor();
    assert.deepEqual(await side.locator('.stock-links small').allTextContents(), ['000620', '002654']);
  } finally {
    gate.resolve();
  }
  await side.getByText('更新失败，当前显示上次数据').waitFor();
  assert.deepEqual(await side.locator('.stock-links small').allTextContents(), ['000620', '002654']);
  assert.equal(await side.locator('.ant-select').innerText(), '自选 2');
  assert.equal(new URL(p.url()).pathname, detail);
  state.failAccount = false;
  await side.getByRole('button', { name: /^重\s*试$/ }).click();
  await side.getByText('东百集团').waitFor();
  assert.deepEqual(await side.locator('.stock-links small').allTextContents(), [
    '000620',
    '002654',
    '600693',
  ]);
  assert.equal(await p.locator('h1').innerText(), '东百集团');
});

test('2.4 an empty account never reports empty while refreshing or after a failed refresh', async (t) => {
  const { p, side, choose, button, state } = await setup(t, detail, { auth: user, account: [] });
  await side.locator('.stock-links li').first().waitFor();
  await choose('自选 0');
  const empty = side.getByText(/自选暂为空/);
  await empty.waitFor();
  const gate = Promise.withResolvers();
  state.waitAccount = gate.promise;
  const read = p.waitForRequest((r) => r.method() === 'GET' && new URL(r.url()).pathname.endsWith('/watchlist'));
  await button('加入自选').click();
  await read;
  try {
    await side.locator('.ant-skeleton').waitFor();
    assert.equal(await empty.count(), 0);
  } finally {
    gate.resolve();
  }
  await side.getByText('自选加载失败').waitFor();
  assert.equal(await empty.count(), 0);
  state.failAccount = false;
  await side.getByRole('button', { name: '重试', exact: true }).click();
  await side.getByText('东百集团').waitFor();
  assert.equal(new URL(p.url()).pathname, detail);
});
