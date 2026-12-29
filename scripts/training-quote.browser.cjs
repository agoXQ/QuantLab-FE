const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const origin = process.env.TRAINING_URL || 'http://127.0.0.1:5246';

async function run(browser, width = 1366, height = 768) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: true });
  const errors = [],
    calls = [],
    orders = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(10000);
  page.setDefaultNavigationTimeout(30000);
  await page.addInitScript(() => {
    localStorage.setItem(
      'quantlab-auth',
      JSON.stringify({ version: 0, state: { accessToken: 'mock', userId: 1, isAuthenticated: true } }),
    );
  });
  const bars = Array.from({ length: 120 }, (_, i) => {
    const close = [17.39, 18.59, 18.3, 18.8][i - 116] ?? 17 + Math.sin(i) / 2;
    return {
      bar_index: 201 + i,
      open: i === 119 ? 17.82 : close - 0.1,
      close,
      high: close + 0.3,
      low: close - 0.3,
      volume: 15000 + 150 * i,
      partial: i === 119,
      tradable: true,
    };
  });
  const session = {
    session_id: '1',
    display_name: '匿名股票',
    blind_mode: true,
    current_stage: 1,
    status: 'RUNNING',
    bar_count: 30,
    current_bar_index: 320,
    current_cash: 44945,
    current_asset: 44945,
    initial_asset: 44945,
    fee_config: { buy_commission_rate: 0.0003, min_commission: 5 },
    revealed_bars: bars,
    orders: [],
    trades: [],
  };
  // Never contact an external host or the actual API. Inspect chart coordinates in this fixture only.
  await page.route('**/*', async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.endsWith('/TrainingKLineChart.tsx')) {
      const response = await route.fetch();
      const body = (await response.text()).replace(
        'chartRef.current = chart;',
        'chartRef.current = globalThis.quoteChart = chart;',
      );
      return route.fulfill({ response, body });
    }
    if (!url.pathname.startsWith('/api/')) return route.continue();
    const action = url.pathname.split('/').pop();
    calls.push([request.method(), action]);
    if (action === 'orders' && request.method() === 'POST') orders.push(request.postDataJSON());
    if (action === 'advance') {
      bars.at(-1).partial = false;
      session.current_stage = 2;
    }
    return route.fulfill({
      json: {
        code: 0,
        data: {
          session,
          items: [],
          rows: [],
          account: {},
          training_start_bar_index: 320,
          batch_id: 'mock',
          bars,
          order: { order_id: '1', status: 'PENDING' },
        },
      },
    });
  });
  const button = (name) => page.getByRole('button', { name }).first();
  await page.goto(origin + '/trainings', { timeout: 30000 });
  await page.getByText('继续上次训练', { exact: true }).click();
  await button(/半仓买入/).waitFor();
  await page.waitForFunction(() => globalThis.quoteChart?.timeScale().logicalToCoordinate(117) > 0);
  await page.waitForTimeout(350);
  const at = (index, sub = false) =>
    page.evaluate(
      ({ index, sub }) => {
        const main = globalThis.quoteChart;
        const rect = main.panes()[0].getHTMLElement().getBoundingClientRect();
        const y = sub
          ? globalThis.document.querySelector('.ql-pane').getBoundingClientRect().bottom + 14
          : rect.top + rect.height / 2;
        return [rect.left + main.timeScale().logicalToCoordinate(index - 201), y];
      },
      { index, sub },
    );
  const quote = async (expected) => {
    const values = page.locator('.tw-quote-values');
    const actual = await values.evaluate(async (node, wanted) => {
      const text = () => node.innerText.replaceAll('−', '-').replace(/\s/g, '');
      // Inspection is coalesced at animation-frame boundaries.
      for (let i = 0; i < 60; i++) {
        await new Promise(globalThis.requestAnimationFrame);
        if (i >= 2 && text() === wanted) break;
      }
      return text();
    }, expected);
    assert.equal(actual, expected);
  };
  await quote('17.82-2.62%');
  const before = calls.length;
  await page.mouse.move(...(await at(318)));
  await quote('18.59+6.90%');
  await page.mouse.move(...(await at(319)));
  await quote('18.30-1.56%');
  assert.deepEqual(calls.slice(before), []);
  console.log(width, 'AC-09 main PASS');
  await page.mouse.click(...(await at(318)));
  await page.mouse.move(...(await at(319, true)));
  await quote('18.30-1.56%');
  await page.mouse.move(3, 2);
  await quote('17.82-2.62%');
  const board = async (index) => {
    if (width <= 840) await button(/^看板$/).click();
    assert.ok((await page.locator('.ql-board strong').innerText()).includes('第 ' + index + ' 根'));
    if (width <= 840) await page.keyboard.press('Escape');
  };
  await board(318);
  await page.mouse.move(...(await at(318, true)));
  await quote('18.59+6.90%');
  assert.match(await button(/半仓买入/).innerText(), /12 手/);
  assert.match(await button(/全仓买入/).innerText(), /25 手/);
  await page.locator('.ql-pane').first().hover();
  await quote('17.82-2.62%');
  await page.mouse.move(...(await at(319)));
  await quote('18.30-1.56%');
  await page.locator('.tw-canvas').dispatchEvent('pointercancel');
  await quote('17.82-2.62%');
  await page.mouse.move(...(await at(318)));
  await quote('18.59+6.90%');
  await page.mouse.move(...(await at(320)));
  await quote('17.82-2.62%');
  await page.waitForTimeout(550);
  await page.mouse.click(...(await at(318)));
  await page.mouse.move(4, 3);
  await board(320);
  await page.mouse.move(...(await at(318)));
  await quote('18.59+6.90%');
  await page.evaluate(() => globalThis.dispatchEvent(new Event('blur')));
  await quote('17.82-2.62%');
  assert.deepEqual(calls.slice(before), []);
  console.log(width, 'AC-09 pin, move, restore PASS');

  if (width <= 840) {
    await page.touchscreen.tap(...(await at(318)));
    await quote('18.59+6.90%');
    await page.touchscreen.tap(135, 10);
    await quote('17.82-2.62%');
    await board(318);
    await page.waitForTimeout(550);
    await page.touchscreen.tap(...(await at(318)));
    await quote('17.82-2.62%');
    await board(320);
    await page.touchscreen.tap(...(await at(318, true)));
    await quote('18.59+6.90%');
    await page.keyboard.press('Escape');
    await quote('17.82-2.62%');
    await board(320);
    const cdp = await page.context().newCDPSession(page);
    const [x, y] = await at(319, true);
    const touch = (type, dy) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x, y: y + dy }],
      });
    await touch('touchStart', 0);
    await touch('touchMove', 20);
    await touch('touchMove', 38);
    await touch('touchEnd', 0);
    await cdp.detach();
    await quote('17.82-2.62%');
    await board(320);
    console.log(width, 'touch PASS');
  }

  // The order form is covered by a drawer. Dispatch a chart event under that
  // overlay to verify that an in-flight chart update cannot replace a draft.
  await page.waitForTimeout(550);
  await page.mouse.click(...(await at(318)));
  assert.deepEqual(
    calls.filter(([method]) => method === 'POST'),
    [],
  );
  if (width > 840) {
    await button('自定义委托').click();
    const field = (label) => page.getByLabel(label, { exact: true }).first();
    assert.ok((await page.locator('.ant-drawer .tw-tag').innerText()).includes('17.82'));
    await field('委托类型').selectOption('LIMIT');
    assert.equal(await field('委托价').inputValue(), '17.82');
    await field('委托价').fill('20');
    await field('手数').fill('2');
    const [clientX, clientY] = await at(319);
    const graph = page.locator('.tw-canvas > .tv-lightweight-charts tr').first().locator('canvas').nth(1);
    await graph.dispatchEvent('pointermove', { pointerType: 'mouse', clientX, clientY });
    await quote('18.30-1.56%');
    assert.equal(await field('委托价').inputValue(), '20');
    assert.equal(await field('手数').inputValue(), '2');
    assert.deepEqual(orders, []);
    await button(/^买入$/).click();
  } else {
    await button(/全仓买入/).click();
  }
  await button('观望至次日开盘').waitFor();
  await quote('18.80+2.73%');
  await board(320);
  assert.deepEqual(
    calls.filter(([method]) => method === 'POST'),
    [
      ['POST', 'orders'],
      ['POST', 'advance'],
    ],
  );
  assert.deepEqual(orders, [
    width > 840
      ? { order_type: 'LIMIT', price: 20, hand_count: 2, side: 'BUY', time_in_force: 'DAY' }
      : { order_type: 'MARKET', hand_count: 25, side: 'BUY', time_in_force: 'STAGE' },
  ]);
  console.log(width, 'orders and stage reset PASS');
  assert.deepEqual(errors, []);
  await page.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    await run(browser);
    await run(browser, 390, 844);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
