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
      if (path.pathname.startsWith('/api/v1/forward/')) {
        const response = await route.fetch({ url: url.origin + path.pathname + path.search });
        responses.push(response.status());
        return route.fulfill({ response });
      }
      const items = path.pathname.endsWith('/versions')
        ? [{ id: 2, version_no: 'V3' }]
        : path.pathname.endsWith('/strategies')
          ? [{ id: 1, title: '低估值趋势策略', author_id: 71 }]
          : [];
      return route.fulfill({ json: { code: 0, data: { items } } });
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
    assert.ok(responses.includes(201));
    assert.ok(responses.every((x) => x < 400));
  } finally {
    await browser.close();
  }
});
