// Use the real chart library. Instrument both instances only in this Vite fixture.
/* global document, requestAnimationFrame */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const origin = process.env.TRAINING_URL || 'http://127.0.0.1:5246';

async function fixture(browser, width, height, ids, dpr = 1, closed = false, context) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: dpr, hasTouch: true });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((panes) => {
    localStorage.setItem(
      'quantlab-auth',
      JSON.stringify({ version: 0, state: { accessToken: 'mock', userId: 1, isAuthenticated: true } }),
    );
    localStorage.setItem('ql.training.panes.v2', JSON.stringify(panes));
  }, ids);
  const bars = Array.from({ length: 180 }, (_, i) => {
    const close = 16 + Math.sin(i / 6) + 0.2 * Math.sin(i * 1.3);
    const open = close + (i % 2 ? 0.2 : -0.2);
    return {
      bar_index: i + 141,
      open,
      close,
      high: close + 0.3 + (i % 5) * 0.07,
      low: close - 0.4,
      volume: i % 2 ? 140000000 : 30000000,
      partial: !closed && i === 179,
    };
  });
  const session = {
    session_id: '1',
    display_name: '匿名股票',
    blind_mode: true,
    current_cash: 44945,
    current_asset: 44945,
    initial_asset: 44945,
    status: 'RUNNING',
    current_stage: closed ? 2 : 1,
    bar_count: 30,
    current_bar_index: 320,
    revealed_bars: bars,
    fee_config: { buy_commission_rate: 0.0003, min_commission: 5 },
    orders: [],
    trades: [],
  };
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.continue();
    if (context && url.pathname.endsWith('/chart-context')) return context(route, bars);
    const data = {
      items: [],
      account: {},
      session,
      training_start_bar_index: 320,
      batch_id: '1',
      bars,
      orders: [],
      trades: [],
      rows: [],
    };
    await route.fulfill({ json: { code: 0, data } });
  });
  await page.route('**/TrainingKLineChart.tsx*', async (route) => {
    const response = await route.fetch();
    const body = (await response.text())
      .replace('chartRef.current = chart;', 'chartRef.current = globalThis.mainChart = chart;')
      .replace('subChartRef.current = subChart;', 'subChartRef.current = globalThis.subChart = subChart;');
    await route.fulfill({ response, body });
  });
  await page.goto(origin + '/trainings', { timeout: 30000 });
  await page.getByText('继续上次训练', { exact: true }).first().click();
  await page.locator('.tw-canvas canvas').first().waitFor();
  await page.mouse.move(1, 1);
  await stable(page);
  // The empty primary row is overlaid with a separate chart. Even labels
  // attached to the primary can cover data if their stacking order is higher.
  const covered = await page.locator('.tw-pane-scroll').evaluate((scroll) => {
    const box = scroll.getBoundingClientRect();
    return [...document.querySelectorAll('.tw-canvas a')].some((link) => {
      const rect = link.getBoundingClientRect();
      return rect.width && rect.top < box.bottom && rect.bottom > box.top &&
        link.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    });
  });
  assert.equal(covered, false, 'floating chart link obscures indicator data');
  return { page, errors };
}

async function stable(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (let i = 0; i < 12; i++) await new Promise(requestAnimationFrame);
  });
}

async function metrics(page) {
  return page.evaluate(() => {
    const main = globalThis.mainChart,
      sub = globalThis.subChart;
    const panes = sub ? sub.panes() : main.panes().slice(1);
    const headers = document.querySelectorAll('.tw-canvas .ql-pane');
    const canvas = document.querySelector('.tw-canvas').getBoundingClientRect();
    const mainRect = main.panes()[0].getHTMLElement().getBoundingClientRect();
    return {
      height: canvas.height,
      main: mainRect.height,
      axis: main.timeScale().height(),
      panes: panes.map((p, i) => {
        const r = p.getHTMLElement().getBoundingClientRect();
        const header = headers[i].getBoundingClientRect();
        const margins = p.priceScale('right').options().scaleMargins;
        const net =
          r.bottom - margins.bottom * r.height - Math.max(header.bottom, r.top + margins.top * r.height);
        return { height: r.height, header: header.height, top: r.top, net };
      }),
    };
  });
}

async function check(browser, ...args) {
  const { page, errors } = await fixture(browser, ...args);
  try {
    const m = await metrics(page);
    const status = page.locator('.tw-foot [role="status"]');
    assert.match(await status.innerText(), args[4]
      ? /当前 第 1 天收盘.*下一步 第 2 天开盘/
      : /当前 第 1 天开盘.*下一步 今日收盘/);
    const box = await status.boundingBox();
    assert.ok(box && box.y >= 0 && box.y + box.height <= args[1] + 1 && box.x + box.width <= args[0] + 1);
    if (process.env.TRAINING_SCREEN && args[3] === 1)
      await page.screenshot({ path: process.env.TRAINING_SCREEN + args[0] + '-' + args[2][1] + '.png' });
    console.log(args, JSON.stringify(m));
    assert.equal(m.panes.length, 2);
    for (const p of m.panes)
      assert.ok(p.net >= 80, 'sub-chart has less than 80px of unobstructed drawing height: ' + p.net);
    assert.ok(m.main >= 190);
    await verifyAligned(page);
    const visible = await page.evaluate(() => {
      const { mainChart, subChart } = globalThis;
      const scroll = document.querySelector('.tw-pane-scroll');
      const frame = document.querySelector('.training-indicator-chart');
      const bars = mainChart.timeScale().getVisibleLogicalRange();
      const controls = [...document.querySelectorAll('.tw-quick button,.tw-side .tw-pair button')];
      const plots = subChart.panes().map((row, i) => {
        const header = document.querySelectorAll('.tw-canvas .ql-pane')[i].getBoundingClientRect();
        const rect = row.getHTMLElement().getBoundingClientRect();
        const series = row.getSeries().filter((s) => s.options().visible);
        return series.map((s) => {
          const data = s
            .data()
            .slice(Math.ceil(bars.from), Math.floor(bars.to) + 1)
            .map((p) => p.value)
            .filter(Number.isFinite);
          const from = Math.min(...data),
            to = Math.max(...data);
          const ys = [from, to].map((v) => s.priceToCoordinate(v));
          return {
            from,
            to,
            ys,
            clear: ys.every((y) => y != null && rect.top + y > header.bottom && y < rect.height),
          };
        });
      });
      return {
        plots,
        overflow: [scroll, frame].map((el) => el.scrollHeight - el.clientHeight),
        controls: controls.filter((el) => {
          const r = el.getBoundingClientRect();
          return (
            r.width &&
            r.height &&
            r.top >= 0 &&
            r.bottom <= globalThis.innerHeight &&
            r.left >= 0 &&
            r.right <= globalThis.innerWidth + 1
          );
        }).length,
      };
    });
    assert.deepEqual(visible.overflow, [0, 0]);
    assert.equal(visible.controls, 6);
    assert.ok(
      visible.plots.flat().every((s) => s.clear && s.from < s.to),
      JSON.stringify(visible.plots),
    );
    if (args[2][1] === 'macd') assert.ok(visible.plots[1].some((s) => s.from < 0 && s.to > 0));
    await page.setViewportSize({ width: args[0], height: args[1] + 100 });
    await verifyAligned(page);
    const taller = await metrics(page);
    assert.ok(taller.main > m.main && taller.panes[0].net > m.panes[0].net);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

async function verifyAligned(page) {
  await stable(page);
  const info = await page.evaluate(() => {
    const { mainChart, subChart } = globalThis;
    const a = mainChart.timeScale(),
      b = subChart.timeScale();
    const { from, to } = a.getVisibleLogicalRange();
    const errors = [Math.ceil(from), Math.round((from + to) / 2), Math.floor(to)].map((i) =>
      Math.abs(a.logicalToCoordinate(i) - b.logicalToCoordinate(i)),
    );
    return {
      errors,
      widths: [mainChart.paneSize(0).width, subChart.paneSize(0).width],
      range: [a.getVisibleLogicalRange(), b.getVisibleLogicalRange()],
    };
  });
  assert.ok(
    info.errors.every((n) => Number.isFinite(n) && n <= 1),
    JSON.stringify(info),
  );
  return info.range[0];
}
async function history(browser) {
  const { page, errors } = await fixture(browser, 656, 665, ['margin', 'breadth']);
  await verifyAligned(page);
  let requests = 0;
  let release;
  const pending = new Promise((resolve) => (release = resolve));
  await page.route('**/sessions/1/bars*', async (route) => {
    requests++;
    await pending;
    assert.equal(new URL(route.request().url()).searchParams.get('before_bar_index'), '141');
    const bars = Array.from({ length: 13 }, (_, i) => ({
      bar_index: i + 128,
      open: 9,
      high: 11,
      low: 9,
      close: 10,
      volume: 100,
    }));
    bars.push({ bar_index: 320, open: 99, close: 99 });
    await route.fulfill({ json: { code: 0, data: { bars, has_more: false } } });
  });
  const price = page.locator('.tw-quote b');
  const initial = await price.innerText();
  const box = await page.locator('.tw-pane-scroll').boundingBox();
  await page.mouse.move(box.x + 100, box.y + 70);
  await stable(page);
  assert.notEqual(await price.innerText(), initial, 'an empty pane still has dates');
  await page.mouse.move(1, 1);
  await stable(page);
  await page.evaluate(() => globalThis.mainChart.timeScale().setVisibleLogicalRange({ from: 3, to: 57 }));
  await stable(page);
  await page.setViewportSize({ width: 977, height: 665 });
  await verifyAligned(page);
  release();
  await page.waitForFunction(() => globalThis.mainChart.panes()[0].getSeries()[0].data().length === 193);
  const range = await verifyAligned(page);
  assert.equal(requests, 1);
  assert.equal(await price.innerText(), initial);
  assert.ok(Math.abs(range.from - 16) < 0.1 && Math.abs(range.to - 70) < 0.1, JSON.stringify(range));
  assert.deepEqual(errors, []);
  await page.close();
  console.log('Empty pane and 13-bar prepend PASS');
}

async function sync(browser) {
  const { page, errors } = await fixture(browser, 656, 665, ['volume', 'atr']);
  const original = await verifyAligned(page);
  const quote = page.locator('.tw-quote b');
  const stage = await quote.innerText();
  const plot = await page.locator('.tw-canvas').boundingBox();
  const y = plot.y + 55;
  await page.mouse.click(180, y);
  await stable(page);
  const hovered = await quote.innerText();
  assert.notEqual(hovered, stage);
  await page.mouse.click(180, y);
  await stable(page);
  assert.equal(await quote.innerText(), stage);
  await page.mouse.move(181, y);
  await stable(page);
  assert.equal(await quote.innerText(), hovered, 'resume hover after unpinning');
  await page.evaluate(() => globalThis.mainChart.timeScale().setVisibleLogicalRange({ from: 95, to: 151 }));
  const adjusted = await verifyAligned(page);
  assert.notDeepEqual(adjusted, original);
  const value = await page.evaluate((x) => {
    const chart = globalThis.mainChart;
    return chart.panes()[0].getSeries()[0].data()[chart.timeScale().coordinateToLogical(x)].close.toFixed(2);
  }, 181);
  assert.equal(await quote.innerText(), value, 're-evaluate a stationary cursor after range change');
  const rect = await page.locator('.tw-pane-scroll').boundingBox();
  await page.mouse.move(250, rect.y + 60);
  await page.mouse.down();
  await page.mouse.move(360, rect.y + 60, { steps: 8 });
  await page.mouse.up();
  const dragged = await verifyAligned(page);
  assert.ok(dragged.from < adjusted.from - 2, JSON.stringify(dragged));
  await page.mouse.wheel(0, -90);
  const zoomed = await verifyAligned(page);
  assert.ok(zoomed.to - zoomed.from < dragged.to - dragged.from);
  await page.setViewportSize({ width: 977, height: 665 });
  const restored = await verifyAligned(page);
  assert.ok(
    Math.abs(restored.from - zoomed.from) < 0.1 && Math.abs(restored.to - zoomed.to) < 0.1,
    JSON.stringify({ restored, zoomed }),
  );
  assert.deepEqual(errors, []);
  await page.close();
  console.log('Cross-chart zoom and drag PASS');
}

async function overflow(browser, width, height) {
  const { page, errors } = await fixture(browser, width, height, ['volume', 'atr', 'macd', 'rsi']);
  const m = await metrics(page);
  const viewport = page.locator('.tw-pane-scroll');
  const current = () =>
    page.evaluate(() => {
      const c = globalThis.mainChart;
      const plot = c.panes()[0].getHTMLElement().getBoundingClientRect();
      const box = document.querySelector('.tw-canvas').getBoundingClientRect();
      return [
        plot.y,
        plot.height,
        box.bottom - c.timeScale().height(),
        document.querySelector('.tw-quick').getBoundingClientRect().y,
      ];
    });
  const range = await verifyAligned(page);
  const before = await current();
  assert.ok(
    m.main >= 190 && m.panes.every((p) => p.net >= 80),
    'four indicators must not squeeze the main chart or obscure data',
  );
  const start = await viewport.boundingBox();
  await page.mouse.move(130, start.y + 55);
  if (width === 360) {
    const session = await page.context().newCDPSession(page);
    // The first tap during a touch fling can stop momentum instead of activating the button.
    await viewport.evaluate((el) => {
      el.addEventListener('scrollend', () => { el.dataset.scrollEnded = 'true'; }, { once: true });
    });
    const slide = (type, dy) =>
      session.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x: 120, y: start.y + start.height - 15 - dy }],
      });
    await slide('touchStart', 0);
    for (const distance of [28, 82, 154, 250, 325]) await slide('touchMove', distance);
    await slide('touchEnd', 325);
    await page.locator('.tw-pane-scroll[data-scroll-ended="true"]').waitFor();
  } else await page.mouse.wheel(0, 550);
  await page.waitForFunction(() => {
    const el = document.querySelector('.tw-pane-scroll');
    return el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
  });
  assert.deepEqual(await current(), before);
  assert.deepEqual(await verifyAligned(page), range);
  const last = await page.locator('[data-indicator=rsi]').boundingBox();
  assert.ok(last.y > start.y && last.y + m.panes[3].height <= start.y + start.height + 1);
  if (process.env.TRAINING_SCREEN)
    await page.screenshot({ path: process.env.TRAINING_SCREEN + width + '-four.png' });
  await page.getByRole('button', { name: '回到第一张副图' }).click();
  await page.waitForFunction(() => document.querySelector('.tw-pane-scroll').scrollTop === 0);
  await page.getByRole('button', { name: '查看下一张副图' }).first().click();
  await page.waitForFunction(() => document.querySelector('.tw-pane-scroll').scrollTop >= 110);
  await page.locator('[data-indicator=atr] [aria-label^=关闭]').click();
  await stable(page);
  assert.deepEqual(
    await page.locator('.tw-canvas .ql-pane').evaluateAll((nodes) => nodes.map((el) => el.dataset.indicator)),
    ['volume', 'macd', 'rsi'],
  );
  assert.deepEqual(await current(), before);
  assert.deepEqual(await verifyAligned(page), range);
  const select = async (n) => {
    await page.getByRole('button', { name: '指标', exact: true }).click();
    await page.getByRole('button', { name: n + ' 张副图', exact: true }).click();
    if (await page.locator('.tw-popover').isVisible()) await page.keyboard.press('Escape');
    await stable(page);
    assert.equal(await page.locator('.tw-canvas .ql-pane').count(), n);
    assert.equal(await page.locator('.tw-canvas .tv-lightweight-charts').count(), n > 1 ? 2 : 1);
    if (n > 1) await verifyAligned(page);
  };
  await select(4);
  await page.evaluate(() => globalThis.mainChart.timeScale().setVisibleLogicalRange({ from: 82, to: 132 }));
  const zoomed = await verifyAligned(page);
  const main = await page.locator('.tw-canvas').boundingBox();
  await page.mouse.click(main.x + 110, main.y + 55);
  await page.mouse.move(1, 1);
  const board = page.getByRole('button', { name: '看板', exact: true });
  await board.click();
  const pin = await page.locator('.ql-board strong').innerText();
  assert.doesNotMatch(pin, /第 320 根/);
  await page.keyboard.press('Escape');
  for (const n of [2, 1, 0, 2]) {
    await select(n);
    const state = await page.evaluate(() => {
      const c = globalThis.mainChart;
      return {
        range: c.timeScale().getVisibleLogicalRange(),
        main: c.panes()[0].getHeight(),
        axis: c.timeScale().height(),
      };
    });
    assert.ok(state.axis > 0 && state.main >= (n === 1 ? 220 : 190));
    assert.ok(
      Math.abs(state.range.from - zoomed.from) < 0.1 && Math.abs(state.range.to - zoomed.to) < 0.1,
      JSON.stringify(state),
    );
    if (n) await board.click();
    assert.equal(await page.locator('.ql-board strong').innerText(), pin);
    if (n) await page.keyboard.press('Escape');
  }
  assert.deepEqual(errors, []);
  await page.close();
  console.log('Sub-chart scroll and retained selection PASS', width);
}

async function resize(browser) {
  const { page, errors } = await fixture(browser, 656, 620, ['volume', 'margin']);
  await page
    .locator('.ql-pane')
    .nth(1)
    .evaluate((el) => (el.style.minHeight = '76px'));
  await stable(page);
  const m = await metrics(page);
  console.log('wrapped', JSON.stringify(m));
  assert.ok(m.panes[1].net >= 80, 'tall header must leave 80px after reflow');
  assert.deepEqual(errors, []);
  await page.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    const suite = {
      history,
      sync,
      resize,
      recovery: () => require('./training-recovery.browser.cjs')(browser, fixture, stable, metrics, assert),
      overflow: async () => {
        await overflow(browser, 656, 665);
        await overflow(browser, 360, 740);
      },
    };
    if (process.argv[2] && process.argv[2] !== 'dual') return await suite[process.argv[2]](browser);
    if (!process.argv[2]) for (const run of Object.values(suite)) await run(browser);
    for (const [width, height] of [
      [656, 665],
      [360, 740],
      [390, 844],
      [697, 665],
      [977, 665],
      [1366, 768],
    ]) {
      await check(browser, width, height, ['volume', 'atr'], 1);
      await check(browser, width, height, ['volume', 'macd'], 2, true);
      if (width === 656) {
        await check(browser, width, height, ['volume', 'macd'], 1);
        await check(browser, width, height, ['volume', 'atr'], 2, true);
      }
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
