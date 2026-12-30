import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const url = process.env.TEST_URL || 'http://127.0.0.1:5197';
assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
const items = Array.from({ length: 100 }, (_, i) => ({
  id: i + 1,
  name: '策略' + (i + 1),
  kind: 'strategy',
  version_id: i + 11,
  version: '1',
  published: true,
  updated_at: 1700000000,
}));
const jobs = Array.from({ length: 500 }, (_, i) => ({
  id: i + 1,
  status: 'COMPLETED',
  version_id: 11,
  strategy_id: 1,
  formula_profile: 'tdx_daily_v1',
  start_date: '2025-01-01',
  end_date: '2025-12-31',
  initial_capital: 1000,
  benchmark: '沪深300',
}));
const types = [
  'stock_select',
  'buy_rule',
  'sell_rule',
  'ranking_rule',
  'position_rule',
  'rebalance_rule',
  'risk_rule',
];
const formulas = Array.from({ length: 1000 }, (_, i) => ({
  id: i + 1,
  name: '公式' + (i + 1),
  expression: 'CLOSE>10',
  formula_profile: 'tdx_daily_v1',
  rule_type: types[i % 7],
}));
const errors = [];
try {
  const p = await browser.newPage();
  p.setDefaultTimeout(10000);
  p.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 180));
  });
  p.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  let saved,
    posts = 0,
    submitted;
  await p.route('**/api/v1/**', async (route) => {
    const req = route.request(),
      u = new URL(req.url()),
      path = u.pathname.slice(7),
      q = u.searchParams;
    const id = +path.split('/')[2];
    if (req.method() === 'DELETE' && path.startsWith('/formulas/library/')) {
      const i = formulas.findIndex((x) => x.id === Number(path.split('/').pop()));
      assert.ok(i >= 0);
      formulas.splice(i, 1);
      return route.fulfill({ json: { code: 0, data: {} } });
    }
    let data = {
      portfolio: { id: 10, name: '组合测试', items: [], owner_id: 1, draft_version: 1 },
      user: { id: 1 },
      items: [],
      formula_profile: 'tdx_daily_v1',
    };
    if (path === '/research/assets') {
      if (q.get('cursor') === '') {
        return route.fulfill({ status: 400, json: { code: 10001, message: '游标无效' } });
      }
      const all =
        q.get('kind') === 'strategy' ? items : [{ ...items[0], kind: 'portfolio', name: '组合A' }, ...items];
      const start = Number(q.get('cursor')),
        end = start + Number(q.get('limit'));
      data = {
        items: all.slice(start, end),
        total: all.length,
        next_cursor: end < all.length ? String(end) : '',
      };
    } else if (path === '/formulas/library') {
      const all = formulas.filter(
        (f) =>
          (!q.get('rule_type') || q.get('rule_type') === f.rule_type) && f.name.includes(q.get('q') || ''),
      );
      const start = Number(q.get('offset'));
      data = { items: all.slice(start, start + 5), total: all.length };
    } else if (path === '/backtests') {
      if (req.method() === 'POST') {
        posts++;
        submitted = req.postDataJSON();
        return route.fulfill({ json: { code: 0, data: { job_id: 9 } } });
      }
      data = {
        items: jobs.slice(0, 20),
        summaries: jobs.slice(0, 20).map((j) => ({ job_id: j.id, version_id: 11, has_report: true })),
      };
    } else if (path.startsWith('/backtests/'))
      data = {
        job: { ...jobs[id - 1], initial_capital: id === 3 ? 20 : 1000 },
        config: { commission_rate: 0, slippage_rate: 0, tax_rate: 0 },
        report: {
          job_id: id,
          equity_curve: [{ trade_date: '2025-01-01', total_asset: 1000, return_rate: 0 }],
        },
      };
    else if (path === '/portfolios/versions') {
      saved = req.postDataJSON();
      data = { portfolio_id: 10, version: 1 };
    } else if (path.startsWith('/strategies/'))
      data = {
        strategy: { id, title: '策略' + id },
        versions: [{ id: id + 10, version_no: '1' }],
        version: { id: 11, strategy_id: 1, formula_text: 'CLOSE>10' },
      };
    await route.fulfill({ json: { code: 0, data } });
  });
  const visible = (selector) => p.locator(selector).first().waitFor();
  const go = async (path) => {
    await p.goto(url + path);
    await visible('.hub');
  };
  const click = (t) => p.getByText(t, { exact: true }).first().click();
  await go('/strategies');
  await visible('.entry');
  assert.equal(await p.locator('.hubtabs [aria-selected=true]').innerText(), '策略广场');
  await p.addInitScript(() =>
    localStorage.setItem(
      'quantlab-auth',
      JSON.stringify({ state: { accessToken: 'fixture', isAuthenticated: true, userId: 1 }, version: 0 }),
    ),
  );
  for (const width of process.env.QUICK ? [390] : [360, 390, 768, 1366, 1440]) {
    await p.setViewportSize({ width, height: 850 });
    await go('/strategies?tab=square&kind=strategy');
    const entry = p.locator(width <= 900 ? '.mobile-nav' : '.desktop-sidebar')
      .getByText('策略中心', { exact: true });
    assert.ok(await entry.isVisible(), '策略中心 ' + width);
    assert.ok(await entry.evaluate((el) => el.scrollWidth <= el.clientWidth), '入口完整显示 ' + width);
    const switcher = p.getByRole('navigation', { name: '研究模块切换' });
    const link = (name) => switcher.getByRole('link', { name, exact: true });
    assert.equal(await p.locator('.desktop-sidebar, .mobile-nav').getByText('公式库').count(), 0);
    assert.equal(await link('策略研究').getAttribute('aria-current'), 'page');
    await link('公式库').click();
    await visible('.hub .fnav');
    assert.equal(await link('公式库').getAttribute('aria-current'), 'page');
    await link('策略研究').press('Enter');
    await visible('.hub [role=tablist]');
    assert.equal(new URL(p.url()).search, '?tab=square&kind=strategy');
    for (const path of ['/strategies', '/formulas', '/backtests', '/portfolios/new']) {
      await go(path);
      await visible(path.endsWith('new') ? '.box' : '.entry');
      const overflow = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(overflow <= 1, path + ' ' + width + ' overflow ' + overflow);
      assert.ok((await p.locator('.hub .ant-btn-primary').first().boundingBox()).height >= 44);
      if (path === '/strategies' || path === '/formulas') {
        const a = await p.locator('.hub h1').boundingBox(),
          b = await p.locator('.hub .ant-btn-primary').first().boundingBox();
        assert.ok(Math.abs(a.y + a.height / 2 - b.y - b.height / 2) < 4);
      }
      if (path === '/formulas') {
        assert.equal(await p.locator('.hub .entry').count(), 5);
        assert.equal(
          await p
            .locator('.pager')
            .first()
            .innerText()
            .then((s) => s.includes('1 / 200')),
          true,
          '分页总数',
        );
      }
    }
    console.log(width, 'OK');
  }
  await go('/formulas');
  await visible('.entry');
  for (const type of process.env.QUICK
    ? ['排序']
    : ['选股', '排序', '买入', '卖出', '仓位', '调仓', '风险']) {
    await p.locator('.choices button').filter({ hasText: type }).press('Enter');
    console.log(type);
    await p.locator('.choices [aria-pressed=true]').filter({ hasText: type }).waitFor();
    await p.locator('.pager').first().filter({ hasText: '1 /' }).waitFor();
    await p.getByLabel('下一页').last().click();
    await p.locator('.pager').first().filter({ hasText: '2 /' }).waitFor();
    await p.getByLabel('上一页').first().click();
    await p.locator('.pager').first().filter({ hasText: '1 /' }).waitFor();
  }
  await click('全部');
  await p.locator('.search input').fill('公式201');
  await p.getByText('公式201', { exact: false }).first().waitFor();
  await click('用于新策略');
  await visible('.wb-main').catch(async (e) => {
    console.log(p.url(), (await p.locator('body').innerText()).slice(0, 500));
    throw e;
  });
  await go('/backtests');
  await click('选择对比');
  await visible('.entry [aria-pressed=true]');
  await click('选择对比');
  await p.locator('.toolbar .ant-btn-primary:enabled').click();
  await visible('.compare');
  await visible('[aria-label="累计收益率曲线"]');
  await go('/portfolios/new');
  await p.getByLabel('组合名称').fill('组合测试');
  for (let i = 1; i <= 2; i++) {
    const selector = p.locator('.box .ant-select').first();
    await selector.click();
    await selector.locator('[aria-expanded="true"]').waitFor({state:'attached'});
    // Clicking during the opening animation can scroll the virtual option out of the DOM.
    await p.locator('.ant-select-dropdown:visible:not(.ant-slide-up) .ant-select-item-option')
      .getByText('策略' + i + ' · v1', { exact: true }).click();
    await p.locator('.box .member').nth(i-1).waitFor();
    await p.locator('.ant-select-dropdown:visible').waitFor({state:'hidden'});
  }
  await click('下一步');
  await click('等权分配');
  await click('下一步');
  await click('下一步');
  await click('保存版本');
  await p.waitForURL('**/portfolios/10');
  assert.deepEqual(saved.members.map((m) => [m.strategy_id, m.version_id]), [[1, 11], [2, 12]]);
  assert.deepEqual(
    saved.members.map((m) => m.weight_units),
    [500000, 500000],
  );
  assert.equal(posts, 0);
  await go('/strategies');
  await p.locator('.entry .accent:enabled').first().click();
  await visible('#wb-template');
  await p.getByLabel('运行回测').click();
  await p.waitForURL('**/backtests/9');
  assert.equal(submitted.version_id, 11);
  assert.equal(submitted.strategy_id, 1);
  assert.equal(posts, 1);
  await go('/strategies?tab=compare&ids=1,3');
  await visible('.compare');
  assert.equal(await p.locator('[aria-label="累计收益率曲线"]').count(), 0);
  await go('/formulas');
  await click('公式广场');
  await visible('.pager');
  await p.getByLabel('下一页').first().click();
  await p.locator('.pager').last().filter({ hasText: '2 /' }).waitFor();
  await click('我的公式');
  await p.locator('.search input').fill('公式99');
  await p.locator('.pager').first().filter({ hasText: '1 / 3' }).waitFor();
  for (let i = 2; i <= 3; i++) {
    await p.getByLabel('下一页').first().click();
    await p
      .locator('.pager')
      .first()
      .filter({ hasText: i + ' / 3' })
      .waitFor();
  }
  await p.getByLabel('删除公式').first().click();
  await p.locator('.ant-popconfirm .ant-btn-primary').click();
  await p.locator('.pager').first().filter({ hasText: '2 / 2' }).waitFor();
  assert.equal(await p.locator('.entry').count(), 5);
  assert.deepEqual(errors, []);
  console.log('PASS');
} finally {
  await browser.close();
}
