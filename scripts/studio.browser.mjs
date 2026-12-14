import assert from 'node:assert/strict';
import { check, edit } from './research-fixture.browser.mjs';
async function start(p) {
  await p.goto(edit);
  await p.locator('#title').fill('七步测试');
  await p.locator('.cm-content').first().fill('CLOSE > OPEN');
}
check(
  'navigation',
  async ({ p, btn }) => {
    await start(p);
    await btn('下一步：排序').click();
    await btn('公式排序').click();
    await btn('上一步').click();
    assert.match(await p.locator('.cm-content').first().innerText(), /CLOSE/);
  },
  true,
);
check('batches', async ({ p, btn, see }) => {
  await start(p);
  await btn('买入').click();
  await btn('分批建仓').click();
  await btn('添加加仓批次').click();
  await p.getByLabel('建仓比例').fill('35');
  await btn('下一步：卖出').click();
  await see('合计必须为 100%');
  await btn('删除加仓 2').click();
  await btn('卖出').click();
  await btn('分批减仓').click();
  await btn('添加减仓批次').click();
  await see('减仓 2');
});
check('preview', async ({ p, btn, count }) => {
  await start(p);
  await btn('风险').click();
  await btn('检查并预览发布').click();
  await btn('返回修改').click();
  assert.equal(count('/publish'), 0);
  assert.equal(count('/versions'), 0);
});
check('roundtrip', async ({ p, btn, state }) => {
  await start(p);
  await btn('保存版本').first().click();
  await p.waitForURL('**/7/edit*');
  assert.equal(state.versions[0].trading_plan?.version, 2);
  await p.reload();
  await btn('下一步：排序').waitFor();
});
async function configure({ p, btn }) {
  await start(p);
  await btn('买入').click();
  await btn('分批建仓').click();
  await btn('添加加仓批次').click();
  for (const [i, n] of ['建仓', '加仓 1', '加仓 2'].entries()) {
    await p.getByLabel(n + '比例', { exact: true }).fill(i ? '30' : '40');
  }
  async function formula(n, text) {
    await btn('编辑' + n).click();
    await p.getByLabel('触发条件', { exact: true }).fill(text);
    await btn('使用公式').click();
    await p.getByLabel('触发条件', { exact: true }).waitFor({ state: 'hidden' });
  }
  await formula('加仓 1', 'CLOSE > 10.03');
  await formula('加仓 2', 'CLOSE > 10.08');
  for (const width of [360, 697, 977, 1440]) {
    await p.setViewportSize({ width, height: 844 });
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'overflow ' + width);
    if (process.env.WB_PREVIEW) await p.screenshot({ path: '/tmp/batch' + width + '.png' });
  }
  await btn('卖出').click();
  await btn('分批减仓').click();
  await btn('添加减仓批次').click();
  await formula('减仓 1', 'CLOSE > 10.15');
  await formula('减仓 2', 'CLOSE > 10.22');
  await formula('独立清仓', 'CLOSE > 20');
}
check('independent', async (x) => {
  await configure(x);
  await x.btn('保存版本').first().click();
  await x.p.waitForURL('**/7/edit*');
  const plan = x.state.versions[0].trading_plan;
  assert.deepEqual(
    plan.buy_steps.map((v) => v.ratio),
    [0.4, 0.3, 0.3],
  );
  assert.equal(plan.trim_steps[1].expression, 'CLOSE > 10.22');
  await x.p.reload();
  await x.btn('买入').click();
  await x.see('CLOSE > 10.08');
});
if (/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.STUDIO_GATEWAY || ''))
  check('isolated', async (x) => {
    const { p, btn } = x;
    const trace = [];
    await p.route(/\/api\/v1\/(strategies|backtests|formulas)(\/|\?|$)/, async (route) => {
      const u = new URL(route.request().url());
      const response = await route.fetch({ url: process.env.STUDIO_GATEWAY + u.pathname + u.search });
      const env = await response.json();
      trace.push([
        route.request().method(),
        u.pathname,
        env.code,
        env.message,
        env.data?.job?.status,
        env.data?.config?.trading_plan?.version,
      ]);
      await route.fulfill({ response });
    });
    try {
      await configure(x);
      await btn('保存版本').first().click();
      await p.waitForURL(/strategies\/\d+\/edit/);
      await p.reload();
      await btn('买入').click();
      await x.see('CLOSE > 10.08');
      await btn('策略回测').click();
      await p.locator('#wb-start').fill('2025-01-01');
      await p.locator('#wb-end').fill('2025-01-22');
      await btn('运行回测').click();
      await p.locator('.wb-metrics').waitFor({ timeout: 12000 });
      await btn('成交').click();
      await p.locator('.wb-results tbody tr').first().waitFor();
      assert.equal(await p.locator('.wb-results tbody tr').count(), 5);
      await btn('发布策略').click();
      await btn('确认发布').click();
      await x.see('策略已发布');
      await p.reload();
      await btn('卖出').click();
      await x.see('CLOSE > 10.22');
      for (const suffix of ['/versions', '/backtests', '/publish'])
        assert.equal(trace.filter(([m, url]) => m === 'POST' && url.endsWith(suffix)).length, 1, suffix);
      assert(trace.some((t) => t[4] === 'COMPLETED' && t[5] === 2));
    } finally {
      console.log(trace, (await p.locator('body').innerText()).slice(0, 900));
    }
  });
check('unsupported', async ({ p, btn, count, see }) => {
  await p.route('**/strategies/plan-support', (r) => r.fulfill({ json: { code: 0, data: {} } }));
  await start(p);
  await btn('保存版本').first().click();
  await see('服务尚未支持七步策略');
  assert.equal(count('/strategies'), 0);
});
check('all-modes', async ({ p, btn, state, see, count }) => {
  await start(p);
  async function use(title, expression) {
    await btn('编辑' + title).click();
    await p.getByLabel('触发条件', { exact: true }).fill(expression);
    await btn('使用公式').click();
    await p.getByLabel('触发条件', { exact: true }).waitFor({ state: 'hidden' });
  }
  await btn('排序').click();
  await btn('公式排序').click();
  await use('排序公式', 'VOL');
  await btn('买入').click();
  await p.getByLabel(/入选后直接建仓/).uncheck();
  await use('首次建仓', 'CLOSE > 9');
  await btn('卖出').click();
  await btn('一次清仓').click();
  await use('独立清仓', 'CLOSE < 9');
  await btn('仓位').click();
  await btn('固定比例').click();
  await p.getByLabel('单股预算 %').fill('15');
  await btn('仓位公式').click();
  await use('仓位公式', '0.15');
  await btn('调仓').click();
  await btn('换股').click();
  await p.getByLabel('触发方式').selectOption('formula');
  await use('调仓公式', 'CLOSE > 20');
  await btn('风险').click();
  await btn('设置风控').click();
  await p.getByLabel('暂停增仓回撤 %').fill('20');
  await p.getByLabel('强制清仓回撤 %').fill('15');
  await btn('检查并预览发布').click();
  await see('暂停增仓阈值不能高于强制清仓阈值');
  assert.equal(count('/publish'), 0);
  await p.getByLabel('暂停增仓回撤 %').fill('10');
  await p.getByLabel('使用个股风险公式').check();
  await p.locator('.cm-content').fill('CLOSE < 5');
  await btn('检查并预览发布').click();
  await p.locator('.st-review').getByText('CLOSE > 20', { exact: true }).waitFor();
  await btn('返回修改').click();
  await btn('保存版本').first().click();
  await p.waitForURL('**/7/edit*');
  const v = state.versions[0];
  assert.equal(v.buy_rule, 'CLOSE > 9');
  assert.equal(v.trading_plan.entry_mode, 'signal');
  assert.equal(v.trading_plan.position_mode, 'formula');
  assert.equal(v.trading_plan.budget_ratio, undefined);
  assert.equal(v.trading_plan.period, undefined);
  assert.equal(v.trading_plan.rebalance, 'rotate');
  assert.equal(v.trading_plan.freeze_drawdown, 0.1);
  assert.equal(v.risk_rule, 'CLOSE < 5');
  assert.equal(v.ranking_rule, 'VOL');
  assert.equal(count('/publish'), 0);
});
check(
  'retain-draft',
  async ({ p, btn, see }) => {
    await start(p);
    await btn('买入').click();
    await btn('分批建仓').click();
    await btn('编辑加仓 1').click();
    await p.locator('.st-modal select').selectOption({ label: '内置示例' });
    const text = await p.getByLabel('触发条件').inputValue();
    assert.ok(text);
    await btn('使用公式').click();
    await btn('编辑加仓 1').click();
    await p.getByLabel('触发条件').fill('CLOSE > 777');
    await p.keyboard.press('Escape');
    await p.locator('.st-modal').waitFor({ state: 'hidden' });
    await btn('一次建仓').click();
    await see(/已暂存到本机/);
    await p.reload();
    await p.getByText('恢复本机草稿').click();
    await btn('分批建仓').click();
    await btn('编辑加仓 1').click();
    assert.equal(await p.getByLabel('触发条件').inputValue(), text);
  },
  true,
);
check('preview-jump', async ({ p, btn, count }) => {
  await start(p);
  await btn('发布策略').first().click();
  await btn('修改买入').click();
  await btn('分批建仓').waitFor();
  assert.equal(count('/versions') + count('/publish'), 0);
  await btn('保存版本').first().click();
  await p.waitForURL('**/7/edit*');
});
check('panel-alignment', async ({ p, btn }) => {
  await p.setViewportSize({ width: 977, height: 665 });
  await p.goto(edit);
  for (const width of [977, 1440, 741, 697, 360]) {
    await p.setViewportSize({ width, height: 665 });
    for (const name of ['风险', '选股', '买入']) {
      await btn(name).click();
      if (name === '买入') await btn('分批建仓').click();
      const [left, main] = await Promise.all(
        ['#wb-library', '.wb-main'].map((selector) => p.locator(selector).boundingBox()),
      );
      if (width > 740) {
        assert.equal(left.y, main.y);
        assert.equal(left.height, main.height, width + name + ' ' + left.height + ' / ' + main.height);
      } else {
        assert.ok(left.height < 65 && left.y + left.height <= main.y);
      }
    }
  }
});
