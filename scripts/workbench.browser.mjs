import assert from 'node:assert/strict';
import { check, tdx } from './research-fixture.browser.mjs';
const base = {
  strategy_id: 7,
  version_id: 12,
  user_id: 71,
  start_date: '2025-01-01',
  end_date: '2025-02-01',
  status: 'COMPLETED',
};
const policy = { version: 1, steps: [1], max_positions: 8, budget_ratio: 0.125 };
async function open({ p, state }) {
  state.strategy = { current_version_id: 12, category: '选股' };
  state.versions = [{ formula_text: 'C>O', id: 12, formula_profile: tdx, strategy_id: 7 }];
  state.jobs = [
    { ...base, id: 41 },
    { ...base, id: 40 },
  ];
  const post = [];
  await p.route('**/api/v1/backtests', async (r) => {
    if (r.request().method() !== 'POST') return r.fallback();
    const body = r.request().postDataJSON();
    post.push(body);
    await r.fulfill({ json: { code: 0, data: { job_id: 42 } } });
  });
  await p.route('**/api/v1/backtests/*', async (r) => {
    const id = Number(r.request().url().split('/').at(-1));
    await r.fulfill({
      json: {
        code: 0,
        data: {
          job: { ...base, ...post.at(-1), id },
          config: { decision_policy: id === 40 ? undefined : (post.at(-1)?.decision_policy ?? policy) },
        },
      },
    });
  });
  await p.route('**/backtests/*/report', async (r) =>
    r.fulfill({
      json: {
        code: 0,
        data: {
          report: {
            job_id: Number(r.request().url().split('/').at(-2)),
            annual_return: 0, max_drawdown: 0, volatility: 0, win_rate: 0, sharpe_ratio: 0,
            total_return: 0,
            equity_curve: r.request().url().includes('/40/')
              ? []
              : [{ trade_date: '2025-01-01', return_rate: 0, nav: 1 }],
          },
        },
      },
    }),
  );
  await p.goto('/strategies/7/edit');
  await p.locator('#title').waitFor();
  return post;
}
check('1.2', async (x) => {
  await open(x);
  const { p } = x;
  assert.equal(await p.locator('.wb-categories button').count(), 7);
  await p.locator('.wb-categories button').first().click();
  await p.locator('.wb-preview').first().click();
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('#rule-formula_text .cm-content').textContent(), 'C>O');
});
check('1.3', async (x) => {
  const posts = await open(x);
  await x.btn('策略回测').click();
  await x.btn('仓位管理').click();
  assert.equal(await x.p.locator('#wb-max').count(), 1);
  await x.p.locator('#wb-max').fill('0');
  await x.btn('运行回测').click();
  await x.see(/持仓数量须/);
  assert.equal(posts.length, 0);
});
check('1.4', async (x) => {
  const posts = await open(x);
  await x.btn('策略回测').click();
  assert.equal(await x.btn('运行回测').count(), 1);
  await x.btn('运行回测').evaluate((b) => {
    b.click();
    b.click();
  });
  await x.see('任务 #42');
  assert.equal(posts.length, 1);
  assert.equal(posts[0].decision_policy.version, 1);
  assert.equal(posts[0].version_id, 12);
  assert.equal(x.count('/versions'), 0);
});
check('2.1', async (x) => {
  await open(x);
  assert.equal(await x.btn('历史回测').count(), 1);
  await x.btn('历史回测').click();
  await x.btn('查看 #40').click();
  await x.see('暂无有效报告');
  await x.see(/旧模式或未确认/);
});
check('2.2', async (x) => {
  await open(x);
  assert.equal(await x.btn('历史回测').count(), 1);
  await x.btn('历史回测').click();
  await x.btn('查看 #41').click();
  await x.btn('复用参数').click();
  await x.p.locator('.ant-modal-confirm-btns .ant-btn-primary').click();
  await x.btn('仓位管理').click();
  assert.equal(await x.p.locator('#wb-max').inputValue(), '8');
});
check('2.3', async (x) => {
  await open(x);
  assert.equal(await x.p.locator('.wb-layout').count(), 1);
  for (const width of [360, 390, 768, 1366, 1440]) {
    await x.p.setViewportSize({ width, height: 850 });
    await x.p.waitForTimeout(250);
    assert(await x.p.evaluate(() => document.body.scrollWidth <= innerWidth), String(width));
    if (process.env.WB_PREVIEW) await x.p.screenshot({ path: '/private/tmp/ql-fe-' + width + '.png' });
  }
});

if (process.env.QL_WB_GATEWAY)
  check('live', async ({ p, state, btn }) => {
    state.strategy = { current_version_id: 12, category: '选股' };
    state.versions = [{ formula_text: 'CLOSE>0', id: 12, formula_profile: tdx, strategy_id: 7 }];
    const trace = [];
    await p.route('**/api/v1/backtests**', async (route) => {
      const url = new URL(route.request().url());
      const response = await route.fetch({ url: process.env.QL_WB_GATEWAY + url.pathname + url.search });
      const env = await response.json();
      trace.push({
        path: url.pathname,
        code: env.code,
        message: env.message,
        status: env.data?.job?.status,
        version: env.data?.config?.decision_policy?.version,
        n: env.data?.report?.equity_curve?.length,
      });
      await route.fulfill({ response });
    });
    await p.goto('/strategies/7/edit');
    await btn('策略回测').click();
    await p.locator('#wb-start').fill('2025-01-01');
    await p.locator('#wb-end').fill('2025-01-22');
    await btn('仓位管理').click();
    await p.locator('#wb-steps').fill('40/30/30');
    await p.locator('#wb-add').fill('CLOSE>0');
    await btn('运行回测').click();
    try {
      await p.locator('.wb-metrics').waitFor({ timeout: 11000 });
      assert(trace.some((t) => t.version === 1 && t.status === 'COMPLETED'));
      assert(trace.some((t) => t.n === 22));
      await btn('成交').click();
      await p.locator('.wb-results tbody tr').first().waitFor();
      assert.equal(await p.locator('.wb-results tbody tr').count(), 3);
      await btn('决策日志').click();
      await p.locator('.wb-results tbody tr').first().waitFor();
    } finally {
      console.log(
        trace,
        await p
          .locator('.wb-results')
          .innerText()
          .then((s) => s.slice(0, 190)),
      );
    }
  });
check('retry-create', async (x) => {
  const posts = await open(x);
  await x.p.route('**/api/v1/backtests', (r) => r.fulfill({ status: 400, json: { message: '参数冲突' } }), {
    times: 1,
  });
  await x.btn('策略回测').click();
  await x.btn('运行回测').click();
  await x.see(/创建失败/);
  await x.btn('运行回测').click();
  await x.see('任务 #42');
  assert.equal(posts.length, 1);
  assert.equal(x.count('/versions'), 0);
});
check('permission', async (x) => {
  await open(x);
  await x.p.route('**/backtests/41', (r) => r.fulfill({ status: 403, json: { message: '无权访问该回测' } }));
  await x.btn('历史回测').click();
  await x.btn('查看 #41').click();
  await x.see(/无权访问该回测/);
  assert.equal(await x.p.locator('.wb-metrics').count(), 0);
});
check('new-strategy', async (x) => {
  const posts = await open(x);
  await x.p.goto('/strategies/new');
  await x.p.locator('#title').fill('新策略');
  await x.p.locator('#rule-formula_text .cm-content').fill('C>O');
  await x.btn('仓位').click();
  await x.p.getByLabel('最多持有（只）').fill('8');
  await x.btn('策略回测').click();
  await x.btn('运行回测').click();
  await x.btn('保存并运行').click();
  await x.see('任务 #42');
  await x.btn('仓位').click();
  assert.equal(posts[0].require_plan_version, 2);
  assert.equal(posts[0].decision_policy, undefined);
  assert.equal(x.count('/strategies'), 1);
  assert.equal(x.count('/versions'), 1);
  assert.equal(posts[0].version_id, 12);
  assert.equal(await x.p.getByLabel('最多持有（只）').inputValue(), '8');
});
check('history-diff', async (x) => {
  await open(x);
  await x.btn('历史回测').click();
  await x.btn('查看 #41').click();
  await x.btn('复用参数').click();
  assert.match(await x.p.locator('.ant-modal-confirm-content').innerText(), /最多持有.*5.*8/);
  await x.p.keyboard.press('Escape');
  await x.btn('策略回测').click();
  await x.btn('仓位管理').click();
  assert.equal(await x.p.locator('#wb-max').inputValue(), '5');
});
check('terminal', async (x) => {
  await open(x);
  let polls = 0,
    details = 0;
  await x.p.route('**/backtests/41', (r) => {
    polls++;
    return r.fallback();
  });
  await x.p.route('**/backtests/41/orders*', (r) => {
    details++;
    return r.fallback();
  });
  await x.btn('历史回测').click();
  await x.btn('查看 #41').click();
  await x.p.locator('.wb-metrics').waitFor();
  await x.p.waitForTimeout(6250);
  assert.equal(polls, 1);
  assert.equal(details, 0);
});
check('mobile-library', async (x) => {
  await open(x);
  const { p } = x;
  await p.setViewportSize({ width: 390, height: 650 });
  const buy = x.btn('买入');
  await buy.click();
  await p.locator('.wb-toggle').click();
  assert(
    await p
      .locator('.wb-preview')
      .last()
      .evaluate((el) => el.getBoundingClientRect().bottom > 0),
  );
  await p.locator('.wb-preview').last().click();
  await p.locator('.ant-modal-confirm-btns .ant-btn-primary').click();
  await p.locator('#rule-buy_rule .cm-content').waitFor();
  assert.ok(await p.locator('#rule-buy_rule .cm-content').textContent());
  await x.btn('选股').click();
  assert.equal(await p.locator('#rule-formula_text .cm-content').textContent(), 'C>O');

  assert.equal(await p.locator('.wb-categories button').first().getAttribute('aria-pressed'), 'true');
});
check('compare-ranges', async (x) => {
  await open(x);
  x.state.jobs.push({ ...base, id: 39 }, { ...base, id: 38, end_date: '2025-02-03' });
  await x.btn('历史回测').click();
  await x.btn('查看 #41').click();
  await x.btn('版本对比').click();
  const select = x.p.getByLabel('选择对比任务');
  await select.selectOption('39');
  await x.p.getByLabel('累计收益率曲线').locator('canvas').waitFor();
  await select.selectOption('38');
  await x.see('日期区间不同，仅对比指标');
  assert.equal(await x.p.getByLabel('累计收益率曲线').count(), 0);
});
check('compact', async (x) => {
  await open(x);
  const { p, btn } = x;
  assert.equal(await p.locator('.cm-content:visible').count(), 1);
  await btn('策略信息').click();
  await p.locator('#description').fill('备注');
  await btn('策略信息').click();
  await btn('策略信息').click();
  assert.equal(await p.locator('#description').inputValue(), '备注');
  await p.goto('/strategies/new');
  await p.locator('#title').waitFor();
  assert.equal(await btn('策略信息').count(), 0);
  assert.equal(await p.locator('#category:visible').count(), 0);
});
check('formula-create', async (x) => {
  const { p, btn } = x;
  const items = [];
  await p.route('**/formulas/library*', (r) => {
    if (r.request().method() === 'GET') return r.fulfill({ json: { code: 0, data: { items } } });
    const formula = { ...r.request().postDataJSON(), id: items.length + 1, owner_id: 71 };
    items.push(formula);
    return r.fulfill({ json: { code: 0, data: { formula } } });
  });
  await open(x);
  assert.equal(await btn('新增公式').count(), 1);
  await btn('新增公式').click();
  await p.locator('#formula-name').fill('涨幅');
  await btn('带入当前规则').click();
  assert.equal(await p.locator('#formula-text').inputValue(), 'C>O');
  await p.locator('#formula-text').fill('C>1');
  await btn('仅保存').click();
  await p.locator('.wb-preview').filter({ hasText: '涨幅' }).waitFor();
  assert.equal(await p.locator('.cm-content').textContent(), 'C>O');
  await btn('新增公式').click();
  await p.locator('#formula-name').fill('涨幅');
  await p.locator('#formula-text').fill('C>2');
  await btn('仅保存').click();
  await x.see(/同名/);
  await p.locator('#formula-name').fill('涨幅二');
  await btn('保存并引用').click();
  await p.locator('.ant-modal-confirm').waitFor();
  await p.keyboard.press('Escape');
  await p.locator('.ant-modal-confirm').waitFor({ state: 'hidden' });
  assert.equal(items.length, 1);
  await btn('保存并引用').click();
  await p.locator('.ant-modal-confirm-btns .ant-btn-primary').click();
  await p.waitForFunction(() => document.querySelector('.cm-content')?.textContent === 'C>2');
  assert.equal(items.length, 2);
});
check('templates', async (x) => {
  const posts = await open(x);
  const { btn, p } = x;
  assert.equal(await btn('策略回测').count(), 1);
  await btn('策略回测').click();
  await p.locator('#wb-start').fill('2024-02-02');
  await p.locator('#wb-template').selectOption({ label: '分批建仓' });
  await btn('套用').click();
  await p.locator('.ant-modal-confirm-btns .ant-btn-primary').click();
  assert.equal(await p.locator('#wb-steps').inputValue(), '40/30/30');
  await p.locator('#wb-max').fill('7');
  await btn('另存为模板').click();
  await p.locator('#template-name').fill('七只');
  await btn('保存模板').click();
  await btn('回测区间').click();
  assert.equal(await p.locator('#wb-start').inputValue(), '2024-02-02');
  await p.keyboard.press('Escape');
  await p.locator('.wb-config').waitFor({ state: 'hidden' });
  assert.equal(posts.length, 0);
  await p.goto('/strategies/new');
  await btn('使用此公式').click();
  await btn('策略回测').click();
  await p.locator('#wb-template').selectOption({ label: '七只' });
  await btn('套用').click();
  await p.locator('.ant-modal-confirm-btns .ant-btn-primary').click();
  await btn('仓位').click();
  assert.equal(await p.getByLabel('最多持有（只）').inputValue(), '7');
  await p.goto('/strategies/7/edit');
  await btn('策略回测').click();
  await p.locator('#wb-template').selectOption({ label: '七只' });
  await btn('套用').click();
  await p.locator('.ant-modal-confirm-btns .ant-btn-primary').click();
  assert.equal(await p.locator('#wb-max').inputValue(), '7');
  await p.locator('#wb-max').fill('6');
  await btn('另存为模板').click();
  await p.locator('#template-name').fill('七只');
  await btn('保存模板').click();
  await p.locator('.ant-modal-confirm-btns .ant-btn-primary').click();
  await x.see(/模板预览.*最多 6 只/);
  await btn('删除模板').click();
  await p.locator('.ant-modal-confirm-btns .ant-btn-primary').click();
  await p.waitForFunction(() => !document.querySelector('#wb-template')?.textContent.includes('七只'));
});
check('modal-run', async (x) => {
  const posts = await open(x);
  assert.equal(await x.btn('运行回测').count(), 0);
  await x.btn('策略回测').click();
  await x.btn('运行回测').click();
  await x.see('任务 #42');
  assert.equal(posts.length, 1);
  await x.p.locator('.wb-config').waitFor({ state: 'hidden' });
});
check('density', async (x) => {
  await open(x);
  const { p, btn } = x;
  assert.equal(await btn('新建策略').count(), 1);
  for (const width of [360, 390, 740, 741, 927, 977, 1440]) {
    await p.setViewportSize({ width, height: 665 });
    await p.waitForTimeout(180);
    const b = await btn('新建策略').boundingBox();
    assert(b && b.height >= (width <= 740 ? 44 : 32));
    if (width <= 740) await p.locator('.wb-toggle').click();
    const add = await btn('新增公式').boundingBox();
    const label = await p.locator('.wb-divider h4').boundingBox();
    assert(
      add.x >= label.x + label.width && Math.abs(add.y + add.height / 2 - label.y - label.height / 2) < 2,
    );
    if (width <= 740) await p.locator('.wb-toggle').click();
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await btn('策略回测').click();
    await btn('仓位管理').click();
    await p.waitForTimeout(340);
    if (process.env.WB_PREVIEW) await p.screenshot({ path: '/tmp/ab-' + width + '.png' });
    const run = await btn('运行回测').boundingBox();
    const last = await p.locator('#wb-ratio').boundingBox();
    assert(last.y + last.height <= run.y, 'All position fields fit above footer at ' + width);
    assert(run.y + run.height <= 665 && run.x + run.width <= width);
    await p.keyboard.press('Escape');
    await p.locator('.wb-config').waitFor({ state: 'hidden' });
  }
});
if (process.env.QL_WB_GATEWAY)
  check('formula-live', async ({ p, btn }) => {
    const name = '联调选股' + Date.now();
    let writes = 0;
    await p.route(/\/api\/v1\/formulas\/(validate|library)/, async (r) => {
      const url = new URL(r.request().url());
      const response = await r.fetch({ url: process.env.QL_WB_GATEWAY + url.pathname + url.search });
      if (url.pathname.endsWith('library') && r.request().method() === 'POST') {
        console.log('Create formula', response.status());
        writes++;
      }
      await r.fulfill({ response });
    });
    await p.goto('/strategies/new');
    await btn('新增公式').click();
    await p.locator('#formula-name').fill(name);
    await p.locator('#formula-text').fill('CLOSE > MA(CLOSE, 5)');
    await btn('保存并引用').click();
    try {
      await p.locator('.wb-preview').filter({ hasText: name }).waitFor();
      assert.equal(await p.locator('.cm-content').textContent(), 'CLOSE > MA(CLOSE, 5)');
      await p.goto('/strategies/new?blank=second');
      await p.locator('.wb-preview').filter({ hasText: name }).waitFor();
      assert.equal(writes, 1);
    } catch (e) {
      console.log(await p.locator('body').innerText());
      throw e;
    }
  });
check('modal-recovery', async (x) => {
  const posts = await open(x);
  const { p, btn } = x;
  await p.goto('/strategies/new');
  await btn('仓位').click();
  await p.getByLabel('最多持有（只）').fill('9');
  await btn('选股').click();
  await btn('策略回测').click();
  await x.see('请填写选股公式');
  assert.equal(await btn('运行回测').count(), 0);
  await p.locator('#title').fill('参数保留');
  await p.locator('.cm-content').fill('C>O');
  await btn('仓位').click();
  assert.equal(await p.getByLabel('最多持有（只）').inputValue(), '9');
  await btn('策略回测').click();
  await btn('运行回测').click();
  await btn('保存并运行').waitFor();
  await p.keyboard.press('Escape');
  await p.locator('.ant-modal-confirm').waitFor({ state: 'hidden' });
  assert.equal(x.count('/versions') + posts.length, 0);
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '策略回测');
});
check('uncertain-create', async (x) => {
  const posts = await open(x);
  const { p, btn } = x;
  await p.route('**/api/v1/backtests', (r) => r.fulfill({ status: 503, json: { message: '中断' } }), {
    times: 1,
  });
  await btn('策略回测').click();
  await btn('运行回测').click();
  await x.see(/创建结果不明/);
  await btn('运行回测').click();
  await btn('仍然创建').waitFor();
  await p.keyboard.press('Escape');
  assert.equal(posts.length, 0);
});
check('formula-retry', async (x) => {
  const { p, btn } = x;
  let n = 0;
  await p.route('**/formulas/library*', (r) => {
    if (r.request().method() === 'GET') return r.fallback();
    if (!n++) return r.fulfill({ status: 400, json: { message: '校验失败' } });
    return r.fulfill({ json: { formula: { ...r.request().postDataJSON(), id: 51, owner_id: 71 } } });
  });
  await open(x);
  await btn('买入').click();
  await btn('新增公式').click();
  assert.equal(await p.getByLabel('公式类别').filter({ visible: true }).last().inputValue(), 'buy_rule');
  await p.locator('#formula-name').fill('重试');
  await p.locator('#formula-text').fill('C>O');
  await btn('保存并引用').click();
  await p.locator('.wb-config .ant-alert').waitFor();
  assert.equal(await p.locator('#formula-name').inputValue(), '重试');
  await btn('保存并引用').click();
  await p.waitForFunction(() => document.querySelector('#rule-buy_rule .cm-content')?.textContent === 'C>O');
  assert.equal(n, 2);
});
check('missing-selection', async (x) => {
  const posts = await open(x);
  await x.p.goto('/strategies/new');
  await x.p.locator('#title').fill('空规则');
  await x.btn('策略回测').click();
  await x.see(/请填写选股公式.*使用示例/);
  assert.equal(await x.btn('运行回测').count(), 0);
  assert.equal(await x.btn('保存并运行').count(), 0);
  await x.p.locator('#rule-formula_text .cm-content').waitFor();
  assert.equal(posts.length + x.count('/versions'), 0);
});
