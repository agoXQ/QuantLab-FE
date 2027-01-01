import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
let browser;
before(async () => {
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
});
const settlement = {
  date: '2026-12-21',
  return_rate: '0.01',
  daily_pnl: '-1000.00',
  equity: '101000.00',
  max_drawdown: '0.01',
};
const seasons = ['2', '1'].map((id) => ({
  season_id: id,
  title: id === '1' ? '春季挑战' : '新春月赛',
  start_date: '2030-0' + id + '-02',
  end_date: '2030-0' + id + '-29',
  deadline: '2030-0' + id + '-02T09:30:00+08:00',
  kind: id === '1' ? 'manual' : 'monthly',
  status: 'scheduled',
  phase: 'registration',
  can_register: true,
  rules: '佣金万三',
  capital: '1000000.00',
}));
async function fixture(t, path, full = false) {
  const page = await browser.newPage({
    baseURL: process.env.QUANTLAB_BROWSER_URL || 'http://127.0.0.1:5269',
    viewport: { width: 1600, height: 900 },
  });
  t.after(() => page.close());
  page.setDefaultTimeout(3500);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.addInitScript(() =>
    localStorage.setItem(
      'quantlab-auth',
      JSON.stringify({ state: { accessToken: 'fixture', userId: 71, isAuthenticated: true }, version: 0 }),
    ),
  );
  let rows = Array.from({ length: 12 }, (_, i) => ({
    account_id: String(12 - i),
    title: '低估值趋势策略与超长标题测试' + i,
    version_no: 'v1',
    status: i > 5 ? 'withdrawn' : 'active',
    mode: i > 5 ? 'contest' : 'private',
    settlement: i === 1 ? null : settlement,
    positions: [],
    first_close: '2026-12-18T15:00:00+08:00',
  }));
  let published = false;
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request(),
      u = new URL(req.url()),
      op = u.pathname.split('/forward/')[1] || '';
    const ok = (data) => route.fulfill({ json: { code: 0, data, meta: { forward_filtered: true } } });
    if (op === 'accounts') {
      let items = rows.filter((a) => (a.status === 'active') === (u.searchParams.get('group') !== 'stopped'));
      return ok({
        items,
        counts: { tracking: 6, stopped: rows.length - 6 },
        quota: { used: full ? 10 : 6, limit: 10 },
      });
    }
    if (op.endsWith('/remove')) {
      rows = rows.filter((a) => a.account_id !== op.split('/')[1]);
      return ok({ removed: true });
    }
    if (/^accounts\/\d+$/.test(op)) {
      const row = rows.find((a) => a.account_id === op.split('/')[1]);
      return row ? ok(row) : route.fulfill({ status: 404, json: { code: 404, message: '不可用' } });
    }
    if (op === 'admin/seasons' && req.method() === 'POST') {
      published = true;
      return ok({ ...req.postDataJSON(), season_id: '3' });
    }
    if (op === 'seasons' || op === 'admin/seasons')
      return ok({
        items: published
          ? [...seasons, { ...seasons[0], title: '测试人工赛', season_id: '3', created_by: '71' }]
          : seasons,
        server_time: new Date().toISOString(),
        schedule_state: 'ready',
      });
    if (op === 'admin/seasons/preview') return ok({ ...seasons[0], ...req.postDataJSON(), digest: 'check' });
    if (u.pathname.endsWith('/strategies')) return ok({ items: [{ id: 1, title: '动量', author_id: 71 }] });
    if (u.pathname.endsWith('/versions')) return ok({ items: [{ id: 2, version_no: 'v1' }] });
    return ok({ items: [] });
  });
  await page.goto(path);

  return page;
}
test('3.1 分组与结算值', async (t) => {
  const p = await fixture(t, '/forward');
  await p.getByText('尚未结算').first().waitFor();
  assert.equal(await p.locator('.fw-row').count(), 6);
  assert.match(await p.locator('.fw-row').first().innerText(), /\+1.00%/);
  assert.match(await p.locator('.fw-row').first().innerText(), /-1,000.00/);
});
test('3.2 容器列边界和展开操作', async (t) => {
  const p = await fixture(t, '/forward');
  const row = p.locator('.fw-row').first();
  await row.waitFor();
  for (const w of [264, 320, 360, 375, 414, 539, 540, 618, 799, 800, 944, 945, 960, 1320]) {
    await p.locator('.fw').evaluate((el, w) => (el.style.width = w + 'px'), w);
    assert.equal(await row.locator('.fw-row-main .fw-asset').isVisible(), w >= 800);
    assert.equal(await row.locator('.fw-row-main .fw-date').isVisible(), w >= 945);
    assert.equal(await row.locator('.fw-row-main .fw-pnl').isVisible(), w >= 540);
    await row.getByRole('button', { name: '展开' }).click();
    await row.getByRole('button', { name: '停止跟踪' }).waitFor();
    assert(await row.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), String(w));
    await row.getByRole('button', { name: '收起' }).click();
  }
});
test('3.3 详情直达与返回', async (t) => {
  const p = await fixture(t, '/forward?id=6');
  await p.getByRole('link', { name: '返回列表' }).click();
  await p.locator('.fw-row').first().waitFor();
  await p.goto('/forward?id=900');
  await p.getByText(/账户不可用/).waitFor();
  assert.equal(await p.getByText(/已锁定/).count(), 0);
});
test('3.4 个人移除与公开保留', async (t) => {
  const p = await fixture(t, '/forward');
  await p
    .getByRole('button', { name: /已停止/ })
    .first()
    .click();
  const row = p.locator('.fw-row').first();
  await row.getByRole('button', { name: '展开' }).click();
  await row.getByRole('button', { name: '删除' }).click();
  await p.setViewportSize({ width: 375, height: 800 });
  await p
    .getByRole('dialog')
    .getByText(/公开成绩/)
    .waitFor();
  await p.getByRole('button', { name: '确认删除' }).click();
  await p.waitForFunction(() => document.querySelectorAll('.fw-row').length === 5);
  assert.match(p.url(), /group=stopped/);
});
test('3.5 满额仍可管理', async (t) => {
  const p = await fixture(t, '/forward/new?strategy=1&version=2', true);
  await p.getByRole('link', { name: '管理跟踪' }).waitFor();
  assert.match(await p.locator('body').innerText(), /10\s*\/\s*10/);
  assert(await p.getByRole('button', { name: '预览规则' }).isDisabled());
});
test('4.1 多场可报按起始日排序', async (t) => {
  const p = await fixture(t, '/forward/arena');
  await p.getByRole('link', { name: '报名 春季挑战' }).waitFor();
  assert.deepEqual(
    await p
      .locator('a[href*="new?season="]')
      .evaluateAll((links) => links.map((x) => x.getAttribute('href'))),
    ['/forward/new?season=1', '/forward/new?season=2'],
  );
  await p.getByRole('link', { name: '报名 春季挑战' }).click();
  await p.getByLabel('赛季', { exact: true }).waitFor();
  assert.equal(await p.getByLabel('赛季', { exact: true }).inputValue(), '1');
});
test('4.2 后台预览取消', async (t) => {
  const p = await fixture(t, '/admin/forward-seasons');
  await p.getByLabel('赛事名称').fill('测试人工赛');
  await p.getByLabel('开赛日').fill('2030-01-02');
  await p.getByLabel('收官日').fill('2030-01-29');
  await p.getByRole('button', { name: '预览赛事' }).click();
  await p.getByRole('button', { name: '确认发布' }).waitFor();
  await p.getByRole('button', { name: /取.*消/ }).click();
  assert.equal(await p.getByLabel('赛事名称').inputValue(), '测试人工赛');
});

test('4.1 赛程读取失败不伪装成空赛季', async (t) => {
  const p = await fixture(t, '/forward/arena');
  await p.route('**/api/v1/forward/seasons', (r) =>
    r.fulfill({ status: 503, json: { code: 46010, message: '日历服务不可用' } }),
  );
  await p.reload();
  await p.getByRole('button', { name: '重试加载赛事' }).waitFor();
  assert.equal(await p.getByText('暂无赛季').count(), 0);
  assert.equal(await p.locator('a[href*="new?season="]').count(), 0);
});
test('3.1 加载失败不重置额度，重试恢复空列表', async (t) => {
  const p = await fixture(t, '/forward');
  await p.route('**/api/v1/forward/accounts?*', (r) =>
    r.fulfill({ status: 503, json: { code: 46010, message: '稍后再试' } }),
  );
  await p.reload();
  await p.getByText('模拟盘列表加载失败').waitFor();
  assert.doesNotMatch(await p.locator('body').innerText(), /0\/10/);
  await p.route('**/api/v1/forward/accounts?*', (r) =>
    r.fulfill({
      json: {
        code: 0,
        data: { counts: { tracking: 0, stopped: 0 }, quota: { used: 0, limit: 10 }, items: [] },
      },
    }),
  );
  await p.getByRole('button', { name: /重.*试/ }).click();
  await p.getByText(/尚未开启模拟盘/).waitFor();
});
test('3.4 删除结果未知时先核实，取消不提交', async (t) => {
  const p = await fixture(t, '/forward?group=stopped');
  const row = p.locator('.fw-row').first();
  await row.getByRole('button', { name: '展开' }).click();
  const keys = [];
  await p.route('**/accounts/6/remove', (r) => {
    keys.push(r.request().headers()['idempotency-key']);
    return keys.length === 1 ? r.abort() : r.fallback();
  });
  await row.getByRole('button', { name: '删除' }).click();
  await p.getByRole('button', { name: /取.*消/ }).click();
  assert.equal(keys.length, 0);
  await row.getByRole('button', { name: '删除' }).click();
  await p.getByRole('button', { name: '确认删除' }).click();
  await p.getByRole('button', { name: '核实状态' }).click();
  await p.getByText(/原请求重试/).waitFor();
  assert.equal(keys.length, 1);
  await p.getByRole('button', { name: '确认删除' }).click();
  await p.waitForFunction(() => document.querySelectorAll('.fw-row').length === 5);
  assert.equal(keys[0], keys[1]);
});
test('4.2 发布超时后核对原键，不二次发布', async (t) => {
  const p = await fixture(t, '/admin/forward-seasons');
  let n = 0,
    key = '';
  await p.route('**/forward/admin/seasons', (r) => {
    if (r.request().method() === 'GET') return r.fallback();
    key = r.request().headers()['idempotency-key'];
    n++;
    return r.abort();
  });
  await p.route('**/admin/seasons/request', (r) => {
    assert.ok(key);
    assert.equal(r.request().headers()['idempotency-key'], key);
    return r.fulfill({ json: { code: 0, data: { committed: true, season_id: '33' } } });
  });
  await p.getByLabel('赛事名称').fill('测试人工赛');
  await p.getByLabel('开赛日').fill('2030-01-02');
  await p.getByLabel('收官日').fill('2030-01-29');
  await p.getByRole('button', { name: '预览赛事' }).click();
  await p.getByRole('button', { name: '确认发布' }).click();
  await p.getByRole('button', { name: '核对原请求并重试' }).click();
  await p.getByText('已发布赛事 #33').waitFor();
  assert.equal(n, 1);
});
