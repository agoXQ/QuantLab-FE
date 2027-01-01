import assert from 'node:assert/strict';
import { check } from './research-fixture.browser.mjs';

// Run with VITE_FORWARD_ENABLED=true so the rankings toolbar includes the arena link.
const widths = [977, 901, 900, 768, 767, 390, 360, 1280, 1440, 1600, 1920];
const exact = (root, text) => root.getByText(text, { exact: true });
const card = (p, title) => p.locator('.ant-card').filter({
  has: exact(p.locator('.ant-card-head'), title),
});

async function resize(p, width) {
  await p.setViewportSize({ width, height: width === 977 ? 665 : 900 });
  await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

async function contained(p) {
  const overflow = await p.locator('main').evaluate(m =>
    Math.max(m.scrollWidth - m.clientWidth, document.documentElement.scrollWidth - innerWidth));
  assert.ok(overflow <= 1, 'page overflow ' + overflow + ' at ' + p.viewportSize().width);
}

async function pair(p, left, right) {
  const [a, b] = await Promise.all([left.boundingBox(), right.boundingBox()]);
  const label = p.url() + ' at ' + p.viewportSize().width;
  if (p.viewportSize().width >= 768) {
    assert.ok(a.x + a.width < b.x && Math.abs(a.y - b.y) <= 1, label + ' top/gap');
    const delta = a.y + a.height - b.y - b.height;
    assert.ok(Math.abs(delta) <= 1, label + ' bottom delta ' + delta);
  } else {
    assert.ok(a.y + a.height < b.y, label + ' vertical gap');
    assert.ok(Math.abs(a.x - b.x) <= 1 && Math.abs(a.width - b.width) <= 1, label + ' stacked edges');
  }
}

async function fixture(p, state) {
  const strategy = { id: 7, title: '缩量减亏 · ' + '长策略名称'.repeat(4), author_id: 71,
    current_version_id: 12, category: '选股', favorite_count: 0, fork_count: 1, view_count: 24 };
  state.strategy = strategy;
  state.versions = [{ id: 12, strategy_id: 7, version_no: 'v1' }];
  const feed = { rank: 4, hot: 6 };
  const send = (route, items) => items === null
    ? route.fulfill({ status: 503, json: { message: 'unavailable' } })
    : route.fulfill({ json: { code: 0, data: { items } } });
  await p.route('**/api/v1/strategies?*', route => {
    if (!new URL(route.request().url()).searchParams.has('sort')) return send(route, [strategy]);
    return send(route, feed.hot === null ? null :
      Array.from({ length: feed.hot }, (_, i) => ({ ...strategy, id: i + 7 })));
  });
  await p.route('**/api/v1/rankings?*', async route => {
    await feed.delay;
    return send(route, feed.rank === null ? null :
      Array.from({ length: feed.rank }, (_, i) => ({ rank: i + 1, strategy_id: i + 7,
        strategy_name: strategy.title + i, author_name: '研究员', total_return: 0.3 - i / 20, rank_change: 0 })));
  });
  return feed;
}

const recommendations = p => pair(p, card(p, '策略排行榜'), card(p, '热门策略'));

check('recommendation-heights', async ({ p, state, see }) => {
  const feed = await fixture(p, state);
  await resize(p, 977);
  await p.goto('/workspace');
  await p.locator('.ant-table-row').nth(3).waitFor();
  await p.locator('.study-recommendation').nth(5).waitFor();
  await recommendations(p);
  feed.rank = 10;
  feed.hot = 1;
  await p.reload();
  await p.locator('.ant-table-row').nth(9).waitFor();
  await recommendations(p);
  const pending = Promise.withResolvers();
  feed.delay = pending.promise;
  feed.rank = 0;
  await exact(p, '近1年').click();
  await card(p, '策略排行榜').locator('.ant-skeleton').waitFor();
  await recommendations(p);
  pending.resolve();
  await see('暂无排行数据');
  await recommendations(p);
  feed.rank = null;
  await exact(p, '近3月').click();
  await see('排行榜加载失败');
  await recommendations(p);
  feed.rank = 1;
  await card(p, '策略排行榜').getByRole('button', { name: /重\s*试/ }).click();
  await p.locator('.ant-table-row').first().waitFor();
  feed.rank = feed.hot = null;
  await p.reload();
  await see('社区推荐暂时不可用');
  feed.rank = feed.hot = 1;
  await exact(p, '重试推荐').click();
  await p.locator('.study-recommendation').waitFor();
  await p.locator('.ant-table-row').waitFor();
  await recommendations(p);
});

check('ranking-scroll', async ({ p, state }) => {
  await fixture(p, state);
  await p.goto('/workspace');
  const panel = card(p, '策略排行榜');
  await p.locator('.ant-table-row').nth(3).waitFor();
  await exact(panel, '近1年').click();
  await p.locator('.ant-table-row').nth(3).waitFor();
  for (const width of widths) {
    await resize(p, width);
    const overflow = await panel.evaluate(c => c.scrollWidth - c.clientWidth);
    assert.ok(overflow <= 1, 'ranking overflow ' + overflow + ' at ' + width);
    await contained(p);
    await recommendations(p);
    const scroll = panel.locator('.ant-table-content');
    await scroll.evaluate(el => { el.scrollLeft = el.scrollWidth; });
    const end = await panel.getByRole('columnheader', { name: '变动' }).boundingBox();
    const box = await panel.boundingBox();
    assert.ok(end.x + end.width <= box.x + box.width + 1);
    await scroll.evaluate(el => { el.scrollLeft = 0; });
    assert.equal(await panel.locator('.ant-segmented-item-selected').innerText(), '近1年');
  }
  await resize(p, 977);
  await p.getByLabel('收起侧栏').click();
  await p.getByLabel('展开侧栏').waitFor();
  await p.evaluate(() => Promise.all(document.getAnimations().filter(a =>
    a instanceof CSSTransition).map(a => a.finished.catch(() => {}))));
  await contained(p);
  await recommendations(p);
  await panel.getByRole('columnheader', { name: /累计收益/ }).click();
  assert.ok((await panel.locator('.ant-table-row').first().innerText()).includes('15.00%'));
  await panel.locator('.ant-table-row a').first().click();
  await p.waitForURL('**/strategies/10');
});

check('paired-forms', async ({ p, state }) => {
  await fixture(p, state);
  for (const [url, left, right] of [
    ['/workspace', '继续研究', '我的回测'],
    ['/formulas/sandbox', '公式输入', '执行参数'],
    ['/formulas/screener', '选股公式', '股票池'],
    ['/strategies/7/backtest', '新建回测', '策略概览'],
  ]) {
    await p.goto(url);
    await exact(p, right).first().waitFor();
    if (url === '/workspace') await exact(p, '回测策略').waitFor();
    for (const width of widths) {
      await resize(p, width);
      await pair(p, card(p, left), card(p, right));
      await contained(p);
    }
  }
  await p.goto('/workspace');
  await exact(p, '回测策略').click();
  await exact(p, '策略概览').waitFor();
  for (const width of [977, 390]) {
    await resize(p, width);
    await pair(p, card(p, '新建回测'), card(p, '策略概览'));
    await exact(p, '开始回测').waitFor();
  }
});

check('ranking-controls', async ({ p, state }) => {
  await fixture(p, state);
  await p.goto('/rankings');
  const toolbar = p.locator('.responsive-toolbar');
  await exact(toolbar, '策略竞技场').waitFor();
  for (const width of widths) {
    await resize(p, width);
    for (const label of ['排行榜', '策略竞技场']) {
      const lines = await exact(toolbar, label).evaluate(el => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getClientRects().length;
      });
      assert.equal(lines, 1, label + ' wraps at ' + width);
    }
    await contained(p);
  }
  await resize(p, 977);
  await exact(toolbar, '夏普').click();
  await p.getByRole('columnheader', { name: '夏普评分' }).waitFor();
  await exact(toolbar, '日榜').click();
  await exact(toolbar, '训练排行').click();
  await exact(toolbar, '活跃度').click();
  await contained(p);
});
