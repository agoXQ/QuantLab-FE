import assert from 'node:assert/strict';
import { check, tdx } from './research-fixture.browser.mjs';

const formula = (id, name) => ({
  id, name, expression: 'C > O', rule_type: 'stock_select', formula_profile: tdx,
});
const query = (p) => p.getByPlaceholder('搜索公式名称、表达式');
const empty = (p) => p.locator('.hub .ant-empty');
const retry = (p) => p.locator('.hub .ant-alert button');
const ok = (r, data) => r.fulfill({ json: { code: 0, data } });
const fail = (r, status = 503) => r.fulfill({ status, json: { code: 1, message: 'fixture' } });

async function library(p, rows = []) {
  const state = { rows, calls: [], deletes: 0 };
  await p.route('**/api/v1/formulas/library*', async r => {
    const params = Object.fromEntries(new URL(r.request().url()).searchParams);
    state.calls.push(params);
    if (state.respond) return state.respond(r, params);
    const matches = state.rows.filter(f =>
      (!params.rule_type || params.rule_type === f.rule_type) && f.name.includes(params.q || ''));
    const start = Number(params.offset);
    return ok(r, { total: matches.length, items: matches.slice(start, start + Number(params.limit)) });
  });
  await p.route('**/api/v1/formulas/library/*', async r => {
    assert.equal(r.request().method(), 'DELETE');
    state.deletes++;
    state.rows = state.rows.filter(f => !r.request().url().endsWith('/' + f.id));
    return r.fulfill({ status: 204 });
  });
  return state;
}

async function remove(p, target = p) {
  await target.getByRole('button', { name: '删除公式' }).click();
  await p.locator('.ant-popconfirm .ant-btn-primary').click();
}

check('empty personal and public libraries have separate guidance', async ({ p, btn }) => {
  await library(p);
  await p.goto('/formulas');
  await empty(p).waitFor();
  assert.equal(await empty(p).innerText(), '还没有公式');
  await query(p).fill('  ');
  await btn('公式广场').click();
  await empty(p).waitFor();
  assert.equal(await empty(p).innerText(), '暂无公开公式或可用示例');
  assert.equal(await btn('清空筛选').count(), 0);
  await btn('我的公式').click();
  const create = p.getByRole('button', { name: /新建公式$/ });
  assert.equal(await create.count(), 1);
  await create.click();
  await p.getByRole('dialog', { name: '新建公式' }).waitFor();
  assert.equal(await p.getByRole('dialog').count(), 1);
});

check('keyword, category, reset and late results stay in the active library', async ({ p, btn, see }) => {
  const state = await library(p, [formula(1, '云端一')]);
  await p.goto('/formulas');
  await see('云端一');
  await btn('公式广场').click();
  await see('云端一');
  await btn('买入').click();
  await see('没有匹配的公式');
  await query(p).fill('无匹配');
  assert.equal(await empty(p).count(), 0, 'old empty result during debounce');
  await btn('清空筛选').click();
  await see('云端一');
  assert.equal(await query(p).inputValue(), '');
  assert.equal(await btn('全部').getAttribute('aria-pressed'), 'true');
  assert.equal(await btn('公式广场').getAttribute('aria-selected'), 'true');
  assert.equal(state.calls.at(-1).offset, '0');
  assert.equal(state.calls.at(-1).scope, 'public');
  assert.equal(state.calls.at(-1).q, '');
  assert.ok(!state.calls.at(-1).rule_type);

  const gate = Promise.withResolvers();
  state.respond = async (r, { q }) => {
    if (q === 'slow') {
      await gate.promise;
      return ok(r, { total: 0, items: [] });
    }
    return ok(r, { total: 1, items: [formula(3, '新请求')] });
  };
  const started = p.waitForRequest(r => new URL(r.url()).searchParams.get('q') === 'slow');
  await query(p).fill('slow');
  await started;
  await see('加载中');
  await query(p).fill('fast');
  await see('新请求');
  gate.resolve();
  await p.waitForFunction(() => document.querySelector('#formula-results small').textContent === '1 个公式');
  assert.equal(await empty(p).count(), 0);
  assert.match(await p.locator('article.entry').innerText(), /新请求/);
});

check('local drafts and compatible examples remain separate', async ({ p, btn, see }) => {
  await library(p);
  await p.addInitScript(row => localStorage.setItem('ql-formula-drafts-71', JSON.stringify([row])),
    formula('temp-1', '设备公式'));
  await p.route('**/api/v1/formulas/examples', r => ok(r, { items: [
    { ...formula(1, ''), title: '有效示例' },
    { ...formula(2, ''), title: '失效示例', expression: 'BADFUNC(C)' },
  ] }));
  await p.goto('/formulas');
  await see('设备公式');
  await see('本机暂存');
  await btn('公式广场').click();
  await see('有效示例');
  assert.equal(await p.locator('article.entry').count(), 1);
  assert.match(await p.locator('article.entry').innerText(), /平台示例/);
  assert.equal(await empty(p).count(), 0);
  await query(p).fill('设备');
  await see('没有匹配的公式');
  await btn('清空筛选').click();
  await see('有效示例');
});

for (const [path, label] of [['examples', '平台示例'], ['functions', '函数目录']]) {
  check('public ' + path + ' failure is not an empty result and retries independently', async ({ p, btn, see }) => {
    const state = await library(p);
    const read = { examples: 0, functions: 0 };
    let broken = true;
    for (const key of Object.keys(read)) {
      await p.route('**/api/v1/formulas/' + key + '*', r => {
        read[key]++;
        if (key === path && broken) return fail(r);
        return ok(r, key === 'examples'
          ? { items: [{ ...formula(1, ''), title: '恢复示例' }] }
          : { formula_profile: tdx, functions: [] });
      });
    }
    await p.goto('/formulas');
    await btn('公式广场').click();
    await retry(p).waitFor();
    assert.equal(await empty(p).count(), 0, 'failed source cannot prove an empty collection');
    assert.match(await p.locator('.hub .ant-alert').innerText(), new RegExp(label));
    const other = path === 'examples' ? 'functions' : 'examples';
    const previous = [read[other], state.calls.length];
    broken = false;
    await retry(p).click();
    await see('恢复示例');
    assert.deepEqual([read[other], state.calls.length], previous);
  });
}

check('delete last page, failed refresh, retry and restore nearest page', async ({ p, btn, see }) => {
  const state = await library(p, Array.from({ length: 6 }, (_, i) => formula(i + 1, '测试' + (i + 1))));
  await p.goto('/formulas');
  await see('测试1');
  await query(p).fill('测试');
  await p.waitForResponse(r => new URL(r.url()).searchParams.get('q') === '测试');
  await btn('下一页').first().click();
  await see('测试6');
  state.respond = r => fail(r);
  await remove(p);
  await retry(p).waitFor();
  await see('上次');
  assert.equal(await empty(p).count(), 0);
  assert.equal(state.calls.at(-1).offset, '5');
  state.respond = null;
  await retry(p).click();
  await see('测试1');
  await see('5 个公式');
  assert.deepEqual(state.calls.slice(-2).map(x => x.offset), ['5', '0']);
  assert.equal(state.deletes, 1);
  assert.equal(await query(p).inputValue(), '测试');
});

check('deleting the only formula does not suggest clearing filters', async ({ p, see }) => {
  const state = await library(p, [formula(1, '最后公式')]);
  await p.goto('/formulas');
  await see('最后公式');
  await remove(p);
  await empty(p).waitFor();
  assert.equal(await empty(p).innerText(), '还没有公式');
  assert.equal(state.deletes, 1);
});

check('library outage retains matching drafts and retry keeps the criteria', async ({ p, btn, see }) => {
  await p.addInitScript(row => localStorage.setItem('ql-formula-drafts-71', JSON.stringify([row])),
    formula('temp-1', '本地选股'));
  const state = await library(p, [formula(1, '云端选股')]);
  await p.goto('/formulas');
  await see('云端选股');
  state.respond = r => fail(r);
  await btn('选股').click();
  await retry(p).waitFor();
  assert.match(await p.locator('.hub .ant-alert').innerText(), /我的公式/);
  assert.match(await p.locator('article.entry').innerText(), /本地选股/);
  assert.equal(await empty(p).count(), 0);
  state.respond = null;
  await retry(p).click();
  await see('云端选股');
  assert.equal(state.calls.at(-1).rule_type, 'stock_select');
  assert.equal(await p.locator('article.entry').count(), 2);
});

check('forbidden refetch hides cached data and local drafts', async ({ p, see }) => {
  const state = await library(p, [formula(1, '私有云端')]);
  await p.addInitScript(row => localStorage.setItem('ql-formula-drafts-71', JSON.stringify([row])),
    formula('temp-1', '设备公式'));
  await p.goto('/formulas');
  await see('设备公式');
  state.respond = r => fail(r, 403);
  await remove(p, p.locator('article.entry').filter({ hasText: '私有云端' }));
  await p.locator('.ant-alert').first().waitFor();
  assert.equal(await p.locator('article.entry').count(), 0);
  assert.equal(await empty(p).count(), 0);
  state.respond = null;
  await p.locator('.ant-alert button').click();
  await see('设备公式');
  assert.equal(await p.locator('article.entry').count(), 1);
});

check('expired session redirects without presenting an empty library', async ({ p }) => {
  const state = await library(p);
  state.respond = r => fail(r, 401);
  await p.route('**/users/token/refresh', r => fail(r, 401));
  await p.goto('/formulas');
  await p.waitForURL('**/login?*');
  assert.equal(new URL(p.url()).searchParams.get('next'), '/formulas');
  assert.equal(await p.locator('.hub').count(), 0);
});

check('switch accounts during request never mixes drafts or rows', async ({ p, see }) => {
  const state = await library(p);
  const gate = Promise.withResolvers();
  state.respond = async r => {
    const original = r.request().headers().authorization === 'Bearer fixture';
    if (original) await gate.promise;
    return ok(r, { items: [formula(1, original ? '甲的云端' : '乙的云端')], total: 1 });
  };
  await p.addInitScript(row => localStorage.setItem('ql-formula-drafts-71', JSON.stringify([row])),
    formula('temp-1', '甲的设备'));
  await p.goto('/formulas');
  await see('甲的设备');
  await p.evaluate(() => {
    const key = 'quantlab-auth';
    const current = JSON.parse(localStorage.getItem(key));
    Object.assign(current.state, { userId: 72, accessToken: 'second', refreshToken: 'second' });
    const newValue = JSON.stringify(current);
    localStorage.setItem(key, newValue);
    window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
  });
  await see('乙的云端');
  gate.resolve();
  await see('1 个公式');
  assert.equal(await p.getByText(/甲的/).count(), 0);
});

check('offline search waits and resumes with the new criteria', async ({ p, see }) => {
  await library(p, [formula(1, '恢复结果')]);
  await p.goto('/formulas');
  await see('恢复结果');
  await p.context().setOffline(true);
  await query(p).fill('恢复');
  await see('等待网络恢复');
  assert.equal(await empty(p).count(), 0);
  await p.context().setOffline(false);
  await see('恢复结果');
  assert.equal(await query(p).inputValue(), '恢复');
});
