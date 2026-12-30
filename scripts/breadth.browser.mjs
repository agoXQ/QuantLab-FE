import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
let browser, server;
before(async () => {
  server = await createServer({ server: { host: '127.0.0.1', port: 5189, strictPort: true } });
  await server.listen();
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});
const date = '2025-01-04';
const summary = [5, 20, 60, 250].map((period) => ({
  period,
  eligible: 50,
  above: 30,
  pct: 60,
  delta_pp: 5,
  high: 23,
  low: 0,
  excluded: { halt: 1, short: 2, gap: 0, factor: 0 },
}));
const series = Array.from({ length: 60 }, (_, i) => ({
  date: new Date(Date.parse(date) - (59 - i) * 86400000).toISOString().slice(0, 10),
  summary: summary.map((x) => ({ ...x, pct: i === 9 ? null : 60 - ((59 - i) % 11) })),
}));
async function open(t, width = 1280) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  t.after(() => page.close());
  page.setDefaultTimeout(12000);
  page.on('pageerror', (e) => console.log(e.message));
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname;
    if (process.env.BREADTH_ORIGIN && path.includes('/breadth')) {
      const response = await route.fetch({ url: process.env.BREADTH_ORIGIN + path });
      await route.fulfill({ response });
      return;
    }
    const q = req.postDataJSON?.() ?? {};
    let data = { items: [] };
    if (path.endsWith('/overview'))
      data = {
        date,
        indices: [],
        breadth: { stock_count: 50, up_count: 30, flat_count: 0, down_count: 20, amount_yuan: 3000 },
      };
    if (path.endsWith('/sectors'))
      data = { date, items: [{ category: '行业板块', code: 'BK001', name: '测试行业', pct_chg: 0 }] };
    if (path.endsWith('/breadth'))
      data = {
        date,
        summary,
        series,
        status: 'ready',
        snapshot: 'v1',
        benchmarks: { [date]: { '000001.SH': 3210 } },
      };
    if (path.endsWith('/details'))
      data = {
        items: [
          { code: q.page === 2 ? '000021.SZ' : '000001.SZ', name: '样本股票', close: 10, reference: 9 },
        ],
        total: 23,
        page: q.page,
        page_size: 20,
        snapshot: 'v1',
      };
    if (q.scope === 'index' && q.code === '000300.SH') {
      data.membership_date = '2024-12-31';
      if (data.series) data.series = series.map((point) => ({
        ...point,
        membership_date: point.date >= '2024-12-31' ? '2024-12-31' : '2024-10-31',
      }));
    }
    await route.fulfill({ json: { code: 0, data } });
  });
  await page.goto(server.resolvedUrls.local[0] + 'markets');
  await page.getByText('市场涨跌分布', { exact: true }).waitFor();
  return page;
}
test('scope, exclusions and mobile', async (t) => {
  const p = await open(t, 360);
  assert.equal(await p.getByRole('heading', { name: '市场宽度' }).count(), 1);
  await p.getByText('60.0%', { exact: true }).first().waitFor();
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await p.getByLabel('宽度范围').selectOption('watchlist');
  const add = p.getByRole('link', { name: '请先添加自选股' });
  await add.waitFor();
  assert.equal(await add.getAttribute('href'), '/markets/stocks');
  assert.equal(await p.getByText('60.0%', { exact: true }).count(), 0);
});
test('independent trend lines', async (t) => {
  const p = await open(t);
  await p.getByLabel('显示 MA20').waitFor();
  assert.equal(await p.getByLabel('显示 MA20').count(), 1);
  await p.getByLabel('显示 MA20').uncheck();
  assert.ok(await p.getByLabel('显示 MA60').isChecked());
  await p.getByLabel('基准指数').selectOption('000905.SH');
  await p.getByText('基准指数数据缺失').waitFor();
  await p.locator('.ma-chart canvas').first().waitFor();
});
test('details and return', async (t) => {
  const p = await open(t);
  await p.waitForLoadState('networkidle');
  assert.equal(await p.getByLabel('20日新高明细').count(), 1);
  await p.getByLabel('20日新高明细').click();
  await p.getByRole('button', { name: '下一页', exact: true }).last().click();
  await p.getByText('000021.SZ').click();
  await p.waitForURL('**/markets/000021*');
  await p.goBack();
  await p.getByText('000021.SZ').waitFor();
});
if (process.env.BREADTH_ORIGIN && !process.env.BREADTH_V3)
  test('database through gateway and gRPC', async (t) => {
    const p = await open(t);
    await p.getByText('100.0%', { exact: true }).first().waitFor();
    assert.equal(await p.getByLabel('250日新高明细').textContent(), '25');
    await p.getByLabel('20日新高明细').click();
    await p.getByText('000001.SZ', { exact: true }).first().waitFor();
    await p.getByRole('button', { name: '下一页', exact: true }).last().click();
    await p.getByText('000025.SZ', { exact: true }).first().waitFor();
    await p.keyboard.press('Escape');
    await p.getByLabel('宽度范围').selectOption('industry:BK001');
    await p.waitForFunction(() => document.querySelector('[aria-label="20日新高明细"]')?.textContent === '1');
  });
test('delayed data and snapshot conflict', async (t) => {
  const p = await open(t);
  await p.route('**/markets/breadth/details', (route) =>
    route.fulfill({ status: 409, json: { code: 40001, message: '已更新' } }),
  );
  await p.getByLabel('20日新高明细').click();
  await p.getByText('统计已更新，刷新概览').click();
  await p.route('**/markets/breadth', async (route) => {
    if (route.request().postDataJSON().scope === 'index') {
      await new Promise((done) => setTimeout(done, 400));
      await route.fulfill({
        json: { code: 0, data: { date, summary: [], series: [], benchmarks: {}, reason: '过期指数' } },
      });
    } else await route.fallback();
  });
  await p.getByLabel('宽度范围').selectOption('index:000300.SH');
  await p.getByLabel('宽度范围').selectOption('all');
  await p.waitForLoadState('networkidle');
  assert.equal(await p.getByText('过期指数').count(), 0);
  await p.getByText('60.0%', { exact: true }).first().waitFor();
});
if (process.env.VITE_MARKET_BREADTH !== 'true')
  test('disabled flag keeps overview', async (t) => {
    const p = await open(t);
    assert.equal(await p.getByRole('heading', { name: '市场宽度' }).count(), 0);
  });

if (process.env.BREADTH_PREVIEW)
  test('illustrative preview', async (t) => {
    const p = await open(t);
    await p.route('**/markets/breadth', (route) => {
      const sample = summary.map((s, j) => ({
        ...s,
        eligible: [5190, 5110, 4990, 4730][j],
        above: [3934, 3221, 2550, 1820][j],
        pct: [75.8, 63, 51.1, 38.5][j],
        delta_pp: [6.3, 3.1, 1.2, -0.6][j],
        high: [0, 386, 216, 86][j],
        low: [0, 62, 38, 12][j],
      }));
      const points = {};
      const history = series.map((day, i) => {
        points[day.date] = { '000001.SH': 3200 + i * 3 + Math.sin(i / 5) * 38 + Math.sin(i * 1.2) * 10 };
        return {
          ...day,
          status: 'ready',
          summary: sample.map((x, j) => ({
            ...x,
            pct:
              x.pct -
              (59 - i) * 0.25 +
              (Math.sin(i / (4 + j)) + Math.cos(i * 1.6) * 0.24) * (10 - j) * Math.min(1, (59 - i) / 6),
          })),
        };
      });
      return route.fulfill({
        json: {
          code: 0,
          data: {
            date,
            summary: sample,
            series: history,
            benchmarks: points,
            status: 'ready',
            snapshot: 'preview',
          },
        },
      });
    });
    await p.reload();
    await p.getByText('75.8%').waitFor();
    await p.locator('.ma-chart canvas').first().waitFor();
    await p.locator('.ma-panel').screenshot({ path: process.env.BREADTH_PREVIEW });
  });
for (const width of [360, 1280]) {
  test('roster date ' + width, async (t) => {
    const p = await open(t, width);
    const scope = p.getByLabel('宽度范围');
    const label = p.getByText('成分近似 · 名单截至 2024-12-31', { exact: true });
    await scope.selectOption('index:000300.SH');
    await p.waitForLoadState('networkidle');
    assert.equal(await label.count(), 1);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await p.evaluate(() => {
      const original = CanvasRenderingContext2D.prototype.fillText;
      window.rosterLabels = [];
      CanvasRenderingContext2D.prototype.fillText = function (value, ...args) {
        if (String(value).includes('名单截至')) window.rosterLabels.push(value);
        return original.call(this, value, ...args);
      };
    });
    await p.locator('.ma-chart canvas').first().hover();
    await p.waitForFunction(() => window.rosterLabels.some((s) => s.includes('2024-10-31')));
    await p.getByLabel('基准指数').selectOption('000905.SH');
    assert.equal(await label.count(), 1);
    await p.getByLabel('20日新高明细').click();
    await p.getByRole('button', { name: '下一页', exact: true }).last().click();
    await p.getByText('000021.SZ').waitFor();
    assert.equal(await label.count(), 2);
    await p.keyboard.press('Escape');
    await scope.selectOption('all');
    await p.waitForLoadState('networkidle');
    assert.equal(await label.count(), 0);
  });
}

if (process.env.BREADTH_ORIGIN && process.env.BREADTH_V3)
  test('database roster through gateway and gRPC', async (t) => {
    const p = await open(t, 360);
    await p.getByLabel('宽度范围').selectOption('index:000300.SH');
    const label = p.getByText('成分近似 · 名单截至 2024-12-31', { exact: true });
    await label.waitFor();
    assert.equal(await p.getByLabel('250日新高明细').textContent(), '300');
    await p.getByLabel('250日新高明细').click();
    await p.getByRole('button', { name: '下一页', exact: true }).last().click();
    await p.getByText('000021.SZ', { exact: true }).waitFor();
    assert.equal(await label.count(), 2);
  });

test('previous close stays dated in the panel and details', async (t) => {
  const p = await open(t, 360);
  const previous = '2025-01-03';
  await p.route('**/markets/breadth', (route) => route.fulfill({
    json: { code: 0, data: {
      date: previous, as_of: previous, status: 'stale', reason: '当日宽度尚未更新',
      snapshot: 'last-good', summary, series: series.slice(0, -1), benchmarks: {},
    } },
  }));
  await p.getByLabel('宽度范围').selectOption('index:000300.SH');
  await p.getByText('当日宽度尚未更新').waitFor();
  assert.equal(await p.locator('.ma-panel header span').first().textContent(), previous + ' 收盘');
  const request = p.waitForRequest('**/markets/breadth/details');
  await p.getByLabel('20日新高明细').click();
  assert.equal((await request).postDataJSON().date, previous);
  await p.getByText('20日新高 · ' + previous).waitFor();
});
