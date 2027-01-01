import test from 'node:test';
import assert from 'node:assert/strict';
test('浏览器经网关与 gRPC 在隔离数据库创建、读取及停止账户', async () => {
  const url = new URL(process.env.FORWARD_TEST_URL);
  assert.equal(url.hostname, '127.0.0.1');
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      baseURL: process.env.QUANTLAB_BROWSER_URL || 'http://127.0.0.1:5269',
    });
    page.setDefaultTimeout(6000);
    await page.addInitScript(() =>
      localStorage.setItem(
        'quantlab-auth',
        JSON.stringify({
          state: { accessToken: 'fixture', refreshToken: 'fixture', userId: 71, isAuthenticated: true },
          version: 0,
        }),
      ),
    );
    const responses = [];
    await page.route('**/api/v1/**', async (route) => {
      const req = route.request(),
        path = new URL(req.url());
      if (path.pathname.startsWith('/api/v1/forward/') || path.searchParams.get('purpose') === 'forward') {
        const response = await route.fetch({ url: url.origin + path.pathname + path.search });
        responses.push(response.status());
        return route.fulfill({ response });
      }
      return route.fulfill({ json: { code: 0, data: { items: [] } } });
    });
    await page.goto('/forward/new?strategy=1&version=2');
    await page.getByLabel('策略版本').selectOption('2');
    await page.getByRole('button', { name: '预览规则' }).click();
    await page.getByRole('button', { name: '锁定版本并开启' }).click();
    await page.getByText('V3 已锁定').first().waitFor();
    await page.getByText('已预约', { exact: true }).waitFor();
    await page.reload();
    await page.getByRole('button', { name: '停止跟踪' }).click();
    await page.getByRole('button', { name: '确认停止' }).click();
    await page.getByText('已停止', { exact: true }).waitFor();

    // Exercise a new season created through the actual signed admin RPC.
    await page.goto('/forward/arena');
    const monthly = page.locator('a[href*="new?season="]');
    await monthly.first().waitFor();
    assert.equal(await monthly.count(), 2);
    const initial = await monthly.first().getAttribute('href');
    const events = await (await page.request.get(url.origin + '/api/v1/forward/seasons')).json();
    const first = events.data.items.find((s) => initial.endsWith('=' + s.season_id));
    await page.goto('/admin/forward-seasons');
    await page.getByLabel('赛事名称').fill('同期开赛测试');
    await page.getByLabel('开赛日').fill(first.start_date);
    await page.getByLabel('收官日').fill(first.end_date);
    await page.getByRole('button', { name: '预览赛事' }).click();
    await page.getByRole('button', { name: '确认发布' }).click();
    await page.getByText(/已发布赛事 #/).waitFor();
    await page.goto('/forward/arena');
    await page.getByRole('link', { name: '报名 同期开赛测试' }).waitFor();
    assert.equal(await monthly.count(), 3);
    for (const target of [
      initial,
      await page.getByRole('link', { name: '报名 同期开赛测试' }).getAttribute('href'),
    ]) {
      await page.goto(target);
      await page.getByLabel('我的策略').selectOption('1');
      await page.getByLabel('策略版本').selectOption('2');
      await page.getByLabel('参赛昵称').fill('小舟');
      await page.getByLabel('公开展示名').fill('春季动量');
      await page.getByRole('checkbox').check();
      await page.getByRole('button', { name: '预览规则' }).click();
      await page.getByRole('button', { name: '锁定版本并报名' }).click();
      await page.getByText('已预约', { exact: true }).waitFor();
    }
    // All ten slots include seven existing scheduled accounts from the test fixture.
    await page.goto('/forward/new?strategy=1&version=2');
    await page.getByText(/跟踪名额已满/).waitFor();
    assert(await page.getByRole('button', { name: '预览规则' }).isDisabled());
    await page.setViewportSize({ width: 375, height: 820 });
    await page.goto('/forward');
    await page.locator('.fw-row').first().waitFor();
    assert.equal(await page.locator('.fw-row').count(), 10);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    const row = page.locator('.fw-row').first();
    await row.getByRole('button', { name: '展开' }).click();
    await row.getByRole('button', { name: '退出比赛' }).click();
    await page.getByRole('button', { name: '确认退赛' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.fw-row').length === 9);
    await page.getByRole('button', { name: /已停止/ }).click();
    await row.getByRole('button', { name: '展开' }).click();
    await row.getByRole('button', { name: '删除' }).click();
    await page.getByRole('button', { name: '确认删除' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.fw-row').length === 1);
    await row.locator('.fw-row-main').click();
    await page.getByRole('link', { name: '返回列表' }).click();
    await page.waitForURL('**/forward?group=stopped');
    await row.waitFor();

    const guest = await browser.newPage({
      baseURL: process.env.QUANTLAB_BROWSER_URL || 'http://127.0.0.1:5269',
    });
    await guest.route('**/api/v1/**', async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname.startsWith('/api/v1/forward/')) {
        assert.ok(u.pathname.startsWith('/api/v1/forward/seasons'));
        const response = await route.fetch({ url: url.origin + u.pathname + u.search });
        return route.fulfill({ response });
      }
      return route.fulfill({ json: { code: 0, data: { items: [] } } });
    });
    await guest.goto('/forward/arena');
    await guest.getByRole('link', { name: '报名 同期开赛测试' }).waitFor();
    await guest.getByLabel('选择赛季').selectOption({ label: '同期开赛测试' });
    await guest.getByText('暂无成绩，等待首次共同结算').waitFor();
    await guest.close();
    assert.ok(responses.includes(201));
    assert.ok(responses.every((x) => x < 400));
  } finally {
    await browser.close();
  }
});
