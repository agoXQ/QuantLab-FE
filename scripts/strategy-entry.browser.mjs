import assert from 'node:assert/strict';
import { check, edit, tdx } from './research-fixture.browser.mjs';

const entry = '/portfolios/new';
const candidate = (id, version = 'v1') => ({
  kind: 'strategy', id, name: '策略' + id, version, version_id: id + 10,
});

check('picker-login', async ({ p, calls }) => {
  await p.goto('/welcome');
  await p.evaluate(() => localStorage.setItem('quantlab-auth', JSON.stringify({ state: {}, version: 0 })));
  await p.goto(entry);
  await p.waitForURL('**/login?*');
  assert.equal(new URL(p.url()).searchParams.get('next'), entry);
  assert.ok(!calls.some(({ path }) => path === '/research/assets' || path.startsWith('/portfolios')));
  await p.route('**/api/v1/users/login', (r) =>
    r.fulfill({ json: { code: 0, data: { access_token: 'fixture', refresh_token: 'fixture', user_id: 71 } } }),
  );
  await p.locator('#email').fill('fixture@example.com');
  await p.locator('#password').fill('fixture-local');
  await p.locator('button[type=submit]').click();
  await p.waitForURL('**/portfolios/new');
  await p.getByLabel('组合名称').waitFor();
});

check('picker', async ({ p, btn, see, count }) => {
  const requests = [];
  let fault = '', saved;
  await p.route('**/api/v1/research/assets?*', async (route) => {
    const { scope, q, cursor, limit, kind } = Object.fromEntries(new URL(route.request().url()).searchParams);
    requests.push({ scope, q, cursor, limit, kind });
    if (cursor === '') return route.fulfill({ status: 400, json: { message: '游标无效' } });
    const own = [candidate(1, 'V1'), candidate(2, 1), candidate(4, ''), { ...candidate(5), version_id: 0 }];
    const filler = Array.from({ length: 99 }, (_, i) => ({ ...candidate(i + 6), name: '策略样本' + i }));
    const square = [candidate(2), ...filler, candidate(3, 'v2')];
    const all = fault === 'empty' ? [] : (scope === 'mine' ? own : square).filter((a) => a.name.includes(q));
    const start = Number(cursor), end = start + Number(limit);
    if (fault === 'late' && start > 0) return route.fulfill({ status: 503, json: { message: '失败' } });
    const data = {
      items: all.slice(start, end),
      next_cursor: fault === 'loop' ? cursor : end < all.length ? String(end) : '',
      warnings: fault === 'labels' ? ['版本'] : ['回测'],
    };
    await route.fulfill({ json: { code: 0, data } });
  });
  await p.route('**/api/v1/strategies/*', (r) => {
    const id = Number(r.request().url().split('/').at(-1));
    return r.fulfill({ json: { code: 0, data: { strategy: { id, title: '策略' + id } } } });
  });
  await p.route('**/api/v1/portfolios/10', (r) =>
    r.fulfill({ json: { code: 0, data: { portfolio: { owner_id: 71, name: saved.name, draft_version: 1 } } } }),
  );
  await p.route('**/api/v1/strategies/*/versions', (r) => {
    const id = Number(r.request().url().split('/').at(-2));
    return r.fulfill({ json: { code: 0, data: { items: [
      { id: id + 10, version_no: id === 3 ? 'v2' : 'vv1' }, { id: id + 110, version_no: 'v3' },
    ] } } });
  });
  await p.route('**/api/v1/portfolios/versions', async (r) => {
    saved = r.request().postDataJSON();
    if (saved.members[1].version_id === 13) {
      return r.fulfill({ status: 400, json: { code: 10001, message: '第 2 个成员版本不可用，请重新选择' } });
    }
    await r.fulfill({ json: { code: 0, data: { portfolio_id: 10, version: 1 } } });
  });
  await p.goto(entry);
  const name = p.getByLabel('组合名称');
  await name.fill('均衡组合');
  assert.deepEqual(requests.filter((r) => !r.q).slice(0, 2).map((r) => r.cursor), ['0', '0']);
  const search = p.locator('.box .ant-select').first().getByRole('combobox');
  const option = (n) => p.locator('.ant-select-item-option:visible').filter({ hasText: '策略' + n + ' ·' });
  await search.click();
  await option(1).waitFor();
  assert.equal(await option(1).innerText(), '策略1 · v1');
  assert.equal(await option(2).count(), 1);
  assert.equal(await option(2).innerText(), '策略2 · v1');
  for (const id of [4, 5]) assert.equal(await option(id).count(), 0);
  assert.ok(requests.some((r) => r.scope === 'square' && r.cursor === '100' && r.limit === '100' && r.kind === 'strategy'));
  await option(1).click();
  await p.locator('.member').getByText('v1', { exact: true }).waitFor();
  await btn('保存版本').click();
  await see(/至少选择两个/);
  await search.fill('策略3');
  await option(3).click();
  await btn('等权分配').click();
  await see('权重合计 100%');
  await search.fill('不存在');
  await see('未找到匹配策略');
  await search.fill('');
  await option(2).waitFor();
  assert.equal(await option(1).count(), 0);
  for (const [mode, term] of [['loop', '策'], ['labels', '策略2'], ['late', '策略']]) {
    fault = mode;
    await search.fill(term);
    await see(/候选未加载完整/);
    assert.equal(await p.getByText('未找到匹配策略').count(), 0);
  }
  fault = '';
  await btn('重试加载候选').click();
  await search.click();
  await option(2).waitFor();
  assert.equal(await search.inputValue(), '策略');
  await p.keyboard.press('Escape');
  assert.equal(await name.inputValue(), '均衡组合');
  await btn('组合风控').click();
  await p.getByLabel('组合最大回撤').fill('10');
  await btn('保存版本').click();
  await see('第 2 个成员版本不可用，请重新选择');
  assert.deepEqual(saved.members.map((m) => [m.strategy_id, m.version_id, m.weight_units]), [[1, 11, 500000], [3, 13, 500000]]);
  assert.equal(saved.drawdown_units, 100000);
  assert.equal(saved.rebalance, 'monthly');
  await btn('策略选择').click();
  await p.locator('.member .ant-select').nth(1).click();
  await p.locator('.ant-select-item-option:visible').filter({ hasText: 'v3' }).click();
  await btn('保存版本').click();
  await p.waitForURL('**/portfolios/10');
  assert.equal(saved.members[1].version_id, 113);
  assert.equal(count('/backtests') + count('/publish'), 0);
  fault = 'empty';
  await p.goto(entry);
  await search.click();
  await see(/尚无可用版本/);
});

check('empty-rule', async ({ p, btn, count }) => {
  await p.goto(edit);
  await p.locator('#title').fill('空白策略');
  await btn('买入').click();
  await btn('策略回测').click();
  assert.equal(await btn('选股').getAttribute('aria-pressed'), 'true', '空白规则先定位到选股');
  assert.equal(await btn('运行回测').count(), 0);
  assert.equal(count('/versions') + count('/backtests'), 0);
});

check('draft-decision', async ({ p, btn, see }) => {
  await p.goto(edit);
  const editor = p.locator('#rule-formula_text .cm-content');
  await editor.fill('CLOSE > 88');
  await see(/已暂存到本机/);
  await p.reload();
  await btn('恢复本机草稿').waitFor();
  assert.equal(await btn('使用此公式').count(), 0);
  await btn('恢复本机草稿').click();
  assert.equal(await editor.innerText(), 'CLOSE > 88');
  assert.equal(await btn('使用此公式').count(), 0);
  await p.reload();
  await btn('从空白开始').click();
  for (const width of [360, 851, 1366]) {
    await p.setViewportSize({ width, height: 840 });
    await btn('使用此公式').waitFor();
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '示例横溢 ' + width);
  }
  await btn('使用此公式').press('Enter');
  await p.locator('.st-overview').first().getByText(/MA\(CLOSE,20\)/).waitFor();
});

check('example', async ({ p, btn, see, state, count }) => {
  await p.goto(edit);
  await p.locator('#title').fill('示例测试');
  const editor = p.locator('#rule-formula_text .cm-content');
  const apply = btn('使用此公式');
  assert.equal(await apply.count(), 1, '空白选股槽提供显式示例入口');
  await see('示例，尚未应用');
  await apply.click();
  assert.equal((await editor.innerText()).replace(/\s+/g, ''), 'CLOSE>MA(CLOSE,20)ANDVOL>MA(VOL,5)');
  assert.equal(await apply.count(), 0);
  const formula = 'CLOSE > MA(CLOSE,30) AND VOL > MA(VOL,5)';
  await editor.fill(formula);
  await p.locator('.st-overview').first().getByText(formula).waitFor();
  await btn('买入').click();
  await btn('选股').click();
  assert.equal(await editor.innerText(), formula);
  await editor.fill('  ');
  await apply.waitFor();
  await btn('策略回测').click();
  assert.equal(await btn('运行回测').count(), 0);
  await apply.click();
  state.invalid = true;
  await editor.fill('CLOSE > MA(CLOSE,)');
  await btn('保存版本').first().click();
  await see(/错误表达式/);
  assert.equal(await editor.innerText(), 'CLOSE > MA(CLOSE,)');
  assert.equal(await apply.count(), 0);
  state.invalid = false;
  await editor.fill(formula);
  await btn('策略回测').click();
  await btn('运行回测').waitFor();
  await p.keyboard.press('Escape');
  await btn('运行回测').waitFor({ state: 'hidden' });
  assert.equal(count('/strategies') + count('/versions') + count('/backtests') + count('/publish'), 0);
  const posts = [];
  await p.route('**/api/v1/backtests/42', (r) => {
    const job = { ...posts[0], id: 42, user_id: 71, status: 'RUNNING' };
    return r.fulfill({ json: { code: 0, data: { job } } });
  });
  await p.route('**/api/v1/backtests', (r) => {
    if (r.request().method() !== 'POST') return r.fallback();
    posts.push(r.request().postDataJSON());
    return r.fulfill({ json: { code: 0, data: { job_id: 42 } } });
  });
  await btn('策略回测').click();
  await btn('运行回测').click();
  await btn('保存并运行').click();
  await see('任务 #42');
  assert.equal(posts.length, 1);
  assert.equal(state.versions.length, 1);
  assert.equal(state.versions[0].formula_text, formula);
  assert.equal(posts[0].version_id, state.versions[0].id);
});

for (const type of ['stock_select', 'ranking_rule']) {
  check('seed-' + type, async ({ p, btn, state }) => {
    const expression = type === 'stock_select' ? 'CLOSE > 8' : 'VOL / MA(VOL,5)';
    const row = { id: 1, name: '引用公式', expression, rule_type: type, formula_profile: tdx };
    await p.route('**/api/v1/formulas/library?*', (r) =>
      r.fulfill({ json: { code: 0, data: { items: [row], total: 1 } } }),
    );
    await p.goto('/formulas');
    await btn('用于新策略').click();
    await p.locator('#title').fill('引用');
    await btn('选股').click();
    if (type === 'ranking_rule') await btn('使用此公式').click();
    assert.equal(await btn('使用此公式').count(), 0);
    await btn('保存版本').first().click();
    await p.waitForURL('**/7/edit*');
    assert.equal(state.versions[0][type === 'ranking_rule' ? type : 'formula_text'], expression);
    await p.locator('#title').waitFor();
    assert.equal(await btn('使用此公式').count(), 0);
  });
}
