import assert from 'node:assert/strict';
import { check, tdx } from './research-fixture.browser.mjs';

const original = { id: 12, strategy_id: 7, version_no: 'v1', formula_profile: tdx, formula_text: 'C>O' };
const latest = { ...original, id: 24, version_no: 'V2' };

check('strategy-version-links', async ({ p, state, see }) => {
  state.versions = [latest, original];
  state.jobs = [{ id: 9, user_id: 71, strategy_id: 7, version_id: 12, status: 'COMPLETED' }];
  await p.route('**/api/v1/strategies/versions/12', r =>
    r.fulfill({ json: { code: 0, data: { version: original } } }));
  const row = p.getByRole('button', { name: '切换到 v1' });
  for (const [action, path] of [['回测', '/strategies/7/backtest'], ['选股', '/formulas/screener'], ['训练', '/trainings']]) {
    await p.goto('/strategies/7');
    await row.waitFor();
    assert.equal(await row.locator('..').locator('.vername').innerText(), 'v1');
    await row.click();
    await p.waitForURL('**/strategies/7?version_id=12');
    assert.equal(await row.getAttribute('aria-pressed'), 'true');
    await p.locator('.records .context').getByText('v1', { exact: true }).waitFor();
    await see('关联回测');
    await see('#9');
    assert.equal(await p.getByText(/vv1/i).count(), 0);
    await p.getByRole('button', {name: 'v1 操作'}).click();
    await p.getByRole('menuitem', { name: action, exact: true }).click();
    await p.waitForURL(url => url.pathname === path && url.searchParams.get('version_id') === '12');
    if (action === '回测') await p.locator('.ant-select').getByText('v1', { exact: true }).waitFor();
    if (action === '选股') await see('来源：测试策略 · v1');
    if (action === '训练') await see(/版本.*v1.*手动买卖/);
    assert.equal(await p.getByText(/vv1/i).count(), 0);
  }
});

check('strategy-version-fallbacks', async ({ p, state, see, count }) => {
  state.versions = [
    { ...latest, version_no: 'value-A' },
    { ...original, version_no: '', can_view_formula: false, formula_text: 'PRIVATE_RULE' },
  ];
  await p.goto('/strategies/7/backtest?version_id=12');
  await see(/暂无权限查看/);
  assert.equal(await p.getByText('PRIVATE_RULE').count(), 0);
  await see('版本 #12');
  await p.goto('/strategies/7/backtest?version_id=404');
  await see(/链接中的策略版本不可用/);
  assert.equal(await p.getByText('value-A').count(), 0);
  assert.equal(count('/backtests'), 0);
  await p.goto('/strategies/7');
  await see('value-A');
  assert.equal(await p.getByText('v12', { exact: true }).count(), 0);
});

check('strategy-version-scope', async ({ p, see }) => {
  await p.route('**/api/v1/strategies/versions/12', r => r.fulfill({
    json: { code: 0, data: { version: { ...original, strategy_id: 8, version_no: 'foreign-label' } } },
  }));
  for (const path of ['/trainings', '/formulas/screener']) {
    const loaded = p.waitForResponse('**/api/v1/strategies/versions/12');
    await p.goto(path + '?strategy_id=7&version_id=12');
    await loaded;
    await see(/测试策略/);
    assert.doesNotMatch(await p.locator('body').innerText(), /foreign-label|版本 #12/);
  }
});
