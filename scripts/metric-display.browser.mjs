import assert from 'node:assert/strict';
import { check } from './research-fixture.browser.mjs';

const green = 'rgb(22, 199, 132)', red = 'rgb(234, 57, 67)', neutral = 'rgb(139, 148, 158)';
const color = (loc) => loc.evaluate((el) => getComputedStyle(el).color);
const ranking = (items) => ({ json: { code: 0, data: { items } } });

check('ranking-metrics', async ({ p }) => {
  await p.route('**/api/v1/rankings?*', (r) =>
    r.fulfill(ranking([
      { rank: 1, strategy_id: 7, strategy_name: '策略甲', score: 85.4, total_return: 0.092,
        max_drawdown: new URL(r.request().url()).searchParams.get('period') === '1' ? 0.04 : 0.146 },
      { rank: 2, strategy_id: 8, strategy_name: '策略乙', score: 10, total_return: -0.05, max_drawdown: null },
    ])));
  await p.route('**/api/v1/rankings/trainings?*', (r) =>
    r.fulfill(ranking([
      { rank: 1, user_id: 1, username: '全亏', training_count: 2, best_single_profit: -5, max_drawdown: 0.146 },
      { rank: 2, user_id: 2, username: '省略零', training_count: 1 },
      { rank: 3, user_id: 3, username: '无成绩', training_count: 0, max_drawdown: 0 },
    ])));
  await p.goto('/rankings');
  const exact = (s) => p.getByText(s, { exact: true });
  await exact('策略甲').waitFor();
  const row = (s) => p.locator('tbody tr').filter({ hasText: s });
  assert.equal(await row('策略甲').locator('td').nth(6).innerText(), '14.60%');
  assert.equal(await color(exact('14.60%')), neutral);
  assert.equal(await color(exact('+9.20%')), green);
  assert.equal(await row('策略乙').locator('td').nth(6).innerText(), '—');
  for (const type of ['收益', '夏普', '胜率', '回撤', '综合']) {
    await p.locator('.ant-segmented').getByText(type, { exact: true }).click();
    await exact('策略甲').waitFor();
    assert.equal(await p.locator('thead th').nth(3).innerText(), (type === '回撤' ? '回撤控制' : type) + '评分');
    assert.equal(await row('策略甲').locator('td').nth(3).innerText(), '85.4');
  }
  await exact('日榜').click();
  await exact('4.00%').waitFor();
  await p.locator('thead').getByText('累计收益', { exact: true }).click();
  assert.match(await p.locator('tbody tr.ant-table-row').first().innerText(), /策略乙/);
  await exact('训练排行').click();
  await exact('全亏').waitFor();
  assert.equal(await color(exact('14.60%')), neutral);
  assert.equal(await color(exact('-5.00')), red);
  assert.equal(await row('省略零').locator('td').nth(6).innerText(), '0.00%');
  assert.equal(await row('省略零').locator('td').nth(7).innerText(), '0.00');
  assert.equal(await row('无成绩').locator('td').nth(7).innerText(), '—');
});

check('personal-metrics', async ({ p }) => {
  const record = (n) => n == null ? null : {
    security_name: '样例', profit_amount: n, return_rate: n / 100, start_trade_date: '2026-12-01',
    end_trade_date: '2026-12-10',
  };
  let summary;
  await p.route('**/api/v1/trainings/overview?*', (r) => r.fulfill({ json: { code: 0, data: { summary } } }));
  const cards = p.locator('.training-highlights');
  for (const [a, b, expected, tone] of [
    [-5, -20, ['-5.00', '-20.00'], red],
    [8, 3, ['+8.00', '+3.00'], green],
    [0.004, -0.004, ['0.00', '0.00'], neutral],
    [null, null, ['—', '—'], null],
  ]) {
    summary = { best_record: record(a), worst_record: record(b), sample_count: tone ? 2 : 0 };
    const loaded = p.waitForResponse('**/api/v1/trainings/overview?*');
    await p.goto('/trainings');
    await loaded;
    if (tone) await cards.getByText('样例').first().waitFor();
    assert.deepEqual(await cards.locator('dt').allTextContents(), ['最佳单局', '最差单局']);
    for (const [i, text] of expected.entries()) {
      const dd = cards.locator('dd').nth(i);
      if (!tone) {
        assert.equal(await dd.innerText(), text);
        continue;
      }
      assert.equal(await color(dd.getByText(text, { exact: true })), tone);
      assert.equal(await color(dd.getByText(text + '%', { exact: true })), tone);
      assert.equal(await dd.locator('time').first().innerText(), '2026-12-01');
    }
  }
});
