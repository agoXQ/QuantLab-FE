import assert from 'node:assert/strict';
import { check, tdx } from './research-fixture.browser.mjs';

const ok = (r, data) => r.fulfill({ json: { code: 0, data } });
const failure = (r, status = 403) => r.fulfill({ status, json: { code: 1, message: '权限变化' } });
const select = (p, v) => p.getByRole('button', { name: '切换到 v' + v, exact: true });
const plan = {
  version: 2,
  entry_mode: 'signal',
  exit_mode: 'staged',
  buy_steps: [{ ratio: 0.6 }, { ratio: 0.4, expression: 'ADD_A' }],
  trim_steps: [{ ratio: 0.3, expression: 'TRIM_A' }],
  max_positions: 5,
  position_mode: 'equal',
  rebalance: 'rotate',
  period: 'weekly',
};
const version = (n) => ({
  id: 12 * n,
  strategy_id: 7,
  version_no: 'v' + n,
  created_at: 1798300800 + n,
  formula_profile: tdx,
  formula_text: 'CLOSE > OPEN AND VOL > ' + n,
  can_view_formula: true,
  can_execute_strategy: true,
  ...(n > 1
    ? {
        buy_rule: 'BUY_' + n,
        sell_rule: 'SELL_' + n,
        risk_rule: 'RISK_' + n,
        ranking_rule: 'CLOSE/REF(CLOSE,20)',
        trading_plan: n === 3 ? plan : { ...plan, buy_steps: [{ ratio: 1 }] },
      }
    : {}),
});
const job = (id, n = 1) => ({
  id,
  version_id: 12 * n,
  strategy_id: 7,
  user_id: 71,
  start_date: '2025-01-02',
  end_date: '2026-12-18',
  status: 'COMPLETED',
  finished_at: 1000 + id,
});
const report = (j, value) => ({
  job_id: j.id,
  strategy_id: 7,
  version_id: j.version_id,
  finished_at: j.finished_at,
  status: j.status,
  has_report: true,
  total_return: value,
  max_drawdown: 0.16,
  sharpe_ratio: 1.2,
  spark: [1, 2, 1.6, 2.5],
});
async function fixture({ p, state }) {
  state.versions = [3, 2, 1].map(version);
  state.strategy = { current_version_id: 36, visibility: 2, status: 2, description: '研究笔记' };
  const asset = {
    id: 7,
    name: '测试策略',
    kind: 'strategy',
    version_id: 36,
    version: 'v3',
    published: true,
    summary: report(job(13, 3), 0.27),
  };
  const items = [
    asset,
    { ...asset, id: 8, name: '第二张策略', version_id: 48, version: 'v4', summary: undefined },
    { ...asset, id: 9, name: '未保存', version_id: 0, summary: undefined },
  ];
  await p.route('**/api/v1/research/assets?*', (r) => ok(r, { items, total: items.length, warnings: [] }));
  await p.route('**/api/v1/strategies/8/versions', (r) =>
    ok(r, { items: [{ ...version(4), strategy_id: 8 }] }),
  );
  await p.route('**/api/v1/strategies/versions/*', (r) =>
    ok(r, { version: state.versions.find((v) => v.id === +r.request().url().split('/').pop()) }),
  );
  const runs = [job(13, 3), job(12, 2), job(11)];
  await p.route('**/api/v1/backtests?*', (r) => {
    const q = new URL(r.request().url()).searchParams;
    const items = runs.filter((j) => !q.has('version_id') || +q.get('version_id') === j.version_id);
    return ok(r, { items, summaries: items.map((j) => report(j, j.id / 100)) });
  });
  return items;
}
async function list(ctx) {
  await fixture(ctx);
  await ctx.p.goto('/strategies');
  await ctx.see('测试策略');
  return ctx.p.locator('article.entry').first();
}
async function choose(card, p, n) {
  await card.getByRole('button', { name: /^(查看|切换)版本$/ }).click();
  await p.getByRole('menuitem', { name: new RegExp('^v' + n + '\\b') }).click();
}
check('1.1', async (ctx) => {
  const { p, calls } = ctx,
    card = await list(ctx);
  assert.equal(calls.filter((x) => x.path.endsWith('/versions')).length, 0);
  assert.equal(await card.getByRole('button', { name: /^(查看|切换)版本$/ }).count(), 1);
  await p.route('**/strategies/7/versions', (r) => failure(r, 500), { times: 1 });
  await card.getByRole('button', { name: /^(查看|切换)版本$/ }).click();
  await p.getByRole('menuitem', { name: /重试/ }).click();
  await p.getByRole('menuitem', { name: /^v2/ }).click();
  await card.getByText('编辑最新版').waitFor();
  const second = p.locator('article.entry').nth(1);
  assert.match(await second.innerText(), /v4/);
  const picker = second.locator('.version-picker button');
  const node = await picker.elementHandle();
  const next = p.locator('article.entry').last();
  const before = await next.boundingBox();
  await picker.click();
  await ctx.see('暂无历史版本');
  assert(await node.evaluate((el) => el.isConnected));
  assert.equal((await next.boundingBox()).y, before.y);
  assert.equal(await picker.locator('.anticon-down').count(), 0);
  await p.keyboard.press('Escape');
  await p.getByText('暂无历史版本').waitFor({ state: 'hidden' });
  assert(await node.evaluate((el) => el === document.activeElement));
  await picker.press('Enter');
  await ctx.see('暂无历史版本');
  await next.locator('h3').click();
  await p.getByText('暂无历史版本').waitFor({ state: 'hidden' });
  assert.equal(await next.locator('.version-picker button').count(), 0);
  assert(await p.locator('article.entry').last().getByRole('button', { name: '回测' }).isDisabled());
});
check('1.2', async (ctx) => {
  const { p } = ctx,
    card = await list(ctx);
  assert.equal(await card.getByRole('button', { name: /^(查看|切换)版本$/ }).count(), 1);
  const urls = [];
  await p.route('**/backtests?*', (r) => {
    const q = new URL(r.request().url()).searchParams;
    urls.push(q);
    const j = job(q.has('cursor') ? 9 : 10, 2);
    return ok(r, {
      items: [j],
      summaries: [report(j, q.has('cursor') ? 0.88 : 0.43)],
      next_cursor: q.has('cursor') ? '' : '10',
    });
  });
  await choose(card, p, 2);
  await card.getByText('43.00%').waitFor();
  assert.equal(urls.length, 2);
  assert(
    urls.every(
      (q) => q.get('version_id') === '24' && q.get('strategy_id') === '7' && q.get('visible_only') === '1',
    ),
  );
  const delay = Promise.withResolvers();
  await p.route(
    '**/backtests?*',
    async (r) => {
      await delay.promise;
      await ok(r, { items: [] });
    },
    { times: 1 },
  );
  try {
    const started = p.waitForRequest('**/backtests?*');
    await choose(card, p, 1);
    await started;
    assert.equal(await card.locator('.summary').count(), 0);
    await choose(card, p, 3);
  } finally {
    delay.resolve();
  }
  await card.getByText('27.00%').waitFor();
});
check('1.3', async (ctx) => {
  const { p, btn } = ctx;
  await fixture(ctx);
  await p.goto('/strategies/7?version_id=24');
  await ctx.see('测试策略');
  assert.equal(await select(p, 2).count(), 1);
  await btn('编辑最新版').waitFor();
  await select(p, 1).focus();
  await p.keyboard.press('Enter');
  await p.waitForURL('**/strategies/7?version_id=12');
  await btn('v2 操作').click();
  assert.match(p.url(), /version_id=12/);
  await p.getByRole('menuitem', { name: '回测' }).click();
  await p.waitForURL('**/strategies/7/backtest?version_id=24');
  for (const q of ['version_id=12&version_id=24', 'version_id=77', 'version_id=-1']) {
    await p.goto('/strategies/7?' + q);
    await ctx.see(/版本不可用/);
    assert.equal(await p.getByText('试算选股').count(), 0);
  }
});
check('2.1', async (ctx) => {
  const { p, btn, calls } = ctx,
    card = await list(ctx);
  assert.equal(await card.getByRole('button', { name: '分享' }).count(), 1);
  await choose(card, p, 2);
  await card.getByText('分享').click();
  await ctx.see(/切回 v3/);
  await p.getByRole('button', { name: /切回 v3/ }).click();
  const title = p.getByPlaceholder('一句话说清楚你要分享什么');
  await title.waitFor();
  assert.match(await title.inputValue(), /测试策略/);
  assert.equal(await p.locator('.ant-modal textarea').inputValue(), '研究笔记');
  await p.locator('.ant-modal-close').last().click();
  await title.waitFor({ state: 'hidden' });
  assert.equal(ctx.count('/community/contents'), 0);
  await p.route('**/community/contents', (r) => ok(r, { content_id: 89 }));
  await card.getByText('分享').click();
  await btn('发布到社区').click();
  await p.waitForURL('**/community/89');
  assert.equal(calls.filter((x) => x.path.endsWith('/publish')).length, 0);
});
check('2.2', async (ctx) => {
  const { p, state, btn } = ctx;
  await fixture(ctx);
  state.strategy.visibility = 1;
  state.strategy.status = 1;
  await p.goto('/strategies/7');
  await ctx.see('测试策略');
  assert.equal(await btn('分享').count(), 1);
  let pubs = 0,
    posts = 0;
  await p.route('**/strategies/7/publish', (r) => {
    pubs++;
    assert.equal(r.request().postDataJSON().version_id, 36);
    state.strategy.visibility = 2;
    state.strategy.status = 2;
    return ok(r, {});
  });
  await p.route('**/community/contents', (r) => {
    posts++;
    return posts === 1 ? failure(r) : r.abort();
  });
  await btn('分享').click();
  await btn('发布到社区').click();
  await btn('确认公开并发布').waitFor();
  await p.locator('.ant-modal-confirm .ant-btn-default').click();
  assert.equal(pubs, 0);
  await btn('发布到社区').click();
  await btn('确认公开并发布').click();
  await ctx.see(/策略已公开/);
  await btn('仅重试发帖').click();
  await ctx.see(/发帖结果待确认/);
  assert.equal(posts, 2);
  assert.equal(pubs, 1);
  assert(await p.locator('.ant-modal .ant-btn-primary').last().isDisabled());
});
check(
  '2.3',
  async (ctx) => {
    const { p } = ctx,
      card = await list(ctx);
    for (const width of [375, 618, 1280]) {
      await p.setViewportSize({ width, height: 665 });
      const buttons = card.locator('.flow button');
      assert.equal(await buttons.count(), 5);
      const heights = await buttons.evaluateAll((bs) =>
        bs.slice(0, 4).map((b) => {
          const s = getComputedStyle(b);
          return s.borderColor === 'rgba(0, 0, 0, 0)' ? 0 : b.offsetHeight;
        }),
      );
      assert(heights.every((h) => h >= 44 && h === heights[0]));
      assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await choose(card, p, 2);
    await card.getByText('12.00%').waitFor();
    await p.locator('.ant-dropdown:visible').waitFor({ state: 'hidden' });
    for (const width of [375, 618, 1280]) {
      await p.setViewportSize({ width, height: 665 });
      assert(await card.getByText('编辑最新版').isVisible());
      assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (process.env.REVIEW_SHOTS && width === 618)
        await p.screenshot({ path: process.env.REVIEW_SHOTS + 'list.png', animations: 'disabled' });
    }
    await p.goto('/strategies?tab=square');
    await ctx.see('测试策略');
    assert.equal(await card.getByRole('button', { name: /查看版本|切换版本|分享/ }).count(), 0);
  },
  true,
);
check('3.1', async (ctx) => {
  const { p } = ctx;
  await fixture(ctx);
  await p.goto('/strategies/7');
  await ctx.see('公式预览');
  assert.equal(await p.locator('[aria-label="公式类别"] button').count(), 7);
  await p.locator('.strategy-preview').getByRole('button', { name: '买入' }).click();
  await ctx.see('60%');
  await ctx.see('ADD_A');
  await p.locator('.strategy-preview').getByRole('button', { name: '卖出' }).click();
  await ctx.see('TRIM_A');
  await ctx.see('SELL_3');
});
check('3.2', async (ctx) => {
  const { p, state } = ctx;
  await fixture(ctx);
  state.versions[2] = { ...version(1), can_view_formula: false, formula_text: 'PRIVATE_RULE' };
  await p.goto('/strategies/7');
  await ctx.see('公式预览');
  assert.equal(await p.locator('.strategy-preview').count(), 1);
  await p.locator('.strategy-preview').getByRole('button', { name: '买入' }).click();
  await select(p, 2).click();
  await ctx.see('BUY_2');
  await select(p, 1).click();
  await ctx.see(/暂无权限/);
  assert.doesNotMatch(await p.locator('body').innerText(), /PRIVATE_RULE|BUY_2|试算选股/);
  await select(p, 3).click();
  await ctx.see('试算选股');
});
check('3.3', async (ctx) => {
  const { p, calls } = ctx;
  await fixture(ctx);
  await p.goto('/strategies/7?signal_batch=2#signal-tracking');
  await ctx.see('公式预览');
  assert.equal(await p.getByText('信号跟踪').count(), 0);
  assert(!calls.some((c) => c.path.includes('/signals')));
});
check('3.4', async (ctx) => {
  const { p, calls, btn } = ctx;
  await fixture(ctx);
  await p.goto('/strategies/7?version_id=24');
  await ctx.see('公式预览');
  assert.doesNotMatch(await p.locator('body').innerText(), /训练胜率|关联训练|训练累计收益/);
  assert(!calls.some((x) => x.path.includes('/trainings/records')));
  await ctx.see('13.00%');
  assert(
    (await p.getByText('版本表现对比').boundingBox()).y < (await p.getByText('公式预览').boundingBox()).y,
  );
  await btn('选股训练').click();
  await p.waitForURL('**/trainings?strategy_id=7&version_id=24');
});
check('layout', async (ctx) => {
  const { p, state } = ctx;
  await fixture(ctx);
  state.strategy.title = '缩量减亏 V04 · 日收益波动至少2%';
  state.versions[0].formula_text =
    'MA(AMOUNT,20)>30000000 AND REF(CLOSE,60)>0\nAND PERCENT_RANK(CLOSE/REF(CLOSE,20))>=0.9\nAND CLOSE>MA(CLOSE,20) AND STD(CLOSE/REF(CLOSE,1)-1,20)>=0.02';
  await p.goto('/strategies/7?version_id=36');
  await ctx.see('13.00%');
  for (const width of [618, 375, 1280]) {
    await p.setViewportSize({ width, height: 665 });
    if (process.env.REVIEW_SHOTS)
      await p.screenshot({ path: process.env.REVIEW_SHOTS + width + '.png', animations: 'disabled' });
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert(await p.locator('.back [aria-label="分享"] svg').isVisible());
    const box = await p.locator('.strategy-preview').boundingBox(),
      records = await p.locator('.records').boundingBox();
    assert(width === 1280 ? box.y === records.y : box.y < records.y);
  }
});
check('directory-limit', async (ctx) => {
  const { p, state } = ctx,
    card = await list(ctx);
  state.versions = Array.from({ length: 50 }, (_, i) => version(50 - i));
  await card.getByRole('button', { name: /^(查看|切换)版本$/ }).click();
  await ctx.see('仅显示最近 50 个版本');
  await p.getByRole('menuitem', { name: /^v50/ }).click();
  await ctx.see('该版本未回测');
  const gate = Promise.withResolvers();
  await p.route('**/strategies/7/versions', async (r) => {
    await gate.promise;
    await ok(r, { items: state.versions });
  });
  await p.goto('/strategies/7?from=list&version_id=12');
  try {
    await ctx.see('正在加载版本');
    assert.equal(await p.locator('.source').count(), 0);
  } finally {
    gate.resolve();
  }

  await select(p, 1).waitFor();
  await p.locator('.comparison .ant-pagination-prev').click();
  await select(p, 4).waitFor();
  assert.match(p.url(), /version_id=12/);
  await ctx.btn('全部版本').click();
  await p.waitForURL('**/strategies/7?from=list');
  await p.locator('.strategy-preview .context').getByText('v3').waitFor();
});
check('report-error', async (ctx) => {
  const { p } = ctx,
    card = await list(ctx);
  await p.route('**/backtests?*', (r) => ok(r, { items: [job(1)], summaries: [] }));
  await p.route('**/backtests?*', (r) => failure(r, 500), { times: 1 });
  await choose(card, p, 1);
  await card.getByText('摘要加载失败，重试').click();
  await ctx.see('暂无报告');
  assert.equal(await card.locator('.summary').count(), 0);
});
check('historical-run', async (ctx) => {
  const { p } = ctx,
    card = await list(ctx);
  await choose(card, p, 1);
  await card.getByText('详情').click();
  await p.waitForURL('**/strategies/7?version_id=12');
  await select(p, 1).waitFor();
  assert.equal(await select(p, 1).getAttribute('aria-pressed'), 'true');
  await p.goto('/strategies');
  await choose(card, p, 1);
  await p.route('**/api/v1/backtests', (r) => ok(r, { job_id: 58 }));
  await card.getByText('回测', { exact: true }).click();
  await ctx.see('测试策略 · v1');
  const sent = p.waitForRequest((r) => r.url().endsWith('/backtests') && r.method() === 'POST');
  await ctx.btn('运行回测').click();
  const body = (await sent).postDataJSON();
  assert.equal(body.strategy_id, 7);
  assert.equal(body.version_id, 12);
});
check('deep-link', async (ctx) => {
  const { p, state } = ctx;
  await fixture(ctx);
  state.versions = [version(3)];
  for (const response of [(r) => failure(r), (r) => ok(r, { version: { ...version(1), strategy_id: 8 } })]) {
    await p.route('**/strategies/versions/12', response, { times: 1 });
    await p.goto('/strategies/7?version_id=12');
    await ctx.see('版本不可用');
    assert(await ctx.btn('选股训练').isDisabled());
    assert.equal(await p.locator('.source').count(), 0);
  }
  await p.route('**/strategies/versions/12', (r) => ok(r, { version: version(1) }));
  await p.route('**/strategies/versions/12', (r) => failure(r, 500), { times: 1 });
  await p.goto('/strategies/7?version_id=12');
  await p.getByText('版本加载失败，重试').click();
  await ctx.see('试算选股');
  assert.equal(await p.getByText('试算选股').getAttribute('href'), '/formulas/sandbox?version_id=12');
  await select(p, 3).click();
  await p.locator('.strategy-preview').getByRole('button', { name: '买入' }).click();
  await select(p, 1).click();
  await ctx.see('哪些股票可以入选？');
  assert.equal(await p.locator('.studio').count(), 1);
  assert.doesNotMatch(await p.locator('.studio').innerText(), /ADD_A/);
});
check('share-conflicts', async (ctx) => {
  const { p, btn, state } = ctx,
    card = await list(ctx);
  await card.getByText('分享').click();
  const title = p.getByPlaceholder('一句话说清楚你要分享什么');
  await title.fill('标题不丢失');
  state.strategy.current_version_id = 24;
  await btn('发布到社区').click();
  await ctx.see('策略版本或可见性已变化');
  assert.equal(await title.inputValue(), '标题不丢失');
  assert.equal(ctx.count('/community/contents'), 0);
  await p.locator('.ant-modal-close').click();
  state.strategy.current_version_id = 36;
  state.strategy.visibility = 1;
  state.strategy.status = 1;
  await card.getByText('分享').click();
  await p.route('**/strategies/7/publish', (r) => failure(r), { times: 1 });
  await btn('发布到社区').click();
  await btn('确认公开并发布').click();
  await ctx.see('公开失败，尚未发帖');
  assert.equal(ctx.count('/community/contents'), 0);
  await p.route('**/strategies/7/publish', (r) => r.abort());
  await btn('发布到社区').click();
  await btn('确认公开并发布').click();
  await ctx.see('公开结果待确认');
  assert.equal(ctx.count('/community/contents'), 0);
  assert(await btn('发布到社区').isDisabled());
});
check('double-submit', async (ctx) => {
  const { p, btn } = ctx,
    card = await list(ctx);
  let posts = 0;
  await p.route('**/community/contents', (r) => {
    posts++;
    return ok(r, {});
  });
  await card.getByText('分享').click();
  await btn('发布到社区').evaluate((b) => {
    b.click();
    b.click();
  });
  await ctx.see('发帖结果待确认');
  assert.equal(posts, 1);
});
check('partial-counts', async (ctx) => {
  const { p } = ctx;
  await fixture(ctx);
  let reads = 0;
  await p.route('**/backtests?*', (r) => {
    reads++;
    return ok(r, {
      items: [job(1), { ...job(2), user_id: 666 }, { ...job(3), status: 'RUNNING' }],
      summaries: [report(job(1), 0.452)],
      next_cursor: '1',
    });
  });
  await p.goto('/strategies/7');
  await ctx.see('仅统计最近 2 条');
  await p.setViewportSize({ width: 375, height: 665 });
  assert(await p.getByText('仅统计最近 2 条').isVisible(), 'keep the partial history warning on mobile');
  assert.equal(reads, 1);
  assert.equal(await p.locator('.strategy-trend').count(), 0);
  await ctx.see('1 / 2');
  assert.doesNotMatch(await p.locator('.comparison').innerText(), /45.20%/);
  assert.equal(await p.locator('.records tbody tr').count(), 2);
});

check('old-version-backtest', async (ctx) => {
  const { p, state } = ctx;
  await fixture(ctx);
  state.versions = [version(3)];
  await p.route('**/strategies/versions/12', (r) => ok(r, { version: version(1) }));
  await p.goto('/strategies/7?version_id=12');
  await ctx.see('试算选股');
  await p.locator('.actions .primary').click();
  await p.waitForURL('**/strategies/7/backtest?version_id=12');
  await p.locator('.ant-select').getByText('v1', { exact: true }).waitFor();
});
check('scroll-and-legacy', async (ctx) => {
  const { p } = ctx;
  await fixture(ctx);
  await p.setViewportSize({ width: 375, height: 440 });
  await p.goto('/strategies/7');
  await ctx.see('试算选股');
  await p.evaluate(() => window.scrollTo(0, 90));
  await select(p, 2).focus();
  await p.keyboard.press('Space');
  await p.waitForURL('**/strategies/7?version_id=24');
  assert(await p.evaluate(() => window.scrollY > 0));
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.goto('/formulas/screener?strategy_id=7&version_id=12');
  await ctx.see('使用策略版本选股');
  await ctx.btn('开始选股').click();
  await ctx.see('样本0');
  // Recreate a pre-retirement in-memory visit in the Vite browser fixture.
  await p.evaluate(async () => {
    const { recall, remember } = await import(
      performance
        .getEntriesByType('resource')
        .find((r) => new URL(r.name).pathname === '/src/features/research/screening/navigation.ts').name
    );
    const visit = recall(71, location.pathname + location.search, undefined, history.state.key || 'default');
    if (!visit) throw Error('missing visit');
    remember({ ...visit, savedBatch: 123 });
  });
  await p.getByRole('link', { name: '查看行情' }).first().click();
  await p.locator('.stock-board-back').click();
  await ctx.see('样本0');
  assert.doesNotMatch(await p.locator('body').innerText(), /跟踪|保存信号/);
  assert(!ctx.calls.some((x) => x.path.includes('/signals')));
});
check('account-change', async (ctx) => {
  const { p, btn } = ctx,
    card = await list(ctx);
  await choose(card, p, 2);
  await card.getByText('12.00%').waitFor();
  await card.getByText('分享').click();
  await p.getByRole('button', { name: /切回 v3/ }).click();
  await btn('发布到社区').waitFor();
  await p.evaluate(async () => {
    const { useTokenStore } = await import(
      performance.getEntriesByType('resource').find((r) => new URL(r.name).pathname === '/src/store/auth.ts')
        .name
    );
    useTokenStore.getState().login({ user_id: 72, access_token: 'other', refresh_token: 'other' });
  });
  await btn('发布到社区').waitFor({ state: 'detached' });
  await card.getByText('27.00%').waitFor();
  await choose(card, p, 2);
  await ctx.see('摘要加载失败');
  assert.equal(await card.locator('.summary').count(), 0);
  assert.equal(ctx.count('/community/contents'), 0);
});
check('no-version-and-retry', async (ctx) => {
  const { p, state } = ctx;
  await fixture(ctx);
  state.versions = [];
  state.strategy.current_version_id = 0;
  await p.goto('/strategies/7');
  await ctx.see('暂无版本');
  assert(await ctx.btn('选股训练').isDisabled());
  state.versions = [{ ...version(1), formula_text: '' }];
  await p.route('**/strategies/7/versions', (r) => failure(r, 500), { times: 1 });
  await p.goto('/strategies/7');
  await p.getByText('版本加载失败，重试').click();
  await ctx.see('此版本暂无公式');
  assert.equal(await p.locator('.source').count(), 0);
});
check('community-sharing', async ({ p }) => {
  const writes = [];
  await p.route('**/api/v1/community/contents', (r) => {
    writes.push(r.request().postDataJSON());
    return ok(r, { content_id: 100 + writes.length });
  });
  const title = p.getByPlaceholder('一句话说清楚你要分享什么');
  const send = p.getByRole('dialog').locator('.ant-modal-footer .ant-btn-primary');
  await p.goto('/community');
  await p.getByText('发布内容', { exact: true }).click();
  await title.fill('我的社区笔记');
  await send.click();
  await p.waitForURL('**/community/101');
  assert.equal(writes[0].content_type, 'post');
  assert.equal(writes[0].title, '我的社区笔记');
  await p.route('**/api/v1/formulas/library**', (r) =>
    ok(r, {
      items: [
        {
          id: 58,
          name: '公开公式',
          expression: 'C>O',
          owner_id: 71,
          rule_type: 'stock_select',
          formula_profile: tdx,
          visibility: 2,
        },
      ],
      total: 1,
    }),
  );
  await p.goto('/formulas');
  await p.getByRole('button', { name: '分享公式' }).first().click();
  await title.waitFor();
  assert.equal(await title.inputValue(), '分享公式：公开公式');
  await send.click();
  await p.getByRole('button', { name: '确认发布', exact: true }).click();
  await p.waitForURL('**/community/102');
  assert.equal(writes[1].content_type, 'formula');
  assert.equal(writes[1].object_id, 58);
});
check('list-state', async (ctx) => {
  const { p } = ctx;
  const items = await fixture(ctx);
  const queries = [];
  await p.route('**/research/assets?*', (r) => {
    const query = new URL(r.request().url()).searchParams;
    queries.push(query);
    return ok(r, {
      items: [items[0], { ...items[0], kind: 'portfolio', name: '同号组合' }],
      total: 22,
      next_cursor: query.get('cursor') === '20' ? '' : '20',
      warnings: [],
    });
  });
  await p.goto('/strategies?tab=mine&q=策略&sort=return&cursor=20');
  await ctx.see('同号组合');
  const cards = p.locator('article.entry');
  const before = p.url();
  await choose(cards.first(), p, 2);
  await ctx.see('12.00%');
  assert.equal(p.url(), before);
  assert.equal(queries.length, 1);
  assert.equal(queries[0].get('cursor'), '20');
  assert.equal(queries[0].get('sort'), 'return');
  assert.equal(queries[0].get('q'), '策略');
  assert.equal(
    await cards
      .last()
      .getByRole('button', { name: /查看版本|切换版本|分享/ })
      .count(),
    0,
  );
  await p.getByText('上一页', { exact: true }).click();
  await p.waitForURL((url) => url.searchParams.get('cursor') === '0');
});
check('verified-share', async (ctx) => {
  const { p, state, btn } = ctx,
    card = await list(ctx);
  state.strategy.status = 1;
  state.strategy.visibility = 1;
  const writes = [];
  await p.route('**/strategies/7/publish', (r) => {
    writes.push('publish');
    state.strategy.status = 2;
    state.strategy.visibility = 2;
    return r.abort();
  });
  await p.route('**/community/contents', (r) => {
    writes.push('post');
    assert.equal(r.request().postDataJSON().object_id, 7);
    return ok(r, { content_id: 299 });
  });
  await card.getByText('分享').click();
  await btn('发布到社区').click();
  await btn('确认公开并发布').click();
  await ctx.see('已核实策略已公开');
  assert.deepEqual(writes, ['publish']);
  await btn('仅重试发帖').click();
  await p.waitForURL('**/community/299');
  assert.deepEqual(writes, ['publish', 'post']);
});
check('compare-report', async (ctx) => {
  const { p } = ctx;
  await fixture(ctx);
  const jobs = [job(25), job(24), job(14, 2), job(16, 3)];
  const summaries = [report(jobs[1], 0.75), report(jobs[2], 0), { ...report(jobs[3], 0.88), version_id: 24 }];
  await p.route('**/backtests?*', (r) => ok(r, { items: jobs, summaries }));
  await p.goto('/strategies/7');
  await ctx.see('2 / 2');
  const rows = p.locator('.versionline:not(.header)');
  assert.match(await rows.nth(1).innerText(), /0\.00%/);
  for (const idx of [0, 2]) assert.doesNotMatch(await rows.nth(idx).innerText(), /%/);
  await ctx.btn('v1 操作').click();
  await p.getByRole('menuitem', { name: '训练', exact: true }).click();
  await p.waitForURL('**/trainings?strategy_id=7&version_id=12');
});

check(
  'picker-lifecycle',
  async (ctx) => {
    const { p } = ctx,
      card = await list(ctx);
    const picker = card.locator('.version-picker button');
    assert.equal(
      await picker.locator('.anticon-down').count(),
      0,
      'no chevron until multiple versions are known',
    );
    const gate = Promise.withResolvers();
    await p.route(
      '**/strategies/7/versions',
      async (r) => {
        await gate.promise;
        await ok(r, { items: ctx.state.versions });
      },
      { times: 1 },
    );
    await picker.tap();
    await ctx.see('加载版本中');
    await picker.tap();
    assert.equal(await picker.getAttribute('aria-expanded'), 'false');
    gate.resolve();
    await picker.locator('.anticon-down').waitFor();
    await p.getByRole('menuitem').first().waitFor({ state: 'hidden' });
    assert.equal(await p.getByRole('menuitem').count(), 0);
    await picker.tap();
    await p.getByRole('menuitem', { name: /^v2/ }).tap();
    await card.getByText('12.00%').waitFor();
    await p.route('**/strategies/7/versions', (r) => ok(r, { items: [version(1)] }), { times: 1 });
    await p.route('**/strategies/7/versions', (r) => ok(r, { items: [] }), { times: 1 });
    await p.reload();
    await picker.tap();
    const returned = p.waitForResponse((r) => r.url().endsWith('/7/versions'));
    await p.getByText('版本不可用，重试').tap();
    await returned;
    await p.getByText('版本不可用，重试').tap();
    await p.getByRole('menuitem', { name: /^v1/ }).waitFor();
  },
  true,
);

check('layout-grid', async (ctx) => {
  const { p, state } = ctx;
  await fixture(ctx);
  state.versions[0].formula_text = Array(13).fill('CLOSE > MA(CLOSE,20)').join(' AND ');
  await p.route('**/backtests?*', (r) => ok(r, { items: [269, 255, 243, 231].map((id) => job(id, 3)) }));
  await p.goto('/strategies/7?version_id=36');
  await ctx.see('#269');
  await p.evaluate(() => document.fonts.ready);
  for (const width of [375, 550, 618, 768, 1280, 1440, 1920]) {
    await p.setViewportSize({ width, height: 665 });
    const deltas = await p.evaluate(() => {
      const el = (s) => document.querySelector(s);
      const box = (s) => el(s).getBoundingClientRect();
      const a = box('.strategy-preview'),
        b = box('.records');
      const pad = (s) => box(s).x + parseFloat(getComputedStyle(el(s)).paddingLeft);
      const offsets = [
        box('.studio .row b').x - a.x - (pad('.records th') - b.x),
        box('.strategy-preview h3').x - a.x - (box('.records h3').x - b.x),
        box('.strategy-preview .context').x - a.x - (box('.records .context').x - b.x),
      ];
      return a.y === b.y
        ? offsets.concat(
            a.bottom - b.bottom,
            box('.strategy-preview .title').bottom - box('.records .title').bottom,
            box('.wb-categories').bottom - box('.records thead').bottom,
          )
        : offsets.concat(a.x - b.x, a.right - b.right);
    });
    assert(
      deltas.every((d) => Math.abs(d) <= 1),
      width + ' alignment: ' + deltas,
    );
    assert.equal(deltas.length, width >= 1280 ? 6 : 5);
    await p.locator('.records tbody tr:last-child a').click({ trial: true });
  }
});

check('layout-stress', async (ctx) => {
  const { p } = ctx;
  await fixture(ctx);
  const items = Array.from({ length: 6 }, (_, i) => job(123456789000 + i, 3));
  await p.route('**/backtests?*', (r) => ok(r, { items, summaries: items.map((j) => report(j, -12.0123)) }));
  await p.setViewportSize({ width: 1440, height: 820 });
  await p.goto('/strategies/7');
  await ctx.see('#123456789000');
  await p.locator('.wb-categories').getByText('买入').click();
  await p.locator('.records .ant-pagination-next').click();
  await ctx.see('#123456789005');
  for (const width of [549, 550, 551, 999, 1000, 1001, 351]) {
    await p.locator('.strategy-detail').evaluate((el, w) => (el.style.width = w + 'px'), width);
    const rec = p.locator('.records');
    assert(await rec.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), 'record overflow at ' + width);
    assert.match(await rec.innerText(), /-1201\.23%/);
    await rec.getByText('#123456789005').waitFor();
    await ctx.see('ADD_A');
    await rec.locator('tbody a').click({ trial: true });
  }
});

check('row-returns', async (ctx) => {
  const { p } = ctx;
  await fixture(ctx);
  const items = [269, 255, 243, 231, 215, 200].map((id) => job(id, 3));
  items[1].status = 'FAILED';
  const summaries = items.map((j, i) => report(j, [0.2788, 0.33, 0, -0.05, 0.1, 0.2][i]));
  summaries[4].version_id = 24;
  let reads = 0;
  await p.route('**/backtests?*', (r) => {
    reads++;
    return ok(r, { items, summaries: [...summaries].reverse() });
  });
  await p.goto('/strategies/7');
  await ctx.see('#269');
  const rows = p.locator('.records tbody tr');
  assert.deepEqual(await rows.locator('.return').allTextContents(), ['27.88%', '—', '0.00%', '-5.00%', '—']);
  await p.locator('.records .ant-pagination-next').click();
  await ctx.see('#200');
  assert.equal(await rows.locator('.return').innerText(), '20.00%');
  assert.equal(await rows.locator('a').getAttribute('href'), '/backtests/200');
  assert.equal(reads, 1);
});

check('trend-view', async (ctx) => {
  const { p } = ctx;
  await p.route('**/backtests/*/report', (r) => failure(r, 503));
  await fixture(ctx);
  await p.goto('/strategies/7');
  await ctx.see('13.00%');
  const trend = p.locator('.strategy-trend');
  assert.equal(await trend.count(), 1, 'desktop trend panel');
  const chart = trend.getByRole('img', { name: /资产走势/ });
  await chart.waitFor();
  assert.match(await trend.innerText(), /#13/);
  assert.match(await trend.innerText(), /采样/);
  assert.equal(await trend.locator('a').getAttribute('href'), '/backtests/13');
  await p.setViewportSize({ width: 618, height: 665 });
  await chart.waitFor({ state: 'hidden' });
  await trend.getByRole('button', { name: /资产走势/ }).press('Space');
  await chart.waitFor();
  assert.equal(new URL(p.url()).search, '');
  await select(p, 2).click();
  await trend.getByText(/#12/).waitFor();
  assert.equal(await trend.locator('a').getAttribute('href'), '/backtests/12');
  await ctx.btn('全部版本').click();
  await trend.getByText(/#13/).waitFor();
});

check('trend-retry', async (ctx) => {
  const { p } = ctx;
  await fixture(ctx);
  let failed = true;
  await p.route('**/backtests?*', (r) => {
    if (!new URL(r.request().url()).searchParams.has('version_id') && failed) return failure(r, 500);
    const j = job(269, 3);
    return ok(r, { items: [j], summaries: [report(j, 0.2788)] });
  });
  await p.goto('/strategies/7?version_id=36');
  await ctx.see('#269');
  const retry = p.locator('.comparison').getByRole('button', { name: /重试/ });
  assert.equal(await retry.count(), 1, 'failed comparison has an independent retry');
  assert.equal(await p.locator('.strategy-trend').count(), 0);
  failed = false;
  await retry.click();
  await p.locator('.strategy-trend').getByText(/#269/).waitFor();
});

check('trend-scope', async (ctx) => {
  const { p } = ctx;
  await fixture(ctx);
  const gate = Promise.withResolvers();
  const tasks = [job(15, 2), job(14, 3), job(13, 1), job(12, 2), job(11, 1), job(10, 2)];
  const requested = Promise.withResolvers();
  await p.route('**/backtests?*', async (r) => {
    const id = Number(new URL(r.request().url()).searchParams.get('version_id'));
    if (id === 12) {
      requested.resolve();
      await gate.promise;
    }
    const items = tasks.filter((j) => !id || id === j.version_id);
    return ok(r, { items, summaries: items.map((j) => report(j, 0.27)) });
  });
  await p.goto('/strategies/7');
  const trend = p.locator('.strategy-trend');
  const target = async (id) => {
    await trend.locator('a[href="/backtests/' + id + '"]').waitFor();
    await trend.getByText(new RegExp('#' + id)).waitFor();
  };
  await target(14);
  await select(p, 1).click();
  await requested.promise;
  await target(13);
  await select(p, 2).click();
  await target(15);
  gate.resolve();
  await ctx.btn('全部版本').click();
  await target(14);
  await p.locator('.records .ant-pagination-next').click();
  await ctx.see('#10');
  await target(14);
  assert.equal(await p.locator('.records .trend-source').count(), 0);
  const reads = ctx.calls.filter((c) => c.path.endsWith('/report'));
  assert(reads.length > 0 && reads.length <= 4);
  assert(reads.every((c) => /^\/backtests\/(13|14|15)\/report$/.test(c.path)));
});

check('trend-denied', async (ctx) => {
  const { p } = ctx;
  await fixture(ctx);
  await p.route('**/backtests?*', (r) => {
    if (new URL(r.request().url()).searchParams.has('version_id')) return failure(r, 403);
    const j = job(269, 3);
    return ok(r, { items: [j], summaries: [report(j, 0.2788)] });
  });
  await p.goto('/strategies/7?version_id=36');
  await p
    .locator('.records')
    .getByText(/加载失败/)
    .waitFor();
  assert.equal(await p.locator('.strategy-trend').count(), 0, 'revoked access must not retain chart');
  assert.doesNotMatch(await p.locator('.comparison').innerText(), /27\.88%/);
});

check('trend-user', async (ctx) => {
  const { p } = ctx;
  await fixture(ctx);
  let reads = 0;
  p.on('request', (req) => {
    if (new URL(req.url()).pathname === '/api/v1/backtests') reads++;
  });
  await p.goto('/strategies/7');
  await p.locator('.strategy-trend').waitFor();
  const switchUser = async (uid) =>
    p.evaluate(async (user) => {
      const { useTokenStore } = await import(
        performance
          .getEntriesByType('resource')
          .find((r) => new URL(r.name).pathname === '/src/store/auth.ts').name
      );
      const auth = useTokenStore.getState();
      if (user) auth.login({ user_id: user, access_token: 'other', refresh_token: 'other' });
      else auth.logout();
    }, uid);
  await switchUser(72);
  await ctx.see('暂无关联回测');
  assert.equal(await p.locator('.strategy-trend').count(), 0);
  const n = reads;
  await switchUser(null);
  await p.locator('.records').waitFor({ state: 'detached' });
  await ctx.see('登录后复制策略');
  assert.equal(await p.locator('.strategy-trend').count(), 0);
  assert.equal(reads, n);
});

const readable = (n, overrides = {}) => ({
  ...version(n),
  formula_text: 'CLOSE > MA(CLOSE,5) AND VOL > MA(VOL,20)',
  ranking_rule: '',
  position_rule: '',
  rebalance_rule: '',
  risk_rule: '',
  buy_rule: '',
  sell_rule: '',
  trading_plan: {
    version: 2,
    entry_mode: 'direct',
    exit_mode: 'external',
    buy_steps: [{ ratio: 1 }],
    position_mode: 'equal',
    max_positions: 8,
  },
  ...overrides,
});
async function diffSetup(
  ctx,
  versions = [
    readable(3, {
      formula_text: 'CLOSE > MA(CLOSE,10) AND VOL > MA(VOL,30)',
      ranking_rule: 'CLOSE / REF(CLOSE,20)',
      trading_plan: { ...readable(3).trading_plan, max_positions: 5 },
    }),
    readable(2, { risk_rule: 'CLOSE < REF(CLOSE,1)*0.93' }),
    readable(1),
  ],
  path = '/strategies/7',
) {
  await fixture(ctx);
  ctx.state.versions = versions;
  const { p } = ctx;
  if (path.endsWith('version_id=12'))
    await p.route('**/api/v1/strategies/versions/12', (r) => ok(r, { version: readable(1) }));
  await p.goto(path);
  await p.locator('.strategy-preview .source').first().waitFor();
  return {
    open: ctx.btn('公式对比'),
    panel: p.locator('.formula-diff'),
    base: p.getByRole('combobox', { name: '基准版' }),
    target: p.getByRole('combobox', { name: '对比版' }),
  };
}
check('diff-entry', async (ctx) => {
  const { open, panel } = await diffSetup(ctx);
  assert.equal(await open.count(), 1, 'formula comparison control');
  assert.equal(await open.getAttribute('aria-expanded'), 'false');
  assert.equal(await ctx.btn('全部版本').count(), 1);
  assert(!(await panel.isVisible()));
  await open.click();
  await panel.waitFor();
  ctx.state.versions = [readable(3), readable(2, { can_view_formula: false })];
  await ctx.p.reload();
  await ctx.see('暂无其他可比较版本');
  assert.equal(await open.count(), 0);
  ctx.state.versions = [readable(3), readable(2, { sell_rule: undefined })];
  await ctx.p.reload();
  await ctx.see('版本数据不完整');
  assert.equal(await panel.count(), 0);
});
check('diff-pair', async (ctx) => {
  const { p } = ctx;
  const versions = Array.from({ length: 50 }, (_, i) => readable(51 - i));
  const { open, base, target } = await diffSetup(ctx, versions, '/strategies/7?version_id=12');
  assert.equal(await open.count(), 1, 'pair on oldest linked version');
  await open.click();
  assert.equal(await base.inputValue(), '12');
  assert.equal(await target.inputValue(), '24');
  assert.equal(await base.locator('option').count(), 51);
  assert(await target.locator('option[value="12"]').evaluate((el) => el.disabled && el.matches(':disabled')));
  await ctx.see('仅列最近 50');
  const url = p.url();
  await base.selectOption('612');
  await target.selectOption('588');
  assert.equal(p.url(), url);
  assert.equal(await select(p, 1).getAttribute('aria-pressed'), 'true');
  await ctx.btn('全部版本').click();
  await p.locator('.strategy-preview .context').getByText('v3', { exact: true }).waitFor();
  if ((await open.getAttribute('aria-expanded')) === 'false') await open.click();
  assert.equal(await base.inputValue(), '24');
  assert.equal(await target.inputValue(), '36');
});

check('diff-summary', async (ctx) => {
  const { p } = ctx;
  const { open, panel } = await diffSetup(ctx);
  await ctx.see('#13');
  const requests = [];
  p.on('request', (r) => {
    if (r.url().includes('/api/v1/')) requests.push(r.url());
  });
  const url = p.url();
  await open.click();
  assert.match(await panel.innerText(), /共 4 项变化/);
  assert.equal(await panel.locator('.diff-group').count(), 4);
  for (const s of ['修改 2', '新增 1', '移除 1', '未变化 4']) assert((await panel.innerText()).includes(s));
  const sort = panel.locator('.diff-group').filter({ hasText: '排序' });
  assert.match(await sort.innerText(), /新增/);
  await ctx.btn('交换版本').click();
  assert.match(await sort.innerText(), /移除/);
  await p.getByLabel('只看差异').uncheck();
  assert.equal(await panel.locator('.diff-group').count(), 8);
  assert.equal(p.url(), url);
  assert.deepEqual(requests, []);
  await p.locator('.strategy-trend a[href="/backtests/13"]').waitFor();
  assert.equal(await p.locator('.strategy-preview .context').innerText(), 'v3');
  assert.match(await p.locator('.actions').innerText(), /v3/);
});
check('diff-plan', async (ctx) => {
  const pair = [3, 2].map((n) =>
    readable(n, {
      buy_rule: 'BUY',
      sell_rule: 'SELL',
      trading_plan:
        n === 3 ? { ...plan, buy_steps: [{ ratio: 0.5 }, { ratio: 0.5, expression: 'ADD_B' }] } : plan,
    }),
  );
  const { open, panel } = await diffSetup(ctx, pair);
  await open.click();
  assert.match(await panel.innerText(), /加仓 1/);
  for (const s of ['共 1 项变化', 'ADD_A', 'ADD_B', '40%', '50%'])
    assert((await panel.innerText()).includes(s));
  ctx.state.versions[1].trading_plan = { version: 9 };
  await ctx.p.reload();
  await open.click();
  await ctx.see('交易计划未完整比较');
  assert.doesNotMatch(await panel.innerText(), /无差异/);
});
check('diff-text', async (ctx) => {
  const { open, panel } = await diffSetup(ctx);
  await open.click();
  const group = panel.locator('.diff-group').first();
  assert.deepEqual(await group.locator('mark').allTextContents(), ['5', '20', '10', '30']);
  await ctx.btn('交换版本').click();
  assert.deepEqual(await group.locator('mark').allTextContents(), ['10', '30', '5', '20']);
  ctx.state.versions = [readable(3, { formula_text: 'A\r\nB' }), readable(2, { formula_text: 'A\nB' })];
  await ctx.p.reload();
  await open.click();
  await ctx.see('公式和交易参数无差异');
});
check('diff-refresh', async (ctx) => {
  const { p } = ctx;
  const { open, panel } = await diffSetup(ctx);
  await open.click();
  await panel.waitFor();
  const gate = Promise.withResolvers();
  const request = p.waitForRequest('**/strategies/7/versions');
  await p.route(
    '**/strategies/7/versions',
    async (r) => {
      await gate.promise;
      await ok(r, { items: [readable(3), readable(2, { can_view_formula: false }), readable(1)] });
    },
    { times: 1 },
  );
  await p.evaluate(() => window.dispatchEvent(new Event('offline')));
  await p.evaluate(() => window.dispatchEvent(new Event('online')));
  await request;
  try {
    await panel.waitFor({ state: 'detached' });
    assert(!(await panel.isVisible()), 'old diff must disappear during permission refresh');
  } finally {
    gate.resolve();
  }
  await open.waitFor();
  assert.equal(await open.getAttribute('aria-expanded'), 'false');
  await open.click();
  assert.equal(await panel.locator('option[value="24"]').count(), 0);
  assert.doesNotMatch(await panel.innerText(), /0\.93/);
});
check('diff-layout', async (ctx) => {
  const { p } = ctx;
  const { open, panel, base } = await diffSetup(ctx);
  await open.press('Enter');
  assert.equal((await panel.locator('.diff-side').count()) > 0, true, 'per-category comparison sides');
  await base.selectOption('12');
  await p.getByLabel('只看差异').uncheck();
  for (const width of [375, 618, 1280, 1440]) {
    await p.setViewportSize({ width, height: 665 });
    const [a, b] = await panel
      .locator('.diff-group')
      .first()
      .locator('.diff-side')
      .evaluateAll((rows) => rows.map((r) => r.getBoundingClientRect()));
    assert(width >= 1280 ? a.y === b.y && a.x < b.x : a.y < b.y && a.x === b.x);
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await open.press('Space');
  assert(await open.evaluate((b) => document.activeElement === b));
  await open.press('Enter');
  assert.equal(await base.inputValue(), '12');
  assert(!(await p.getByLabel('只看差异').isChecked()));
});

check('diff-session', async (ctx) => {
  const { p, state } = ctx;
  const { open, panel } = await diffSetup(ctx);
  await open.click();
  assert.match(await panel.innerText(), /0\.93/);
  state.versions = [readable(3, { can_view_formula: false }), readable(2)];
  const user = async (id) =>
    p.evaluate(async (id) => {
      const { useTokenStore } = await import(
        performance
          .getEntriesByType('resource')
          .find((r) => new URL(r.name).pathname === '/src/store/auth.ts').name
      );
      const auth = useTokenStore.getState();
      if (id) auth.login({ user_id: id, access_token: 'second', refresh_token: 'second' });
      else auth.logout();
    }, id);
  await user(72);
  await ctx.see('暂无权限查看此版本公式');
  assert.equal(await panel.count(), 0);
  assert.equal(await open.count(), 0);
  state.versions = [readable(3), readable(2)];
  await user(null);
  await ctx.see('登录后复制策略');
  await open.click();
  await panel.getByText('公式和交易参数无差异').waitFor();
  assert.doesNotMatch(await panel.innerText(), /0\.93/);
});
check('diff-retry', async (ctx) => {
  const { p, state } = ctx;
  await fixture(ctx);
  state.versions = [readable(3), readable(2)];
  await p.route('**/strategies/7/versions', (r) => failure(r, 500), { times: 1 });
  await p.goto('/strategies/7');
  const retry = ctx.btn('版本加载失败，重试');
  await retry.waitFor();
  assert.equal(await ctx.btn('公式对比').count(), 0);
  await retry.click();
  await ctx.btn('公式对比').click();
  await ctx.see('公式和交易参数无差异');
  await p.route('**/strategies/7/versions', (r) => failure(r), { times: 1 });
  await p.reload();
  await ctx.see('版本不可用');
  assert.equal(await p.locator('.formula-diff').count(), 0);
});
check(
  'diff-touch',
  async (ctx) => {
    const { p } = ctx;
    await fixture(ctx);
    const long = 'LONG'.repeat(200);
    ctx.state.versions = [
      readable(3, { formula_text: 'MA(C,10) AND ' + long + ' <img src=x>' }),
      readable(2, { formula_text: 'MA(C,5) AND ' + long }),
    ];
    const items = Array.from({ length: 6 }, (_, i) => job(13 - i, 3));
    await p.route('**/backtests?*', (r) => ok(r, { items, summaries: items.map((j) => report(j, 0.3)) }));
    await p.goto('/strategies/7');
    await p.locator('.records .ant-pagination-next').tap();
    await ctx.see('#8');
    const open = ctx.btn('公式对比');
    await open.tap();
    await ctx.btn('交换版本').tap();
    assert.equal(await p.getByLabel('基准版').inputValue(), '36');
    assert.equal(await p.locator('.formula-diff img').count(), 0);
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.setViewportSize({ width: 1440, height: 820 });
    for (const width of [549, 550, 551, 759, 760, 761, 999, 1000, 1001]) {
      await p.locator('.strategy-detail').evaluate((el, w) => (el.style.width = w + 'px'), width);
      const columns = await p
        .locator('.diff-columns')
        .first()
        .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
      assert.equal(columns, width <= 760 ? 1 : 2);
      assert(
        await p
          .locator('.diff-group')
          .first()
          .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      );
    }
    await open.tap();
    await p.locator('.records').getByText('#8').waitFor();
  },
  true,
);
