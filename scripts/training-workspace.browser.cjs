// Start Vite on 5246. All API calls are intercepted in an isolated context.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const origin = process.env.TRAINING_URL || 'http://127.0.0.1:5246';
async function run(browser, width, height) {
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(5000);
  await page.addInitScript(() =>
    localStorage.setItem(
      'quantlab-auth',
      JSON.stringify({ version: 0, state: { accessToken: 'mock', userId: 1, isAuthenticated: true } }),
    ),
  );
  const bars = Array.from({ length: 90 }, (_, i) => ({
    bar_index: i,
    trade_date: new Date(2025, 0, i + 1).toISOString().slice(0, 10),
    open: 10,
    close: 10 + Math.sin(i),
    high: 11,
    low: 9,
    volume: i % 2 ? 12345 : 4321,
    partial: i === 89,
  }));
  const session = {
    session_id: '1',
    display_name: '随机盲练',
    blind_mode: true,
    current_cash: 50000,
    current_asset: 102000,
    initial_asset: 100000,
    status: 'RUNNING',
    current_stage: 1,
    bar_count: 60,
    current_bar_index: 89,
    revealed_bars: bars,
    fee_config: { buy_commission_rate: 0.0003, min_commission: 5 },
    position: {
      total_quantity: 5200,
      available_quantity: 5000,
      avg_cost_price: 9.8,
      market_value: 52000,
      today_buy_quantity: 200,
    },
    orders: [],
    trades: [],
  };
  const writes = [];
  let historyQueries = 0;
  const result = {
    session_id: '1',
    symbol: 'TEST',
    profit_amount: 2000,
    return_rate: 0.02,
    initial_asset: 100000,
    final_asset: 102000,
    is_win: true,
    trade_count: 1,
  };
  let fail = true,
    active = true,
    refreshFailed = false;
  await page.route('**/*', async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.continue();
    const action = url.pathname.split('/').pop();
    if (req.method() === 'POST') writes.push(action);
    const ok = (data) => route.fulfill({ json: { code: 0, data } });
    if (action === 'bars') {
      historyQueries++;
      return ok({ bars: bars.slice(0, 15), has_more: false });
    }
    if (action === 'orders' && session.session_id === '2')
      return ok({ session, order: { status: 5, reject_reason: '测试拒单' } });
    if (action === 'trainings' && req.method() === 'POST')
      return ok({ batch_id: 'b2', opportunities: [{ opportunity_id: 'third', status: 2 }] });
    if (action === 'sessions') {
      active = true;
      Object.assign(session, { session_id: '3', status: 2, current_stage: 1, bar_count: 60 });
      return ok({ session });
    }
    if (action === 'advance' && session.session_id !== '1') {
      session.status = session.session_id === '2' ? 4 : 7;
      active = false;
      result.is_win = session.status !== 7;
      result.bankrupt_after_completed = session.status === 7;
      return ok({ session });
    }
    if (action === 'orders') session.orders = [{ ...req.postDataJSON(), order_id: 'o', status: 'PENDING' }];
    if (action === '1' && !fail && !refreshFailed) {
      refreshFailed = true;
      return route.fulfill({ status: 503, json: { code: 503 } });
    }
    if (action === 'advance') {
      if (fail) {
        fail = false;
        return route.fulfill({ status: 503, json: { code: 503 } });
      }
      session.current_stage = 2;
      bars[89].partial = false;
    }
    if (action === 'cancel') session.orders[0].status = 'CANCELLED_ORDER';
    if (action === 'complete') {
      session.status = 'COMPLETED';
      active = false;
    }
    const data = {
      items: [],
      account: {},
      session: active || action !== 'active-session' ? session : null,
      training_start_bar_index: 89,
      batch_id: '1',
      bars,
      orders: session.orders,
      trades: [],
      ...(!active ? { result } : {}),
    };
    await route.fulfill({ json: { code: 0, data } });
  });
  const text = (t) => page.getByText(t, { exact: true }).first();
  const button = (t) => page.getByRole('button', { name: t }).first();
  const mobilePane = height === 740 || width === 390;
  if (mobilePane) {
    // Inspect the real chart via the Vite fixture only.
    await page.route('**/TrainingKLineChart.tsx*', async route => {
      const response = await route.fetch();
      const body = (await response.text()).replace('chartRef.current = chart;', 'chartRef.current = globalThis.testChart = chart;');
      await route.fulfill({ response, body });
    });
  }
  await page.goto(origin + '/trainings');
  await text('继续上次训练').click();
  await button(/半仓买入/).waitFor();
  await page.locator('canvas').first().waitFor();
  await page.mouse.move(2, 2);
  await page.waitForTimeout(350);
  if (mobilePane) {
    const range = () => page.evaluate(() => globalThis.testChart.timeScale().getVisibleLogicalRange());
    const original = await range();
    await button('1 张副图').click();
    await page.waitForTimeout(350);
    const metrics = await page.locator('.tw-canvas').evaluate(el => ({
      rows: [...el.querySelectorAll('tr')].map(r => r.clientHeight),
      header: el.querySelector('.ql-pane').clientHeight,
    }));
    console.log(width, metrics);
    await page.screenshot({path: '/tmp/mobile-pane-' + width + '.png'});
    assert.ok(metrics.rows.at(-2) - metrics.header >= 80);
    const verifyScale = async axis => {
      const { net, top } = await page.evaluate(axis => {
        const sub = globalThis.testChart.panes()[1];
        const margins = sub.priceScale(axis).options().scaleMargins;
        return { net: sub.getHeight() * (1 - margins.top - margins.bottom), top: sub.getHeight() * margins.top };
      }, axis);
      assert.ok(net >= 80 && top >= await pane.evaluate(el => el.clientHeight), JSON.stringify({ net, top }));
    };
    const canvas = page.locator('.tw-canvas');
    const pane = canvas.locator('.ql-pane');
    await verifyScale('right');
    const count = async n => {
      await button(n + ' 张副图').click();
      await page.waitForTimeout(250);
      assert.equal(await pane.count(), n);
    };
    await count(3);
    await count(4);
    assert.ok((await canvas.boundingBox()).height >= 165 + 4 * 96);
    await count(0);
    assert.equal(await canvas.evaluate(el => el.style.minHeight), '');
    assert.equal(await canvas.evaluate(el => el.style.getPropertyValue('--single-pane-height')), '');
    await count(1);
    await button('VOL说明').click();
    await page.locator('.ant-modal-confirm button').first().click();
    await button('展开看板').click();
    await button('收起看板').click();
    for (const name of ['MACD', 'KDJ', '融资资金动向', 'VOL']) {
      await pane.locator('button').first().click();
      await button('替换 ' + name).click();
      await page.waitForTimeout(450);
      assert.ok(await pane.evaluate(el => {
        const row = el.closest('.tw-canvas').querySelectorAll('tr')[2];
        const box = el.getBoundingClientRect();
        return Math.abs(row.getBoundingClientRect().top - box.top) <= 1 &&
          row.getBoundingClientRect().bottom - box.bottom >= 90;
      }), name);
      await verifyScale('right');
      if (name === '融资资金动向') await verifyScale('balance');
      assert.deepEqual(await range(), original);
    }
    await pane.evaluate(el => el.style.minHeight = '76px');
    await page.waitForTimeout(300);
    assert.ok(await pane.evaluate(el =>
      el.closest('.tw-canvas').querySelectorAll('tr')[2].clientHeight - el.clientHeight >= 90));
    await verifyScale('right');
    const positions = await pane.evaluate(async el => {
      const ys = [];
      for (let i = 0; i < 10; i++) {
        await new Promise(globalThis.requestAnimationFrame);
        ys.push(el.getBoundingClientRect().top);
      }
      return ys;
    });
    assert.equal(new Set(positions).size, 1);
    await button('关闭 VOL').click();
    await count(2);
    await page.locator('.training-indicator-chart').evaluate(el => el.scrollTop = 0);
    await page.waitForTimeout(300);
  }
  const checks = [
    [button(/半仓买入/), button('返回训练看板'), button('自定义委托')],
    [button('成本线'), button('放大'), text('上一根已收盘')],
    [button('观望至今日收盘'), text('24 手')],
    [button('自定义委托')],
    [button(/委托与成交/)],
    [button('结束训练')],
  ];
  const failed = [];
  for (const [index, locators] of checks.entries()) {
    for (const loc of locators) {
      const box = await loc.boundingBox({ timeout: 250 }).catch(() => null);
      if (!box || box.y < 0 || box.y + box.height > height || box.x < 0 || box.x + box.width > width + 1) {
        failed.push([index + 1, String(loc), box]);
        break;
      }
    }
  }
  await page.screenshot({ path: '/tmp/kline-' + width + '.png' });
  if (failed.length) throw Error(JSON.stringify(failed));
  assert.equal(await page.locator('.tw .ql-board dd').count(),8);
  const graph = await page.locator('.tw-canvas').boundingBox();
  assert(graph.height > 130 && graph.y >= 0 && graph.y + graph.height < height);
  assert.equal(await page.locator('.tw').evaluate((el) => el.scrollHeight > el.clientHeight + 1), false);
  await button('结束训练').click();
  await button('继续训练').click();
  assert.deepEqual(writes, []);
  await button('成交量').click();
  await button('成交量').click();
  await button('放大').click();
  await button('还原').click();
  await button('成本线').click();
  await button('自定义委托').click();
  const field = (t) => page.getByLabel(t, { exact: true }).first();
  await field('委托类型').selectOption('LIMIT');
  await field('委托价').fill('20');
  await button(/填入全部可买/).click();
  assert.equal(await field('手数').inputValue(), '24');
  await page.screenshot({ path: '/tmp/workticket-' + width + '.png' });
  await button(/填入全部可卖/).click();
  assert.equal(await field('手数').inputValue(), '50');
  await field('委托类型').selectOption('STOP_LOSS');
  assert.equal(await button(/填入全部可买/).count(), 0);
  await field('委托类型').selectOption('LIMIT');
  await field('委托价').fill('9');
  await field('手数').fill('88');
  await button(/^买入$/).click();
  await page
    .getByText(/最多可买入/)
    .first()
    .waitFor();
  assert.deepEqual(writes, []);
  await field('手数').fill('1');
  await button(/^买入$/).click();
  await button('刷新状态').waitFor();
  assert(await button('自定义委托').isDisabled());
  await button('刷新状态').click();
  await button('继续推进').click();
  await button('观望至次日开盘').waitFor();
  assert.deepEqual(writes, ['orders', 'advance', 'advance']);
  await button(/委托与成交/).click();
  await button('撤单').click();
  await text('已撤单').waitFor();
  await page.keyboard.press('Escape');
  await button('返回训练看板').click();
  await text('继续上次训练').click();
  await button('结束训练').click();
  await button('结束并复盘').click();
  await text('本局训练结果').waitFor();
  assert.deepEqual(writes.slice(3), ['cancel', 'complete']);
  await button('查看复盘').click();
  await page
    .getByText(/训练复盘/)
    .first()
    .waitFor();
  assert.equal(await button('自定义委托').count(), 0);
  assert.deepEqual(errors, []);

  if (width === 977) {
    // Return on a new, final training day. Expired history must not replace the active bar.
    active = true;
    Object.assign(session, {
      session_id: '2',
      bar_count: 1,
      current_stage: 2,
      status: 2,
      orders: [],
      revealed_bars: bars.slice(15),
    });
    await page.addInitScript(() =>
      localStorage.setItem(
        'quantlab-training-chart-indicators',
        JSON.stringify({ main: 'none', secondary: 'volume' }),
      ),
    );
    await page.reload();
    await text('继续上次训练').click();
    await button('结束并结算').waitFor();
    await button('成交量').click();
    await button('成交量').click();
    await button('放大').click();
    await button('还原').click();
    await page.locator('.tw-canvas canvas').first().waitFor();
    assert(historyQueries > 0);
    await button(/半仓买入/).evaluate((el) => {
      el.click();
      el.click();
    });
    await text('测试拒单').waitFor();
    assert.equal(writes.filter((v) => v === 'orders').length, 2);
    assert.equal(writes.filter((v) => v === 'advance').length, 2);
    await button('结束并结算').click();
    await text('本局训练结果').waitFor();
    assert.equal(writes.filter((v) => v === 'complete').length, 1);
    await button('快速开始下一局').click();
    await button('观望至今日收盘').waitFor();
    assert.equal(await button('结束并结算').count(), 0);
    await button('观望至今日收盘').click();
    await text('本局训练结果').waitFor();
    await text('本局结束后账户破产').waitFor();
    assert.deepEqual(errors, []);
  }
  console.log(width, 'PASS');
  await page.close();
}
(async () => {
  const browser = await chromium.launch();
  try {
    for (const size of [
      [360, 740],
      [977, 665],
      [697, 665],
      [390, 844],
      [1366, 768],
    ])
      await run(browser, ...size);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
