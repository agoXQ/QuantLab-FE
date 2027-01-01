import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { chromium } from 'playwright';

const baseURL = process.env.QUANTLAB_BROWSER_URL || 'http://127.0.0.1:5173';
const browser = await chromium.launch();
after(() => browser.close());
const day = '2025-01-03';
const bad = 'CLOSE > MA(CLOSE,)';
const example = 'MA 缺少第二个参数，请填写周期，例如 MA(CLOSE,20)';
const diagnostic = (pos) => '[1000] ' + example + ' (pos:' + pos + ')';
const invalid = (pos) => ({
  status: 400,
  json: { error: '执行公式选股失败: evaluator_service: invalid formula [1004]: ' + diagnostic(pos) },
});
const success = (...codes) => ({
  json: {
    plan_type: 'FILTER',
    formula_profile: 'tdx_daily_v1',
    universe_size: codes.length,
    items: codes.map((stock_code) => ({
      stock_code,
      stock_name: '股票' + stock_code,
      exchange: 'SSE',
      selected: true,
    })),
  },
});

async function open(t, replies, query = '') {
  const page = await browser.newPage({ baseURL, viewport: { width: 1440, height: 960 } });
  t.after(() => page.close());
  page.setDefaultTimeout(6500);
  await page.addInitScript(() =>
    localStorage.setItem(
      'quantlab-auth',
      JSON.stringify({
        state: { accessToken: 'fixture', refreshToken: 'fixture', userId: 71, isAuthenticated: true },
        version: 0,
      }),
    ),
  );
  const calls = [];
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const body = request.postDataJSON();
    if (request.method() === 'POST') calls.push({ path, body });
    let data = { items: [] };
    if (path.endsWith('/strategies/7')) data = { strategy: { id: 7, title: '测试策略', author_id: 71 } };
    if (path.endsWith('/strategies/versions/12'))
      data = { version: { id: 12, strategy_id: 7, formula_text: 'C>O', formula_profile: 'tdx_daily_v1' } };
    if (path.endsWith('/strategies/7/signals')) data = { batch_id: 22, created: true };
    if (path.endsWith('/markets/calendar'))
      data.items = [day, '2025-01-02'].map((trade_date) => ({ trade_date, is_open: true }));
    if (path.endsWith('/formulas/validate')) {
      data = { valid: true, formula_profile: body.formula_profile };
      if (body.formula.includes('MA(CLOSE,)'))
        data = {
          ...data,
          valid: false,
          error: diagnostic(Buffer.byteLength(body.formula.split(',)')[0] + ',')),
        };
    }
    if (path.endsWith('/formulas/screen')) {
      const next = await replies.shift();
      if (next === 'timeout') return route.abort('timedout');
      return route.fulfill(next ?? { status: 500, json: { error: 'unexpected run' } });
    }
    if (path.endsWith('/formulas/library') && request.method() === 'POST')
      data = { formula: { id: 7, ...body } };
    await route.fulfill({ json: { code: 0, data } });
  });
  await page.goto('/formulas/screener' + query, { timeout: 25000 });
  const editor = page.locator('.cm-content').first();
  const run = page.getByLabel('开始选股', { exact: true });
  const date = page.getByLabel('选股交易日', { exact: true });
  await page.waitForFunction(() => document.querySelector('input[aria-label="选股交易日"]')?.value);
  const runCount = () => calls.filter((c) => c.path.endsWith('/screen')).length;
  return { page, editor, run, date, calls, runCount };
}

test('3.1 MA period shows the server guidance at the original line and column', async (t) => {
  const { page, editor, run } = await open(t, [invalid(17), invalid(17)]);
  for (const [text, position] of [
    [bad, /第 1 行第 18 列/],
    ['\n  ' + bad, /第 2 行第 20 列/],
  ]) {
    if (text.startsWith('\n')) {
      await editor.fill('');
      await editor.press('Enter');
      await page.keyboard.insertText(text.slice(1));
      assert.equal(await editor.locator('.cm-line').count(), 2);
    } else await editor.fill(text);
    await run.click();
    const alert = page.locator('.ant-alert').filter({ hasText: '选股失败' });
    await alert.waitFor();
    const message = await alert.innerText();
    assert.ok(message.includes(example), message);
    assert.match(message, position);
    assert.doesNotMatch(message, /evaluator_service|invalid formula|pos:/);
    assert.equal(await editor.innerText().then((s) => s.trim()), bad);
  }
});

test('3.1 timeout and 503 keep input and offer retry without a false diagnosis', async (t) => {
  const { page, editor, run } = await open(t, [
    { status: 503, json: { error: diagnostic(17) } },
    'timeout',
    success('600001'),
  ]);
  await editor.fill('C>O');
  for (let i = 0; i < 2; i++) {
    await run.click();
    const alert = page.locator('.ant-alert').filter({ hasText: '选股失败' });
    await alert.waitFor();
    assert.match(await alert.innerText(), /暂时无法|暂不可用/);
    assert.doesNotMatch(await alert.innerText(), /MA|第 .*行|pos:|语法/);
    assert.equal(await editor.innerText(), 'C>O');
    assert.equal(await page.getByText(/本次返回 0 只|上次结果/).count(), 0);
    assert.match(await run.innerText(), /重试选股/);
  }
  await run.click();
  await page.getByText('股票600001', { exact: true }).waitFor();
});

async function save(page, valid = true) {
  await page.getByRole('button', { name: '保存公式' }).click();
  await page.getByPlaceholder('例如：价量趋势').fill('自选测试');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^保\s*存$/ })
    .click();
  if (!valid) {
    await page.locator('.ant-message-error').filter({hasText:'MA 缺少第二个参数'}).waitFor();
    await page.getByRole('dialog').locator('.ant-modal-close').click();
    await page.getByRole('dialog').waitFor({state:'hidden'});
    return;
  }
  await page.getByText('选股公式已保存', { exact: true }).first().waitFor();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
}
test('3.2 save never replaces a failed run, corrections stay read-only until success', async (t) => {
  const { page, editor, run, calls, runCount } = await open(t, [success('600001'), invalid(17), success()]);
  const error = page.locator('.ant-alert').filter({ hasText: '选股失败' });
  const row = page.getByText('股票600001', { exact: true });
  await editor.fill('C>O');
  await run.click();
  await row.waitFor();
  await save(page);
  await page.locator('.screening-results tr[data-row-key] input[type=checkbox]').first().check();
  await editor.fill(bad);
  await run.click();
  await error.waitFor();
  await save(page, false);
  assert.equal(calls.filter(c => c.path.endsWith('/formulas/library')).length, 1);
  assert.match(await error.innerText(), /MA 缺少第二个参数/);
  await editor.fill('C>O');
  assert.equal(await error.count(), 0, 'the previous error belongs to the invalid input');
  await save(page);
  assert.equal(runCount(), 2);
  assert.equal(calls.filter((c) => c.path.endsWith('/formulas/library')).length, 2);
  assert.match(await page.locator('body').innerText(), /公式已修改，尚未重新选股/);
  assert.match(await page.locator('body').innerText(), /上次结果 · 只读.*2025-01-03.*返回 1 只/);
  assert.equal(await row.count(), 1);
  assert.equal(await page.getByText(/加入所选/).count(), 0);
  assert.ok(await page.getByText(/全部加入自选/).isDisabled());
  assert.equal(await page.getByText(/用此公式新建策略/).count(), 0);
  await run.click();
  await page
    .getByText(/本次返回 0 只/)
    .first()
    .waitFor();
  assert.equal(await row.count(), 0);
  assert.equal(runCount(), 3);
});

test('3.2 returning to original conditions and quote history cannot restore write access', async (t) => {
  const codes = Array.from({ length: 21 }, (_, i) => String(600001 + i));
  const { page, editor, run, calls } = await open(t, [success(...codes), success('600022')]);
  await editor.fill('C>O');
  await run.click();
  const add = page.getByText(/全部加入自选/);
  await add.click();
  await page.getByRole('dialog').waitFor();
  await editor.fill('C>O AND V>0', { force: true });
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  await editor.fill('C>O');
  assert.ok(await add.isDisabled(), 'A→B→A requires a fresh run');
  await page.getByRole('link', { name: '查看行情' }).first().click();
  await page.locator('.stock-board-back').click();
  await add.waitFor();
  assert.ok(await add.isDisabled());
  assert.equal(await page.getByText('用此公式新建策略').count(), 0);
  assert.ok(calls.every((c) => c.path === '/api/v1/admin/sql/access' || c.path.endsWith('/screen') || c.path.endsWith('/validate')));
  await run.click();
  await page.getByText('股票600022', { exact: true }).waitFor();
  assert.ok(await add.isEnabled());
});

for (const [name, reply, rerun] of [
  ['success before B runs', success('600001'), false],
  ['failure after B succeeds', invalid(17), true],
  [
    'date rejection after B succeeds',
    { status: 400, json: { reason: 'INVALID_SCREEN_DATE', error: '日期失效' } },
    true,
  ],
  ['success after B succeeds', success('600001'), true],
])
  test('3.2 ignore late ' + name, async (t) => {
    const a = Promise.withResolvers();
    t.after(() => a.resolve(reply));
    const { page, editor, run, date } = await open(t, [a.promise, success('600002')]);
    await editor.fill('C>O');
    const sent = page.waitForRequest('**/formulas/screen');
    await run.click();
    const request = await sent;
    await editor.fill('C<O');
    assert.doesNotMatch(await page.locator('body').innerText(), /正在选股/);
    if (rerun) {
      await run.click();
      await page.getByText('股票600002', { exact: true }).waitFor();
    }
    a.resolve(reply);
    await (await request.response()).finished();
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    const text = await page.locator('body').innerText();
    assert.equal(await date.inputValue(), day);
    assert.doesNotMatch(text, /股票600001|选股失败|日期失效/);
    assert.match(text, rerun ? /股票600002/ : /公式已修改，尚未重新选股/);
  });

test('3.2 owned runs and restored results no longer offer signal tracking', async (t) => {
  const { page, editor, run, calls } = await open(
    t,
    [success('600001'), success('600002')],
    '?strategy_id=7&version_id=12',
  );
  await page.getByText('使用策略版本选股').waitFor();
  await run.click();
  const track = page.getByRole('button', { name: '保存本次选股并跟踪' });
  await page.getByText('股票600001', { exact: true }).waitFor();
  assert.equal(await track.count(), 0);
  await editor.fill('C>O ');
  assert.equal(await track.count(), 0);
  await editor.fill('C>O');
  await run.click();
  await page.getByText('股票600002', { exact: true }).waitFor();
  assert.equal(await track.count(), 0);
  assert.equal(await page.getByText('查看信号跟踪').count(), 0);
  assert.equal(calls.filter((c) => c.path.includes('/signals')).length, 0);
});

test('3.2 the first request cannot clear the next request’s lock', async (t) => {
  const a = Promise.withResolvers();
  const b = Promise.withResolvers();
  t.after(() => {
    a.resolve(success());
    b.resolve(success());
  });
  const { page, run, editor, runCount } = await open(t, [a.promise, b.promise]);
  const first = page.waitForRequest('**/formulas/screen');
  await run.click();
  const request = await first;
  await editor.fill('C>O');
  const second = page.waitForRequest('**/formulas/screen');
  await run.click();
  await second;
  a.resolve(invalid(17));
  await (await request.response()).finished();
  await run.evaluate((button) => button.click());
  assert.equal(runCount(), 2);
  assert.match(await run.innerText(), /正在选股/);
  b.resolve(success('600022'));
  await page.getByText('股票600022', { exact: true }).waitFor();
  assert.equal(runCount(), 2);
});
