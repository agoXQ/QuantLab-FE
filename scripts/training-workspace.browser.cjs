// Start Vite on 5246. All API calls are intercepted in an isolated context.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const origin = process.env.TRAINING_URL || 'http://127.0.0.1:5246';
async function run(browser, width, height, closed = false) {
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
  // The same non-uniform candles used for the approved closing-stage preview.
  if (closed) {
    const price = (i) =>
      10.07 +
      0.23 * Math.sin(i * 0.31) +
      0.085 * Math.sin(i * 2.32) +
      0.056 * Math.cos(i * 0.7) +
      0.008 * (i - 85);
    bars.forEach((bar, i) => {
      const open = price(i - 1) + 0.035 * Math.cos(i * 4);
      Object.assign(bar, {
        open,
        close: price(i),
        partial: false,
        high: Math.max(open, price(i)) + 0.025 + (0.075 * (1 + Math.cos(i * 8))) / 2,
        low: Math.min(open, price(i)) - 0.04 - (0.06 * (1 + Math.cos(i * 3))) / 2,
        volume: Math.round(
          (1.2 + Math.sin(i * 5) * 0.5 + Math.cos(i * 2.5) * 0.25 + (i % 13 === 0 ? 1.5 : 0)) * 18950000,
        ),
        amount: 358200000,
      });
    });
  }
  const session = {
    session_id: '1',
    display_name: '随机盲练',
    blind_mode: true,
    current_cash: 50000,
    current_asset: 102000,
    initial_asset: 100000,
    status: 'RUNNING',
    current_stage: closed ? 2 : 1,
    bar_count: 60,
    current_bar_index: 89,
    revealed_bars: bars,
    fee_config: { buy_commission_rate: 0.0003, min_commission: 5 },
    position: width === 840 ? undefined : {
      total_quantity: width === 697 ? 5300 : 5200,
      frozen_quantity: width === 697 ? 100 : 0,
      available_quantity: 5000,
      avg_cost_price: 9.8,
      market_value: 52000,
      today_buy_quantity: 200,
    },
    orders: [],
    trades: [],
  };
  const writes = [];
  const feedback = process.argv.includes('--feedback');
  const lostAdvanceReply = feedback && width === 390;
  if (feedback) session.bar_count = 30;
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
    if (action === 'chart-context') return ok({rows: [], version: 'test'});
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
    if (action === 'orders') {
      const order = { ...req.postDataJSON(), order_id: String(session.orders.length + 1), status: feedback ? 1 : 'PENDING' };
      session.orders.push(order);
      return ok({ session, order });
    }
    if (action === '1' && !fail && !refreshFailed) {
      refreshFailed = true;
      if (!lostAdvanceReply) session.current_stage = 'OPEN_STAGE'; // Same stage, different encoding.
      return route.fulfill({ status: 503, json: { code: 503 } });
    }
    if (action === 'advance') {
      if (feedback && session.current_stage === 2) {
        session.current_bar_index++;
        session.current_stage = 'OPEN_STAGE';
        bars.push({ ...bars[89], bar_index: 90, trade_date: '2025-04-02', partial: true });
        return ok({ session });
      }
      if (fail && !feedback) {
        fail = false;
        return route.fulfill({ status: 503, json: { code: 503 } });
      }
      session.current_stage = 2;
      bars[89].partial = false;
      if (lostAdvanceReply) {
        fail = false;
        return route.abort('timedout');
      }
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
      training_start_bar_index: closed ? 78 : 89,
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
  await page.goto(origin + '/trainings', { timeout: 30000 });
  await text('继续上次训练').click();
  await button(/半仓买入/).waitFor();
  await page.locator('canvas').first().waitFor();
  await page.mouse.move(2, 2);
  await page.waitForTimeout(350);
  if (feedback) {
    const status = page.locator('.tw-foot [role="status"]');
    assert.match(await status.innerText(), /当前 第 1 天开盘.*下一步 今日收盘/);
    await button(/半仓买入/).click();
    if (lostAdvanceReply) {
      await button('刷新状态').click();
      await button('观望至次日开盘').waitFor();
      assert.deepEqual(writes, ['orders', 'advance']);
    }
    await button('观望至次日开盘').waitFor();
    assert.match(await status.innerText(), /当前 第 1 天收盘.*下一步 第 2 天开盘/);
    await button(/委托与成交.*1 待成交/).click();
    await text('待成交').waitFor();
    await button('撤单').click();
    await text('已撤单').waitFor();
    await page.keyboard.press('Escape');
    const useOrder = width === 1366;
    await button(useOrder ? /半仓买入/ : '观望至次日开盘').click();
    await button('观望至今日收盘').waitFor();
    assert.match(await status.innerText(), /当前 第 2 天开盘.*下一步 今日收盘/);
    assert.deepEqual(writes, ['orders', 'advance', 'cancel', ...(useOrder ? ['orders'] : []), 'advance']);
    assert.deepEqual(errors, []);
    await page.close();
    console.log(width, 'feedback PASS');
    return;
  }
  const board = button(/^看板$/);
  const tools = button(/^指标$/);
  async function openTools() {
    if ((await tools.getAttribute('aria-expanded')) !== 'true') await tools.click();
  }
  const count = async n => {
    await openTools();
    await button(n + ' 张副图').click();
    if (await page.locator('.tw-popover').isVisible()) await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    assert.equal(await page.locator('.tw-canvas .ql-pane').count(), n);
  };
  if (width === 840) {
    for (const label of [/半仓卖出/, /全部卖出/]) {
      assert.ok(await button(label).isDisabled());
      assert.ok((await button(label).innerText()).includes('0 手'));
    }
    const metrics = page.locator('.tw .ql-board dd');
    assert.equal(await metrics.count(), 0, '840px, two indicators: base fields must open from 看板');
    for (const n of [2, 0, 1, 3, 4]) {
      await count(n);
      assert.equal(await board.isVisible(), n > 0);
      assert.equal(await metrics.count(), n ? 0 : 8);
      if (n) await board.click();
      assert.equal(await metrics.count(), 8);
      for (const i of [1, 2, 3, 6, 7]) assert.equal(await metrics.nth(i).innerText(), '—');
      await button('展开看板').click();
      await text('交易明细').waitFor();
      await button('收起看板').click();
      if (n) {
        await page.keyboard.press('Escape');
        assert.ok(await board.evaluate(el => el === el.ownerDocument.activeElement));
      }
    }
    await openTools();
    await page.setViewportSize({ width: 841, height });
    await page.locator('.tw-popover').waitFor({state:'detached'});
    assert.equal(await metrics.count(), 8);
    assert.ok(await tools.isVisible());
    await page.setViewportSize({ width, height });
    await board.waitFor();
    await page.locator('.tw-canvas').click({position:{x:140,y:90}});
    await board.click();
    const selected = page.locator('.tw .ql-board strong');
    const chosen = await selected.innerText();
    const historyIndex = Number(chosen.match(/第 (\d+) 根/)[1]);
    assert.ok(historyIndex > 0 && historyIndex < 89);
    assert.equal(await metrics.nth(3).innerText(), bars[historyIndex].close.toFixed(2));
    assert.equal(await metrics.nth(7).innerText(), '—');
    await button('展开看板').click();
    await button('收起看板').click();
    await page.keyboard.press('Escape');
    await board.click();
    assert.equal(await selected.innerText(), chosen);
    await openTools();
    const credit = page.locator('.tw-popover').getByRole('link', { name: /TradingView Lightweight Charts/ });
    assert.equal(await credit.count(), 1);
    assert.equal(await credit.getAttribute('href'), 'https://www.tradingview.com/');
    await button('三图示例').click();
    await page.locator('[data-indicator="breadth"]').waitFor();
    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
    console.log('840/841 menu PASS');
    await page.close();
    return;
  }
  const layout = await page.locator('.tw').evaluate(root => {
    const rect = selector => root.querySelector(selector).getBoundingClientRect();
    const quickLabel = root.ownerDocument.createRange();
    quickLabel.selectNodeContents(root.querySelector('.tw-quick button').firstChild);
    const quick = quickLabel.getBoundingClientRect();
    return {
      graph: rect('.tw-canvas').height,
      head: rect('.tw-header').height,
      label: quick.y,
      hands: rect('.tw-quick button small').y,
      summary: rect('.tw-foot').top,
      actions: rect('.tw-quick').bottom,
      side: rect('.tw-side').height,
      overflow: root.scrollWidth - root.clientWidth,
    };
  });
  console.log('Layout', width, layout);
  assert.ok(layout.graph >= 452, 'reserve enough height for the time axis, candles and both indicators');
  if (width > 570 && width <= 840) assert.ok(Math.abs(layout.hands - layout.label) < 5);
  assert.ok(layout.summary >= layout.actions);
  assert.equal(layout.overflow, 0);
  assert.ok(await page.getByText(/200 股次日可卖/).isVisible());
  if (width === 697) assert.ok(await page.getByText(/冻结 100 股/).isVisible());
  if (process.argv.includes('--layout')) {
    await page.screenshot({ path: '/tmp/training-ui-' + width + '.png' });
    await page.close();
    return;
  }
  if (mobilePane) {
    const range = () => page.evaluate(() => globalThis.testChart.timeScale().getVisibleLogicalRange());
    const original = await range();
    const verifyRange = async () => {
      // Fractional bar positions round-trip through chart pixel coordinates.
      const next = await range();
      for (const key of ['from', 'to']) assert.ok(Math.abs(next[key] - original[key]) < 1e-10, JSON.stringify(next));
    };
    await count(1);
    await page.waitForTimeout(350);
    await page.mouse.move(1, 1);
    const area = page.locator('.training-indicator-chart');
    const metrics = await page.locator('.tw-canvas').evaluate(el => ({
      rows: [...el.querySelectorAll('tr')].map(r => r.clientHeight),
      header: el.querySelector('.ql-pane').clientHeight,
    }));
    console.log(width, metrics);
    const checks = {
      '2.2 main': metrics.rows[0] >= 220,
      '2.3 board': await board.isVisible() && !await page.locator('.ql-board').isVisible(),
      '2.4 tools': await tools.isVisible() && !await button('放大').isVisible(),
      '2.5 viewport': await area.evaluate(el => el.scrollTop === 0 && el.scrollHeight <= el.clientHeight + 1),
    };
    assert.deepEqual(Object.keys(checks).filter(k => !checks[k]), []);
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
    if (closed) {
      const capture = async name => {
        await page.mouse.move(1, 1);
        await page.waitForTimeout(250);
        await page.screenshot({path: '/tmp/training-v2-' + width + '-' + name + '.png'});
      };
      const visible = async loc => {
        const box = await loc.boundingBox();
        assert.ok(box && box.y >= 0 && box.y + box.height <= height && box.x >= 0 && box.x + box.width <= width + 1, String(loc));
      };
      await visible(canvas);
      await visible(button('观望至次日开盘'));
      await visible(button(/半仓买入/));
      await capture('chart');
      const offset = await canvas.evaluate(el => {
        const line = el.querySelector('[style*="dashed"]');
        const x = line.getBoundingClientRect().left - el.getBoundingClientRect().left;
        return x - globalThis.testChart.timeScale().logicalToCoordinate(78);
      });
      assert.ok(Math.abs(offset) < 1, 'training marker offset ' + offset);
      await verifyRange();
      await board.click();
      await visible(page.locator('.ql-board'));
      await capture('board');
      await tools.click();
      await visible(button('指标库'));
      await capture('tools');
      await page.locator('.tw-popover .ant-select').click();
      await page.locator('.ant-select-item-option').filter({hasText: 'EMA'}).first().click();
      await page.locator('.training-indicator-legend').filter({hasText: 'EMA'}).waitFor();
      assert.equal(await tools.getAttribute('aria-expanded'), 'true');
      await button('放大').click();
      await page.waitForFunction(from => globalThis.testChart.timeScale().getVisibleLogicalRange().from > from, original.from);
      await button('还原').click();
      await page.waitForFunction(() => {
        const r = globalThis.testChart.timeScale().getVisibleLogicalRange();
        return Math.abs(r.to - r.from - 37) < 0.01;
      });
      await button('指标库').click();
      await page.locator('.ql-lib').waitFor();
      assert.equal(await board.getAttribute('aria-expanded'), 'false');
      assert.deepEqual(writes, []);
      assert.deepEqual(errors, []);
      console.log(width, 'close PASS');
      await page.close();
      return;
    }
    await page.locator('.tw-canvas tr').first().click({position:{x:80,y:50}});
    await board.click();
    const summary = page.locator('.ql-board');
    assert.equal(await summary.locator('dd').count(), 8);
    const chosen = await summary.locator('strong').innerText();
    assert.match(chosen, /第 (?!89 )\d+ 根/);
    await tools.click();
    assert.equal(await summary.isVisible(), false);
    await button('成本线').click();
    await button('成本线').click();
    await page.keyboard.press('Escape');
    await board.click();
    assert.equal(await summary.locator('strong').innerText(), chosen);
    await board.click();
    await verifyRange();
    // The chart treats a rapid second click at the same point as a double tap.
    await page.waitForTimeout(550);
    await page.locator('.tw-canvas tr').first().click({position:{x:80,y:50}});
    await page.mouse.move(1,1);
    await text('上一根已收盘').waitFor();
    await tools.click();
    await count(3);
    await count(4);
    assert.ok(await canvas.locator('.tw-pane-scroll').evaluate(el => el.scrollHeight > el.clientHeight));
    assert.ok(await area.evaluate(el => el.scrollHeight <= el.clientHeight + 1));
    await count(0);
    assert.equal(await canvas.evaluate(el => el.style.minHeight), '');
    assert.equal(await canvas.evaluate(el => el.style.getPropertyValue('--single-pane-height')), '');
    await count(1);
    await button('VOL说明').click();
    await page.locator('.ant-modal-confirm button').first().click();
    await board.click();
    assert.equal(await summary.locator('dd').nth(3).innerText(), '—');
    await button('展开看板').click();
    await button('收起看板').click();
    await board.click();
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
      await verifyRange();
    }
    await pane.evaluate(el => {
      el.style.minHeight = '76px';
      el.style.fontSize = '19px';
    });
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
    await page.setViewportSize({ width, height: 620 });
    await page.waitForTimeout(300);
    assert.ok(await area.evaluate(el => el.scrollHeight > el.clientHeight));
    await verifyScale('right');
    await tools.click();
    await page.setViewportSize({ width: 900, height: 670 });
    await page.locator('.tw-popover').waitFor({state: 'detached'});
    await button('放大').waitFor();
    assert.equal(await tools.getAttribute('aria-expanded'), 'false');
    assert.equal(await summary.locator('dd').count(), 8);
    await page.setViewportSize({ width, height });
    await tools.waitFor();
    assert.equal(await button('放大').count(), 0);
    await button('关闭 VOL').click();
    await count(2);
    await canvas.hover({ position: {x: 40, y: 20} });
    await page.mouse.move(1, 1);
    await page.locator('.training-indicator-chart').evaluate(el => el.scrollTop = 0);
    await page.waitForTimeout(300);
  }
  const checks = [
    [button(/半仓买入/), button('返回训练看板'), button('自定义委托')],
    [tools, text('上一根已收盘')],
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
  assert.equal(await page.locator('.tw .ql-board dd').count(), width <= 840 ? 0 : 8);
  const graph = await page.locator('.tw-canvas').boundingBox();
  // The desktop time axis now sits flush against the bottom edge.
  assert(graph.height >= 452 && graph.y >= 0 && graph.y + graph.height <= height, JSON.stringify(graph));
  assert.equal(await page.locator('.tw').evaluate((el) => el.scrollHeight > el.clientHeight + 1), false);
  await button('结束训练').click();
  await button('继续训练').click();
  assert.deepEqual(writes, []);
  const setting = name => page.locator('.tw-popover').getByRole('button', { name, exact: true });
  for (const name of ['成交量', '成交量', '放大', '还原', '成本线']) {
    await openTools();
    await setting(name).click();
  }
  await page.keyboard.press('Escape');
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
  const status = page.locator('.tw-foot [role="status"]');
  assert.equal(await status.innerText(), '状态未确认，请刷新后核对委托');
  assert.ok(await status.evaluate(el => el.getBoundingClientRect().bottom <= el.ownerDocument.documentElement.clientHeight));
  assert(await button('自定义委托').isDisabled());
  await button('刷新状态').click();
  await button('继续推进').waitFor();
  assert.equal(await status.innerText(), '委托已提交，仅需推进阶段');
  await button('继续推进').click();
  await button('观望至次日开盘').waitFor();
  assert.deepEqual(writes, ['orders', 'advance', 'advance']);
  await button(/委托与成交.*1 待成交/).click();
  await text('待成交').waitFor();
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
    await openTools();
    await setting('成交量').click();
    await page.locator('.tw-popover').waitFor({ state: 'detached' });
    await openTools();
    await setting('成交量').click();
    await page.locator('.tw-popover').waitFor({ state: 'detached' });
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
    if (process.argv.includes('--feedback')) {
      for (const size of [[656,665], [390,844], [1366,768]]) await run(browser, ...size);
      return;
    }
    if (process.argv.includes('--layout')) {
      for (const size of [[656,665], [360,740], [390,844], [697,665], [977,665], [1366,768]])
        await run(browser, ...size);
      return;
    }
    await run(browser, 840, 665);
    if (process.argv.includes('--menus')) return;
    if (process.argv.includes('--desktop')) {
      await run(browser, 977, 665);
      return;
    }
    for (const size of [[360,740],[390,844]]) await run(browser, ...size, true);
    for (const size of [
      [656, 665],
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
