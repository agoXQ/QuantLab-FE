import assert from 'node:assert/strict';
import { check, tdx } from './research-fixture.browser.mjs';

const task = {
  id: 41, user_id: 71, version_id: 12, strategy_id: 7, status: 'COMPLETED',
  start_date: '2025-01-01', end_date: '2025-02-01', formula_profile: tdx,
};
const report = {
  job_id: 41, total_return: 0, annual_return: 0, max_drawdown: 0, volatility: 0,
  win_rate: 0, sharpe_ratio: 0, trade_count: 1, equity_curve: [],
};
const order = { id: 1, stock_code: '600000', side: 'BUY', status: 'FILLED', quantity: 90, filled_qty: 80 };
const log = {
  job_id: 41, trade_date: '2025-01-02', buy_signals: [{ stock_code: '600001', action: 'HOLD' }],
  sell_signals: [{ stock_code: '600002', action: 'SELL' }],
  submitted_orders: [{ ...order, status: 'PENDING' }],
  matched_orders: [{ ...order, status: 'CANCELLED' }],
  trades: [{ stock_code: '600003', side: 'SELL', quantity: 25, price: 8 }],
};
const ok = (r, data) => r.fulfill({ json: { code: 0, data } });
async function fixture({ p, state }, orders = [order], event = log) {
  state.strategy = { current_version_id: 12 };
  state.versions = [{ id: 12, strategy_id: 7, formula_text: 'C>O', formula_profile: tdx }];
  const job = { ...task };
  state.jobs = [job];
  await p.route('**/api/v1/backtests/41', r => ok(r, { job, config: {} }));
  await p.route('**/api/v1/backtests/41/report', r => ok(r, { report, has_report: true }));
  await p.route('**/api/v1/backtests/41/orders*', r => ok(r, { items: orders }));
  await p.route('**/api/v1/backtests/41/explanations*', r => ok(r, { items: [event] }));
  return job;
}

async function history({ p, btn }) {
  await p.goto('/strategies/7/edit');
  await btn('历史回测').click();
  await btn('查看 #41').click();
}

async function expandLog(p) {
  await p.getByRole('tab', { name: /解释日志.*1/ }).click();
  await p.locator('.ant-table-row-expand-icon:visible').first().click();
  return p.locator('.ant-table-expanded-row:visible').first();
}

check('task-labels', async x => {
  const { p } = x;
  const job = await fixture(x);
  await p.goto('/strategies?tab=runs');
  assert.equal(await p.locator('article.entry .ant-tag').first().innerText(), '已完成');
  await p.goto('/strategies/7');
  const row = p.locator('tr').filter({ hasText: '#41' }).first();
  assert.equal(await row.locator('.ant-tag').innerText(), '已完成');
  await p.goto('/backtests/41');
  await p.getByText('净值曲线').first().waitFor();
  assert.ok(await p.getByText('已完成', { exact: true }).count(), '详情已完成');
  const requests = [];
  p.on('request', r => {
    const path = new URL(r.url()).pathname;
    if (path.startsWith('/api/v1/backtests')) requests.push([r.method(), path]);
  });
  job.status = 'SUCCESS';
  await p.reload();
  await p.locator('.ant-tag').first().waitFor();
  assert.ok(await p.getByText('已完成', { exact: true }).count(), '历史已完成');
  assert.doesNotMatch(await p.locator('body').innerText(), /等待执行|取消任务|重试任务/);
  assert.deepEqual(requests, [['GET', '/api/v1/backtests/41']]);
});

check('order-labels', async x => {
  const { p, btn } = x;
  await fixture(x, [order, { ...order, id: 2, stock_code: '600004', side: 'FUTURE', status: 'CANCELED' }]);
  await p.goto('/backtests/41');
  await p.getByRole('tab', { name: /订单流水.*2/ }).click();
  const first = p.locator('tr').filter({ hasText: '600000' }).first();
  assert.match(await first.innerText(), /买入.*已成交/);
  const second = p.locator('tr').filter({ hasText: '600004' }).first();
  assert.deepEqual((await second.locator('.ant-tag').allInnerTexts()).map(s => s.trim()), ['未知方向', '已取消']);
  const unknown = second.getByText('未知方向', { exact: true });
  assert.equal(await second.locator('.ant-tag-red, .ant-tag-green').count(), 0);
  await unknown.press('Enter');
  await second.getByText('FUTURE', { exact: true }).waitFor();
  const detail = await expandLog(p);
  assert.match(await detail.innerText(), /600001\s+观望/);
  assert.match(await detail.innerText(), /600002\s+卖出/);
  assert.match(await detail.innerText(), /待成交/);
  assert.match(await detail.innerText(), /已取消/);
  assert.match(await detail.innerText(), /600003\s+卖出/);
  await history(x);
  await btn('决策日志').click();
  const editorLog = p.locator('.wb-scroll').filter({ hasText: '600001' }).first();
  assert.match(await editorLog.innerText(), /600003\s+卖出/);
  assert.match(await editorLog.innerText(), /买入.*待成交/);
});

check('order-reasons', async x => {
  const { p, btn } = x;
  await fixture(x, [{ ...order, reason: 'entry: 1' }], {
    ...log, rebalance_reason: 'v1:signal select=true freeze=false exit=false',
    submitted_orders: [{ ...order, reason: 'add:2 target=100' }],
    buy_signals: [{ stock_code: '600001', action: 'HOLD', reason: 'below_lot' }],
  });
  await p.goto('/backtests/41');
  await p.getByRole('tab', { name: /订单流水.*1/ }).click();
  const row = p.locator('tr').filter({ hasText: '600000' }).first();
  assert.match(await row.innerText(), /第 1 批建仓/);
  assert.equal(await row.getByText('80', { exact: true }).count(), 1);
  const detail = await expandLog(p);
  await p.getByText('信号交易 · 执行选股').waitFor();
  assert.match(await detail.innerText(), /第 2 批加仓（目标 100 股）/);
  assert.match(await detail.innerText(), /不足一手/);
  await history(x);
  await btn('订单').click();
  const editor = p.locator('.wb-scroll').filter({ hasText: '600000' }).first();
  assert.match(await editor.innerText(), /第 1 批建仓/);
  await btn('决策日志').click();
  await editor.getByText('2025-01-02').waitFor();
  assert.match(await editor.innerText(), /执行选股.*不足一手.*第 2 批加仓（目标 100 股）/s);
});

for (const library of [true, false]) {
  check(library ? 'formula-explain' : 'rule-explain', async ({ p }) => {
    let response, request;
    await p.route('**/api/v1/formulas/explain', r => {
      request = r.request().postDataJSON();
      return ok(r, response);
    });
    await p.goto(library ? '/formulas' : '/strategies/new');
    if (library) await p.getByRole('button', { name: /新建公式$/ }).click();
    const area = library ? p.getByRole('dialog', { name: '新建公式' }) : p.locator('#rule-formula_text');
    const input = area.locator('.cm-content');
    const card = area.locator('.ant-card');
    async function explain(formula, data) {
      response = { valid: true, formula_profile: tdx, ...data };
      await input.fill(formula);
      await card.waitFor({ state: 'hidden' });
      await area.getByRole('button', { name: library ? '解释公式' : '解释规则' }).click();
      const text = await card.innerText();
      assert.deepEqual(request, { formula, formula_profile: tdx });
      assert.equal(await input.innerText(), formula);
      return text;
    }

    const ma = await explain('MA(CLOSE,5) > MA(CLOSE,20)', {
      summary: '公式被规划为 FILTER 类型，依赖 1 个变量，调用 1 个函数。',
      plan_type: 'FILTER', variables: ['CLOSE'], functions: [{ name: 'MA' }],
    });
    assert.match(ma, /使用 1 种函数/);
    assert.equal(ma.match(/MA/g)?.length, 1);
    assert.match(ma, /筛选/);
    assert.match(ma, /CLOSE/);
    assert.doesNotMatch(ma, /调用|FILTER/);
    const ref = await explain('MA(CLOSE,5) > REF(CLOSE,1)', {
      plan_type: 'SIGNAL', variables: ['CLOSE'], functions: [{ name: 'MA' }, { name: 'REF' }],
    });
    for (const word of ['信号','使用 2 种函数','MA','REF']) assert.ok(ref.includes(word), word);
    const zero = await explain('CLOSE > OPEN', { plan_type: 'SORT', variables: ['CLOSE','OPEN'] });
    for (const word of ['排序','使用 0 种函数','CLOSE','OPEN']) assert.ok(zero.includes(word), word);
    const value = await explain('WEEK(CLOSE)', {
      plan_type: 'VALUE', variables: ['CLOSE'], functions: [{ name: 'WEEK' }],
      timeframes: [{ function: 'WEEK', timeframe: 'W', expression: 'CLOSE' }],
    });
    assert.match(value, /数值/);
    assert.match(value, /WEEK · W/);
    assert.match(await explain('CLOSE', { plan_type: 'FUTURE', variables: ['CLOSE'] }), /未知类别/);
    await card.getByText('未知类别').press('Enter');
    await card.getByText('FUTURE', { exact: true }).waitFor();
    const invalid = await explain('MA(CLOSE,)', { valid: false, error: '缺少周期', plan_type: 'VALUE' });
    assert.equal(invalid, '缺少周期');
    const legacy = await explain('C>O', { summary: '兼容规则解释' });
    assert.equal(legacy, '兼容规则解释');
  });
}

check('task-status-actions', async x => {
  const { p, state } = x;
  const job = await fixture(x);
  const cases = [
    ['CREATED','已创建','取消'], ['QUEUED','排队中','取消'], ['RUNNING','运行中','取消'],
    ['FAILED','失败','重试'], ['CANCELLED','已取消','重试'],
    ['SUCCESS','已完成'], [99,'未知状态'], [undefined,'—'],
  ];
  for (const group of [cases.slice(0, 5), cases.slice(5)]) {
    state.jobs = group.map(([status], i) => ({ ...task, id: 41 + i, status }));
    await p.goto('/strategies?tab=runs');
    for (const [i, [, label, action]] of group.entries()) {
      const row = p.locator('article.entry').filter({ hasText: '#' + (41 + i) });
      assert.equal((await row.locator('h3 .ant-tag').innerText()).trim(), label);
      const actions = row.getByRole('button', { name: /^(取\s*消|重\s*试)$/ });
      assert.deepEqual((await actions.allInnerTexts()).map(s => s.replace(/\s/g, '')), action ? [action] : []);
    }
    await p.goto('/strategies/7');
    for (const [i, [, label]] of group.entries()) {
      const row = p.locator('tr').filter({ hasText: '#' + (41 + i) }).first();
      assert.equal((await row.locator('.ant-tag').innerText()).trim(), label);
    }
  }
  for (const [status, label] of cases) {
    job.status = status;
    await p.goto('/backtests/41');
    assert.equal((await p.locator('.ant-tag').first().innerText()).trim(), label);
  }
});
