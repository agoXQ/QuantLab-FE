import assert from 'node:assert/strict';
import { check } from './research-fixture.browser.mjs';

// Run against Vite preview to exercise route chunks, e.g.
// QUANTLAB_BROWSER_URL=http://127.0.0.1:5194 node scripts/loading.browser.mjs
// The cold-start screenshot is taken while the entry script still blocks document.fonts.ready.
if (process.env.SHOTS) process.env.PW_TEST_SCREENSHOT_NO_FONTS_READY = '1';
async function hold(p, pattern) {
  const started = Promise.withResolvers();
  const pending = Promise.withResolvers();
  await p.route(pattern, async r => {
    started.resolve();
    await pending.promise;
    await r.fallback();
  }, { times: 1 });
  return {
    requested: () => Promise.race([
      started.promise,
      p.waitForTimeout(5500).then(() => { throw Error(String(pattern)); }),
    ]),
    release: pending.resolve,
  };
}
async function capture(p, name) {
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/' + name + '.png', animations: 'disabled' });
}
const nav = (p, path) => p.locator('.desktop-sidebar').getByText(path === '/strategies' ? '策略中心' : '社区', { exact: true }).click();
const empty = { items: [], total: 0, next_cursor: '', warnings: [] };
const row = { kind: 'strategy', id: 3, name: '刷新样例A', version: '1', version_id: 5, updated_at: 1760000000 };
const assets = '**/api/v1/research/assets?*';
const tick = p => p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

check('welcome', async ({ p }) => {
  await p.addInitScript(() => localStorage.removeItem('quantlab-auth'));
  const pause = await hold(p, /\/assets\/index-[^/]+\.js$/);
  try {
    await p.goto('/welcome', { waitUntil: 'commit' });
    await pause.requested();
    await p.locator('#root').waitFor({ state: 'attached' });
    assert.match(await p.locator('#root').textContent(), /QuantLab.*加载/);
    await capture(p, 'welcome');
  } finally {
    pause.release();
  }
  await p.locator('.public-header').waitFor();
  assert.doesNotMatch(await p.locator('body').innerText(), /QuantLab.*正在加载/);
});

check('navigation', async ({ p }) => {
  await p.goto('/community');
  await p.getByText('发布内容', { exact: true }).waitFor();
  const pause = await hold(p, /\/assets\/StrategyList-[^/]+\.js$/);
  try {
    await nav(p, '/strategies');
    await p.waitForURL('**/strategies');
    await pause.requested();
    await tick(p);
    assert.equal(await p.getByText('发布内容', { exact: true }).isVisible(), false);
    assert.match(await p.locator('.app-content').innerText(), /正在加载.*策略/);
    await capture(p, 'navigation');
  } finally {
    pause.release();
  }
  await p.getByText('暂无匹配的策略').waitFor();
});

check('chunk-retry', async ({ p, calls }) => {
  await p.route(/\/assets\/StrategyList-[^/]+\.js$/, r => r.abort(), { times: 1 });
  const path = '/strategies?tab=mine&q=foo#results';
  await p.goto(path);
  await p.getByText('页面资源加载失败').waitFor();
  await p.getByRole('button', { name: '重新加载' }).click();
  await p.getByText('暂无匹配的策略').waitFor();
  assert.ok(p.url().endsWith(path));
  assert.equal(calls.filter(call => call.method === 'POST').length, 0);
});

for (const cached of [false, true]) {
  check(cached ? 'refresh-failure' : 'empty-return', async ({ p }) => {
    let data = cached ? { ...empty, items: [row], total: 1 } : empty;
    let fail = false;
    await p.route(assets, r => fail
      ? r.fulfill({ status: 503, json: { message: 'unavailable' } })
      : r.fulfill({ json: { code: 0, data } }));
    await p.goto('/strategies?tab=mine');
    await p.getByText(cached ? row.name : '暂无匹配的策略').first().waitFor();
    await nav(p, '/community');
    await p.getByText('发布内容', { exact: true }).waitFor();
    const pause = await hold(p, assets);
    try {
      await p.goBack();
      await pause.requested();
      await tick(p);
      const text = await p.locator('.app-content').innerText();
      assert.doesNotMatch(text, /暂无匹配的策略/);
      assert.match(text, /正在更新|正在加载/);
      if (cached) assert.ok(text.includes(row.name));
      await capture(p, cached ? 'refresh' : 'empty-return');
      fail = cached;
      data = { ...empty, items: [row], total: 1 };
    } finally {
      pause.release();
    }
    if (cached) {
      await p.getByText(/更新失败.*上次数据/).waitFor();
      assert.equal(await p.getByText(row.name).first().isVisible(), true);
      fail = false;
      await p.getByRole('button', { name: /重\s*试/ }).first().click();
      await p.getByText(/更新失败/).waitFor({ state: 'hidden' });
    }
    await p.getByText(row.name).first().waitFor();
  });
}

check('quotes', async ({ p }) => {
  await p.route('**/api/v1/watchlist?*', r => r.fulfill({ json: { code: 0, data: {
    date: '2026-12-29', items: [{ stock_code: '600000', stock_name: '报价样本', status: 'unknown' }],
  } } }));
  const pause = await hold(p, '**/api/v1/markets/quotes?*');
  try {
    await p.goto('/markets/watchlist');
    await pause.requested();
    await tick(p);
    assert.match(await p.locator('.app-content').innerText(), /正在加载.*报价/);
  } finally {
    pause.release();
  }
  await p.getByText('报价样本').first().waitFor();
});

check('etf-date', async ({ p }) => {
  const etfs = /\/api\/v1\/markets\/etfs(?:\?|$)/;
  const stamp = p.getByText('暂无已同步交易日', { exact: true });
  let fail = true;
  await p.route(etfs, r => fail
    ? r.fulfill({ status: 503, json: { message: 'unavailable' } })
    : r.fulfill({ json: { code: 0, data: { items: [], indices: [] } } }));
  const pause = await hold(p, etfs);
  try {
    await p.goto('/markets/etfs');
    await pause.requested();
    await p.getByText('正在加载行情数据…').waitFor();
    assert.equal(await stamp.count(), 0, 'a pending ETF query has no confirmed trading date');
  } finally {
    pause.release();
  }
  await p.getByText('行情数据加载失败').waitFor();
  assert.equal(await stamp.count(), 0, 'an ETF error cannot confirm an empty calendar');
  fail = false;
  await p.getByRole('button', { name: /重\s*试/ }).first().click();
  await stamp.waitFor();
  await p.getByText('暂无符合条件的 ETF').waitFor();
});

check('turnover', async ({ p }) => {
  const pause = await hold(p, '**/api/v1/markets/turnover?*');
  try {
    await p.goto('/markets?ranking=turnover');
    await pause.requested();
    await tick(p);
    assert.doesNotMatch(await p.locator('.app-content').innerText(), /暂无已同步交易日/);
    await p.locator('.market-turnover .ant-skeleton').waitFor();
  } finally {
    pause.release();
  }
  await p.getByText('暂无已同步交易日').first().waitFor();
});

check('leave-cancel', async ({ p, btn }) => {
  await p.addInitScript(() => { indexedDB.open = () => { throw Error('disabled'); }; });
  await p.goto('/strategies/new');
  const name = p.getByLabel('策略名称').first();
  await name.fill('等待确认');
  await nav(p, '/community');
  await btn('继续编辑').click();
  await tick(p);
  assert.ok(p.url().endsWith('/strategies/new'));
  assert.equal(await name.inputValue(), '等待确认');
  assert.doesNotMatch(await p.locator('.app-content').innerText(), /正在加载社区/);
});

check('stock-day-failure', async ({ p }) => {
  await p.route('**/api/v1/markets/bars?*', r =>
    r.fulfill({ status: 503, json: { message: 'unavailable' } }));
  await p.goto('/markets/600693');
  await p.locator('.quote-error').waitFor();
  await p.getByRole('button', { name: '分时', exact: true }).first().click();
  await p.locator('.stock-quote-chart > p[role="alert"]:not(.stock-quote-note)').filter({ hasText: /重\s*试/ }).waitFor();
  assert.doesNotMatch(await p.locator('.stock-quote-chart').innerText(), /暂无可用交易日/);
});

for (const view of ['strategies', 'watchlist']) {
  check('account-' + view, async ({ p }) => {
    const strategy = view === 'strategies';
    const url = strategy ? '/strategies?tab=mine' : '/markets/watchlist';
    const pattern = strategy ? assets : '**/api/v1/watchlist?*';
    const oldName = '旧账户私有', newName = '新账户数据';
    await p.route(pattern, r => {
      const name = r.request().headers().authorization === 'Bearer fixture' ? oldName : newName;
      const item = strategy ? { ...row, name } : { stock_code: '600693', stock_name: name };
      return r.fulfill({ json: { code: 0, data: { ...empty, items: [item], total: 1 } } });
    });
    const pause = await hold(p, pattern);
    try {
      await p.goto(url);
      await pause.requested();
      // Simulate the storage event delivered to this tab after a second tab signs in.
      await p.evaluate(() => {
        const key = 'quantlab-auth';
        const newValue = JSON.stringify({ version: 0, state: { userId: 72, isAuthenticated: true, accessToken: 'next' } });
        localStorage.setItem(key, newValue);
        window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
      });
      await p.getByText(newName).first().waitFor();
    } finally {
      pause.release();
    }
    await tick(p);
    const content = await p.locator('.app-content').innerText();
    assert.ok(content.includes(newName) && !content.includes(oldName));
  });
}

check('late-mine', async ({ p }) => {
  const square = { ...row, id: 9, name: '广场示例B' };
  await p.route(assets, r => {
    const mine = new URL(r.request().url()).searchParams.get('scope') === 'mine';
    return r.fulfill({ json: { code: 0, data: { ...empty, items: [mine ? row : square], total: 1 } } });
  });
  const pause = await hold(p, assets);
  const mineFinished = p.waitForResponse(r => r.url().includes('/research/assets?') && r.url().includes('scope=mine'));
  try {
    await p.goto('/strategies?tab=mine');
    await pause.requested();
    await p.getByRole('tab', { name: '策略广场' }).click();
    await p.getByText(square.name).first().waitFor();
  } finally {
    pause.release();
  }
  await mineFinished;
  await tick(p);
  assert.equal(await p.getByRole('tab', { selected: true }).innerText(), '策略广场');
  assert.equal(await p.getByText(row.name).count(), 0);
  assert.ok(await p.getByText(square.name).first().isVisible());
});

check('first-failure', async ({ p }) => {
  const queries = [];
  await p.route(assets, r => {
    queries.push(new URL(r.request().url()).search);
    if (queries.length === 1) return r.fulfill({ status: 503, json: { message: 'unavailable' } });
    return r.fulfill({ json: { code: 0, data: { ...empty, items: [row], total: 1 } } });
  });
  await p.goto('/strategies?tab=mine&kind=strategy&q=A');
  await p.getByText('列表加载失败').waitFor();
  assert.equal(await p.getByText('暂无匹配的策略').count(), 0);
  await p.getByRole('button', { name: /重\s*试/ }).first().click();
  await p.getByText(row.name).first().waitFor();
  assert.equal(queries.length, 2);
  assert.equal(queries[0], queries[1]);
  assert.match(queries[1], /kind=strategy/);
}, true);
