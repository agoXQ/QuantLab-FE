import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
let browser, server;
let baseURL = process.env.QUANTLAB_BROWSER_URL || 'http://127.0.0.1:5269';
before(async () => {
  browser = await chromium.launch();
  if (process.argv.includes('--dist')) {
    const { preview } = await import('vite');
    server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } });
    baseURL = 'http://127.0.0.1:' + server.httpServer.address().port;
  }
});
after(async () => {
  await browser?.close();
  await server?.close();
});
for (const [name, path] of [
  ['锁定版本', '/forward/new?strategy=1&version=2'],
  ['账户明细', '/forward'],
  ['历史入口', '/strategies/1'],
  ['公开赛', '/forward/arena'],
]) {
  test(name, async () => {
    const page = await browser.newPage({
      baseURL,
      viewport: { width: 1280, height: 900 },
    });
    page.setDefaultTimeout(6000);
    const guest = name === '公开赛',
      calls = [],
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    if (!guest)
      await page.addInitScript(() =>
        localStorage.setItem(
          'quantlab-auth',
          JSON.stringify({
            state: { accessToken: 'fixture', refreshToken: 'fixture', userId: 71, isAuthenticated: true },
            version: 0,
          }),
        ),
      );
    await page.route('**/*', (route) => new URL(route.request().url()).origin === new URL(baseURL).origin
      ? route.continue() : route.abort());
    let stopped = name === '历史入口',
      attempts = 0;
    const a = {
      account_id: '1',
      title: '低估值趋势策略',
      version_no: 'V3',
      status: 'active',
      capital: '100000',
      mode: 'private',
      first_close: '2026-12-18T15:00:00+08:00',
      as_of: '2026-12-21T15:00:00+08:00',
      cash: '90000',
      equity: '101000',
      daily_pnl: '1000',
      max_drawdown: '0.04',
      return_rate: '0.01',
      stale: true,
      positions: [{ code: '600001', qty: 1000, cost: '10', price: '11', value: '11000', pnl: '1000' }],
    };
    await page.route('**/api/v1/**', async (r) => {
      const req = r.request(),
        url = new URL(req.url()),
        k = url.pathname.slice(7);
      calls.push(k);
      let data = { items: [] };
      if (k === '/strategies/1') data.strategy = { id: 1, title: a.title, author_id: 71, tags: [] };
      if (k === '/strategies') data.items = [{ id: 1, title: a.title, author_id: 71 }];
      if (k === '/strategies/1/versions')
        data.items = [
          { id: 2, version_no: 'V3' },
          { id: 1, version_no: 'V2' },
        ];
      if (k === '/forward/accounts') data = { items: [{ ...a, status: stopped ? 'stopped' : 'active' }] };
      if (k === '/forward/accounts/1') data = { ...a, status: stopped ? 'stopped' : 'active' };
      if (k === '/forward/accounts/1/stop') {
        stopped = true;
        data = { status: 'stopped' };
      }
      if (k === '/forward/accounts/1/orders')
        data.items = stopped && name !== '历史入口'
          ? []
          : [
              {
                code: '600002',
                status: 'PENDING',
                qty: 300,
                side: 'BUY',
                reason: '突破均线',
                planned_at: '2026-12-22T09:30:00+08:00',
                fills: [],
              },
              {
                code: '600001',
                status: 'FILLED',
                qty: 100,
                side: 'BUY',
                reason: '突破',
                planned_at: '2026-12-18T09:30:00+08:00',
                fills: [{ qty: 100, price: '10', fee: '5', filled_at: '2026-12-18T09:30:00+08:00', booked_at: '2026-12-18T21:10:00+08:00' }],
              },
            ];
      if (k === '/forward/accounts/1/daily')
        data.items = [
          { date: '2026-12-18', nav: '1.01', equity: '101000', daily_pnl: '1000', return_rate: '0.01' },
        ];
      if (k === '/forward/preview')
        data = {
          version_no: req.postDataJSON().version_id === '2' ? 'V3' : 'V2',
          digest: 'verified',
          first_close: a.first_close,
          earliest_open: '2026-12-21T09:30:00+08:00',
          rules: '佣金万三',
        };
      if (k === '/forward/accounts' && req.method() === 'POST') {
        if (!attempts++) return r.fulfill({ status: 409, json: { code: 409, message: '请重新预览' } });
        data = a;
      }
      if (k === '/forward/seasons')
        data.items = [
          {
            season_id: '1',
            title: '秋季赛',
            status: 'active',
            capital: '100000',
            start_date: '2026-12-01',
            end_date: '2026-12-31',
          },
        ];
      if (k.endsWith('/board'))
        data = {
          waiting: true,
          date: '2026-12-18',
          items: [
            {
              entry_id: '8',
              rank: 1,
              display_name: '云岭动量',
              nickname: '北辰',
              return_rate: '0.1',
              max_drawdown: '0.05',
              status: 'active',
            },
            {
              entry_id: '9',
              rank: null,
              display_name: '已退出策略',
              nickname: '小宇',
              return_rate: '0.02',
              max_drawdown: '0.03',
              status: 'withdrawn',
            },
          ],
        };
      if (k.endsWith('/entries/8'))
        data = { display_name: '云岭动量', curve: [{ date: '2026-12-18', nav: '1.1' }] };
      return r.fulfill({ json: { code: 0, data } });
    });
    const see = (t) => page.getByText(t).first().waitFor();
    const click = (t) => page.getByRole('button', { name: t }).first().click();
    try {
      await page.goto(path);
      if (name === '历史入口') {
        await click('开启模拟盘');
        await page.waitForURL('**/forward/new?strategy=1&version=2');
        await page.getByLabel('策略版本').waitFor();
        assert.equal(await page.getByLabel('策略版本').inputValue(), '2');
        await page.locator('.desktop-sidebar .ant-menu-item').filter({ hasText: '策略模拟盘' }).click();
        await page.waitForURL('**/forward');
        await see('已停止');
        await page.reload();
        await see('已停止');
        await page.getByRole('tab', { name: '成交记录' }).click();
        await see(/21:10/);
        assert.equal(await page.getByText('停止跟踪').count(), 0);
        await page.setViewportSize({ width: 375, height: 800 });
        await page.goto('/strategies/1');
        await page.locator('.mobile-nav a[href="/forward"]').click();
        await see('已停止');
      } else if (guest) {
        for (const target of ['/forward', '/forward/new']) {
          await page.goto(target);
          await page.waitForURL(url => url.pathname === '/login' && url.searchParams.get('next') === target);
        }
        await page.goto('/rankings');
        await page.locator('a[href="/forward/arena"]').first().click();
        await page.waitForURL('**/forward/arena');
        await see('云岭动量');
        await page.reload();
        await see('云岭动量');
        await see(/等待.*结算/);
        await see('已退赛');
        await click('查看曲线');
        await see('赛季净值');
        assert(!calls.some((k) => k.startsWith('/forward/accounts')));
      } else if (name === '账户明细') {
        await see('突破均线');
        await see('600001');
        assert.match(await page.locator('body').innerText(), /等待补数/);
        await see(/最近结算/);
        await page.getByRole('tab', { name: '成交记录' }).click();
        await see('模拟成交时间');
        await see('入账时间');
        await see(/21:10/);
        await page.getByRole('tab', { name: /当前持仓/ }).click();
        await page.setViewportSize({ width: 375, height: 800 });
        await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth + 1);
        await page.setViewportSize({ width: 1280, height: 900 });
        await click('停止跟踪');
        await click('确认停止');
        await see('已停止');
      } else {
        await click('公开参赛');
        assert(await page.getByRole('button', { name: '预览规则' }).isDisabled());
        await click('私密跟踪');
        await click('预览规则');
        await see('佣金万三');
        await page.getByLabel('策略版本').selectOption('1');
        assert.equal(await page.getByText('佣金万三').count(), 0);
        await click('预览规则');
        await click('锁定版本并开启');
        await see(/请重新预览/);
        assert.equal(await page.getByLabel('策略版本').inputValue(), '1');
        await click('预览规则');
        await click('锁定版本并开启');
        await see('突破均线');
      }
      await page.setViewportSize({ width: 375, height: 800 });
      await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth + 1);
      assert.deepEqual(errors, []);
    } catch (e) {
      console.error((await page.locator('body').innerText()).slice(-500), errors);
      await page.screenshot({ path: '/private/tmp/ql-forward-' + name + '.png' });
      throw e;
    } finally {
      await page.close();
    }
  });
}
