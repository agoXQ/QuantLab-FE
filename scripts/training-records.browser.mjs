import assert from 'node:assert/strict';
import { check } from './research-fixture.browser.mjs';

const sample = (security_name) => ({
  result_id: security_name, session_id: '1', security_name, symbol: '600000',
  profit_amount: -42, return_rate: -0.0042, start_trade_date: '2026-01-05',
});

async function records(p, query) {
  await p.route('**/api/v1/trainings/overview*', (route) =>
    route.fulfill({ json: { code: 0, data: { recent_records: [sample('仅概览记录')] } } }));
  await p.route('**/api/v1/trainings/records?*', async (route) => {
    const params = new URL(route.request().url()).searchParams;
    const result = await query(params);
    if (typeof result === 'number') {
      return route.fulfill({ status: result, json: { code: result, message: '读取失败' } });
    }
    const { items, total = items.length } = result;
    return route.fulfill({ json: { code: 0, data: { items }, meta: { total } } });
  });
  await p.goto('/trainings');
  const symbol = p.getByPlaceholder('如 600000', { exact: true });
  const form = p.locator('form').filter({ has: symbol });
  const submit = () => form.getByRole('button', { name: /查\s*询/ }).click();
  const reset = () => form.getByRole('button', { name: /重\s*置/ }).click();
  return { form, symbol, submit, reset };
}

check('training-filter', async ({ p, see }) => {
  const { form, symbol, submit, reset } = await records(p, params => ({
    items: params.has('only_win') || params.has('symbol') || params.has('source_strategy_id') || params.has('start_date')
      ? [] : [sample('亏损样本')],
  }));
  await see('亏损样本');
  await form.locator('.ant-select').click();
  await p.locator('.ant-select-item-option').filter({ hasText: '盈利' }).click();
  await submit();
  assert.match(await p.locator('.ant-table-placeholder').innerText(), /没有匹配的训练记录/);
  await reset();
  await see('亏损样本');
  await symbol.fill(' abc ');
  assert.equal(await p.getByText('亏损样本').count(), 1);
  await submit();
  await see('没有匹配的训练记录');
  await symbol.fill('   ');
  await submit();
  await see('亏损样本');
  await form.getByRole('spinbutton').fill('7');
  await submit();
  await see('没有匹配的训练记录');
  await reset();
  await see('亏损样本');
  const dates = form.locator('.ant-picker-input input');
  await dates.first().click();
  await dates.first().fill('2025-01-01');
  await dates.first().press('Enter');
  await dates.last().fill('2025-02-01');
  await dates.last().press('Enter');
  await submit();
  await see('没有匹配的训练记录');
});

check('training-failure', async ({ p, see }) => {
  let fail = true;
  const { symbol, submit } = await records(p, params => {
    if (!params.has('symbol')) return { items: [] };
    return fail ? 503 : { items: [sample('重试后记录')] };
  });
  await see('暂无训练记录，完成训练后可在这里复盘');
  await symbol.fill('abc');
  await submit();
  await see('训练记录加载失败');
  assert.equal(await p.getByText('仅概览记录').count(), 0);
  assert.equal(await p.getByText(/暂无训练记录|没有匹配的训练记录/).count(), 0);
  assert.equal(await symbol.inputValue(), 'abc');
  fail = false;
  await p.getByRole('button', { name: /重\s*试/ }).click();
  await see('重试后记录');
});

check('training-late', async ({ p, see }) => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const { symbol, submit, reset } = await records(p, async params => {
    if (params.get('symbol') === 'A') {
      await pending;
      return { items: [] };
    }
    return { items: [sample('有效记录')], total: 13 };
  });
  await see('有效记录');
  await symbol.fill('a');
  const request = p.waitForRequest(r => r.url().includes('symbol=A'));
  await submit();
  await request;
  await see('正在加载训练记录');
  assert.equal(await p.getByText(/暂无训练记录|没有匹配的训练记录|仅概览记录/).count(), 0);
  await reset();
  await see('有效记录');
  const late = p.waitForResponse(r => r.url().includes('symbol=A'));
  release();
  await late;
  await see('共 13 条训练记录');
  await see('有效记录');
});

check('training-pagination', async ({ p, see }) => {
  const pages = [];
  await records(p, params => {
    const page = Number(params.get('page'));
    pages.push(page);
    return { items: page === 1 ? [sample('第一页记录')] : [], total: pages.length === 1 ? 9 : 1 };
  });
  await see('共 9 条训练记录');
  await p.locator('.ant-pagination-item-2').click();
  await p.locator('.ant-pagination-item-1.ant-pagination-item-active').waitFor();
  await see('第一页记录');
  await see('共 1 条训练记录');
  assert.deepEqual(pages, [1, 2, 1]);
  assert.equal(await p.getByText(/暂无训练记录|没有匹配的训练记录/).count(), 0);
});

check('training-refresh', async ({ p, see }) => {
  const time = new Date('2026-12-01T08:00:00Z');
  await p.clock.setFixedTime(time);
  let failure;
  const { symbol, submit, reset } = await records(p, params => {
    if (params.has('symbol')) return { items: [] };
    return failure || { items: [sample('上次记录')] };
  });
  await see('上次记录');
  for (const status of [503, 403]) {
    await symbol.fill('abc');
    await submit();
    await see('没有匹配的训练记录');
    time.setSeconds(time.getSeconds() + 20);
    await p.clock.setFixedTime(time);
    failure = status;
    await reset();
    await see(status === 503 ? '更新失败，当前显示上次数据' : '无权查看训练记录');
    assert.equal(await p.getByText('上次记录').count(), status === 403 ? 0 : 1);
    failure = null;
    await p.getByRole('button', { name: /重\s*试/ }).click();
    await see('上次记录');
    await p.getByText('更新失败，当前显示上次数据').waitFor({ state: 'hidden' });
  }
});

check('training-account', async ({ p, see }) => {
  let account = '甲';
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const { symbol, submit } = await records(p, async params => {
    const owner = account;
    if (params.has('symbol')) await pending;
    return { items: [sample(owner + '的记录')] };
  });
  await see('甲的记录');
  await symbol.fill('old');
  const request = p.waitForRequest(r => r.url().includes('symbol=OLD'));
  await submit();
  await request;
  account = '乙';
  await p.evaluate(() => {
    const key = 'quantlab-auth';
    const auth = JSON.parse(localStorage.getItem(key));
    auth.state.userId = 72;
    const newValue = JSON.stringify(auth);
    localStorage.setItem(key, newValue);
    window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
  });
  await see('乙的记录');
  const late = p.waitForResponse(r => r.url().includes('symbol=OLD'));
  release();
  await late;
  assert.equal(await symbol.inputValue(), '');
  assert.equal(await p.getByText('甲的记录').count(), 0);
  await see('乙的记录');
});

check('training-expired', async ({ p }) => {
  await p.route('**/api/v1/users/token/refresh', route =>
    route.fulfill({ status: 401, json: { code: 30011 } }));
  await records(p, () => 401);
  await p.waitForURL(/\/login/);
  assert.equal(await p.getByText(/仅概览记录|暂无训练记录|没有匹配的训练记录/).count(), 0);
});
