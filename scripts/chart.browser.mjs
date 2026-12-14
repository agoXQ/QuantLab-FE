import assert from 'node:assert/strict';
import { createServer } from 'vite';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const server = await createServer({ server: { port: 5386, host: '127.0.0.1', open: false } });
await server.listen();
const browser = await chromium.launch();
let fails = 0;
try {
  for (const width of [360, 1366, 320, 390, 697, 977, 1280]) {
    const p = await browser.newPage({ viewport: { width, height: 844 }, hasTouch: width < 700 });
    const errors = [];
    p.on('pageerror', (e) => {
      errors.push(e);
      console.error(e.stack);
    });
    p.setDefaultTimeout(5000);
    await p.route('**/pane-test', (r) =>
      r.fulfill({
        contentType: 'text/html',
        body: '<meta name="viewport" content="width=device-width"><body style="background:#151920;color:white;margin:0"><div id="root"></div><script type="module" src="/@vite/client"></script></body>',
      }),
    );
    await p.goto(server.resolvedUrls.local[0] + 'pane-test');
    await p.evaluate(async () => {
      const rr = await import('/@react-refresh');
      rr.default.injectIntoGlobalHook(window);
      window.$RefreshReg$ = () => {};
      window.$RefreshSig$ = () => (t) => t;
      window.__vite_plugin_react_preamble_installed__ = true;
      const { mount } = await import('/scripts/chart-fixture.jsx');
      mount('training');
    });
    await p.waitForSelector('canvas', { timeout: 12000 });
    async function check(name, fn) {
      try {
        await fn();
        console.log(width, name, 'PASS');
      } catch (e) {
        fails++;
        console.log(width, name, e.message.slice(0, 650));
      }
    }

    const click = (t) => p.getByRole('button', { name: t, exact: true }).first().click();
    await p.route('**/api/v1/trainings/**', (r) =>
      r.fulfill({ json: { code: 0, data: { version: 'training', rows: [] } } }),
    );
    await check('1.3', async () => {
      await click('4 张副图');
      await p.waitForSelector('.ql-pane:nth-of-type(1),.ql-pane');
      assert.equal(await p.locator('.ql-pane').count(), 4);
      await click('0 张副图');
      assert.equal(await p.locator('.ql-pane').count(), 0);
    });
    await check('1.4', async () => {
      await click('指标库');
      await p.getByPlaceholder('搜索指标名称或代码').fill('CCI');
      await click('收藏 CCI');
      await click('添加 CCI');
      await p.locator('.ql-lib').waitFor({ state: 'hidden' });
      await p.mouse.move(1, 1);
      await p.waitForSelector('.ql-pane');
    });
    await check('1.5', async () => {
      await click('展开看板');
      assert.equal((await p.locator('.ql-board dd').count()) >= 20, true);
      await click('收起看板');
    });
    await check('1.6', async () => {
      await p.mouse.move(1, 1);
      await p.waitForFunction(() => document.querySelectorAll('.ql-board dd')[3].textContent === '—');
      assert.equal(await p.locator('.ql-board dd').nth(3).textContent(), '—');
      assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.equal(errors.length, 0);
    });
    if (width === 1366) {
      await click('4 张副图');
      const timing = await p.evaluate(async () => {
        const frame = () => new Promise((resolve) => requestAnimationFrame(resolve)),
          elapsed = [];
        for (let n = 0; n < 106; n++) {
          const t = performance.now();
          document.querySelector('[aria-label="' + (3 + (n % 2)) + ' 张副图"]').click();
          await frame();
          if (n >= 6) elapsed.push(performance.now() - t);
        }
        const canvas = document.querySelector('.tv-lightweight-charts canvas:last-child');
        const box = canvas.getBoundingClientRect(),
          cursor = [];
        for (let i = 0; i < 305; i++) {
          const t = performance.now();
          canvas.dispatchEvent(
            new MouseEvent('mousemove', {
              bubbles: true,
              clientX: box.x + 10 + (i % 200),
              clientY: box.y + 35,
            }),
          );
          await frame();
          if (i >= 5) cursor.push(performance.now() - t);
        }
        return [elapsed.sort((a, b) => a - b)[94], cursor.sort((a, b) => a - b)[284]];
      });
      console.log('p95 100 switches / 300 cursor frames', timing);
      assert(timing[0] <= 150 && timing[1] <= 32);
    }
    await p.evaluate(async () => {
      const { mount } = await import('/scripts/chart-fixture.jsx');
      mount('replay');
    });
    await p.waitForFunction(
      () =>
        document.querySelector('.ql-board dd:nth-child(2)') &&
        document.querySelectorAll('.ql-board dd')[3].textContent !== '—',
    );
    let requests = 0;
    const history = Array.from({ length: 240 }, (_, i) => ({
      trade_date: new Date(Date.UTC(2025, 0, i + 1)).toISOString().slice(0, 10),
      code: '000001.SZ',
      pre_close: 10,
      open: 10,
      high: 12,
      low: 9,
      close: 10 + i / 240,
      volume: 1e5,
      amount: 2e6,
    }));
    await p.route('**/api/v1/**', async (r) => {
      const u = new URL(r.request().url()),
        path = u.pathname;
      let data = { items: [] };
      if (path.includes('securities')) data = { security: { stock_code: '000001', stock_name: '测试个股' } };
      if (path.endsWith('history'))
        data = {
          items: u.searchParams.get('to') < history[0].trade_date ? [] : history,
          chart_ready: true,
          source: 'daoshare',
          version: '123',
        };
      if (path.endsWith('chart-context')) {
        requests++;
        data = {
          version: '123',
          rows: history.map((b, i) => ({
            trade_date: b.trade_date,
            bar_close: b.close,
            values: {
              pre_close: 10,
              turnover_rate: 5,
              ma5: 40,
              ma20: 55,
              ma60: 70,
              elg: 50,
              lg: -10,
              c15: 8,
              c50: 10,
              c85: 12,
              winner: 60,
              margin: 100,
              balance: 200,
            },
          })),
        };
      }
      await r.fulfill({ json: { code: 0, data } });
    });
    await check('stock context and cursor', async () => {
      await p.evaluate(async () => {
        const { mount } = await import('/scripts/chart-fixture.jsx');
        mount('stock');
      });
      await click('三图示例');
      await p.locator('#stock .ql-pane').filter({ hasText: '5日% 40.00' }).waitFor();
      await click('展开看板');
      await p.locator('#stock .ql-board').getByText('40.00元', { exact: true }).waitFor();
      const box = p.locator('#stock .tv-lightweight-charts').first();
      await box.scrollIntoViewIfNeeded();
      const pos = await box.boundingBox();
      const before = requests;
      await p.mouse.move(pos.x + 52, pos.y + 65);
      await p.mouse.move(pos.x + 190, pos.y + 75, { steps: 10 });
      assert.equal(requests, before);
      assert.equal(await p.locator('#stock .ql-board dd').count(), 24);
      assert.equal(errors.length, 0);
      await click('收起看板');
      await click('4 张副图');
      await p.locator('#stock .ql-pane').nth(3).waitFor();
      await p.locator('#stock .ql-pane button').first().click();
      await p.getByPlaceholder('搜索指标名称或代码').fill('筹码集中度');
      await click('替换 筹码集中度');
      await p.locator('.ql-lib').waitFor({ state: 'hidden' });
      await p.locator('#stock .ql-pane').filter({ hasText: '40.00' }).first().waitFor();
      assert.equal(await p.locator('#stock .ql-pane').count(), 4);
      if (process.env.CHART_SCREENSHOTS)
        await p.screenshot({
          path: process.env.CHART_SCREENSHOTS + '/stock-' + width + '.png',
          fullPage: true,
        });
    });
    if (width === 360) {
      await check('coverage, retry and fallback', async () => {
        const cycle = async (id) => {
          await p.evaluate(async (id) => {
            const { mount } = await import('/scripts/chart-fixture.jsx');
            localStorage.setItem('ql.training.panes.v2', JSON.stringify([id]));
            mount(id);
          }, id);
        };
        const keys = await p.evaluate(
          async () => (await import('/src/indicators/stockIndicators.ts')).paneKeys,
        );
        for (const id of keys) {
          await cycle(id);
          await p.waitForFunction((id) => document.querySelector('.ql-pane')?.dataset.indicator === id, id);
          assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        }
        await p.route('**/api/v1/trainings/**', (r) =>
          r.fulfill({ status: 503, json: { code: 503, message: 'offline' } }),
        );
        await cycle('chips');
        await p.getByText('附加行情加载失败', { exact: false }).first().waitFor();
        await p.route('**/api/v1/trainings/**', (r) =>
          r.fulfill({ json: { code: 0, data: { version: 'training', rows: [] } } }),
        );
        await click('重试');
        await p.getByText('附加行情加载失败', { exact: false }).first().waitFor({ state: 'hidden' });
        await p.evaluate(() => localStorage.setItem('ql.chart.legacy', '1'));
        await cycle('macd');
        await p.locator('.ql-controls').waitFor({ state: 'hidden' });
        await p.waitForSelector('canvas');
        assert.equal(errors.length, 0);
      });
    }
    await p.close();
  }
} finally {
  await browser.close();
  await server.close();
}
process.exitCode = Number(fails > 0);
