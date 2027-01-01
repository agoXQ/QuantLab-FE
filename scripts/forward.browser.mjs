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
      if (k === '/strategies') data.items = [{ id: 1, title: a.title, author_id: 71 },{id:9,title:'已归档测试',status:3,author_id:71}];
      if (k === '/strategies/1/versions')
        data.items = [
          { id: 2, strategy_id: 1, version_no: 'V3' },
          { id: 1, strategy_id: 1, version_no: 'V2' },
        ];
      if (k === '/forward/accounts') data = {items:(url.searchParams.get('group')==='stopped')===stopped?[{...a,status:stopped?'stopped':'active'}]:[],counts:{tracking:stopped?0:1,stopped:stopped?1:0},quota:{used:stopped?0:1,limit:10}};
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
          rules: '佣金万三',filter_mode:'run_start_v1',filter_start:'2026-12-18',
        };
      if (k === '/forward/accounts' && req.method() === 'POST') {
        if (!attempts++) return r.fulfill({ status: 409, json: { code: 409, message: '请重新预览' } });
        if (attempts === 2) return r.fulfill({ status: 409, json: { code: 46006, message: '报名已截止，请选择开放赛季' } });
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
      return r.fulfill({ json: { code: 0, data,meta:{forward_filtered:url.searchParams.get('purpose')==='forward'} } });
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
        await click(/已停止/);
        await page.locator('a.fw-row-main').click();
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
        await page.locator('a.fw-row-main').click();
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
        await see('佣金万三');await see(/FILTER.*2026-12-18/);
        assert.equal(await page.locator('option[value="9"]').count(),0,'archived strategy visible');
        await page.getByLabel('策略版本').selectOption('1');
        assert.equal(await page.getByText('佣金万三').count(), 0);
        await click('预览规则');
        await click('锁定版本并开启');
        await see(/请重新预览/);
        await click('预览规则');
        await click('锁定版本并开启');
        await see(/报名已截止，请选择开放赛季/);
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

test('策略加载失败、分页、无权链接、删除后保留金额及安全重试',async()=>{
  const page=await browser.newPage({baseURL});
  page.setDefaultTimeout(5000);
  try {
    await page.addInitScript(()=>localStorage.setItem('quantlab-auth', JSON.stringify({state:{accessToken:'fixture',userId:71,isAuthenticated:true},version:0})));
    let phase='error',result=46002;
    const keys=[];
    await page.route('**/api/v1/**',async route=>{
      const req=route.request(),u=new URL(req.url());
      const respond=(data,meta={})=>route.fulfill({json:{code:0,data,meta:{forward_filtered:u.searchParams.get('purpose')==='forward',...meta}}});
      const fail=(status,code,message)=>route.fulfill({status,json:{code,message}});
      if(u.pathname.endsWith('/strategies')){
        if(phase==='error')return fail(503,46008,'列表加载失败');
        if(phase==='empty')return respond({items:[]});
        if(!u.searchParams.get('cursor'))return respond({items:[{id:8,title:'其他人',author_id:72}]},{has_more:true,next_cursor:'next'});
        return respond({items:[{id:1,title:'可用策略',author_id:71}]});
      }
      if(u.pathname.endsWith('/99/versions'))return fail(404,46011,'不可用');
      if(u.pathname.endsWith('/versions'))return respond({title:'可用策略',items:[{id:2,version_no:'V2'}]});
      if(u.pathname.endsWith('/preview')){
        if(result===46002)return fail(400,result,'初始金额精度错误');
        return respond({digest:'x',version_no:'V2',first_close:'2026-12-28T15:00:00+08:00',earliest_open:'2026-12-29T09:30:00+08:00'});
      }
      if(u.pathname.endsWith('/accounts')&&req.method()==='GET')return respond({items:[],counts:{tracking:0,stopped:0},quota:{used:0,limit:10}})
      if(u.pathname.endsWith('/accounts')&&req.method()==='POST'){
        keys.push(req.headers()['idempotency-key']);
        if(result===46008)return fail(503,result,'版本服务暂不可用');
        return fail(404,46011,'已删除');
      }
      return respond({items:[]});
    });
    const click=name=>page.getByRole('button',{name}).click();
    await page.goto('/forward/new');
    await page.getByText('重新加载策略').waitFor();
    phase='empty';await click('重新加载策略');
    await page.getByText(/暂无可用策略/).waitFor();
    phase='page';await page.goto('/forward/new?strategy=99&version=2');
    await page.getByText(/策略已删除或不可用/).waitFor();
    await click('加载更多策略');
    await page.getByLabel('我的策略').selectOption('1');
    assert.equal(await page.locator('option[value="8"]').count(),0);
    await page.getByLabel('策略版本').selectOption('2');
    const capital=page.locator('input[type=number]');
    await capital.fill('8888');
    await click('预览规则');await page.getByText('初始金额精度错误').waitFor();
    result=46008;await click('预览规则');await click('锁定版本并开启');
    await page.getByText('版本服务暂不可用').waitFor();
    result=46011;await click('锁定版本并开启');
    await page.getByText(/策略已删除或不可用/).waitFor();
    assert.equal(await capital.inputValue(),'8888');
    assert.equal(await page.getByLabel('我的策略').inputValue(),'');
    assert.ok(keys[0]&&keys.length===2&&keys[0]===keys[1]);
  }finally{await page.close()}
});
