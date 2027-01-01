import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { check, tdx } from './research-fixture.browser.mjs';

const ok = (r, data) => r.fulfill({ json: { code: 0, data } });
const date = (i) => new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10);
async function fixture({ p, state }, options = {}) {
  state.versions = [2, 1].map((n) => ({
    id: n * 12,
    strategy_id: 7,
    version_no: 'v' + n,
    formula_profile: tdx,
    formula_text: 'CLOSE>' + n,
    can_view_formula: true,
    can_execute_strategy: true,
    created_at: 1000 + n,
  }));
  state.strategy = { current_version_id: 24, status: 2, visibility: 2 };
  const requests = [];
  let bytes = 0;
  const jobs = Array.from({ length: options.size || 6 }, (_, i) => ({
    id: [269, 255, 243, 231, 219, 207][i] ?? 200 - i,
    version_id: i === 2 ? 12 : 24,
    strategy_id: 7,
    user_id: 71,
    start_date: '2020-01-01',
    end_date: '2026-12-31',
    initial_capital: 1000000,
    benchmark: '000300',
    status: i === 1 ? 'FAILED' : i === 4 ? 'RUNNING' : 'COMPLETED',
    finished_at: 1000 - i,
    ...options.job,
  }));
  await p.route('**/api/v1/backtests?*', (r) => {
    const v = Number(new URL(r.request().url()).searchParams.get('version_id'));
    const items = jobs.filter((j) => !v || v === j.version_id);
    return ok(r, {
      items,
      summaries: items.map((j) => ({
        ...j,
        job_id: j.id,
        has_report: j.status === 'COMPLETED' && j.id !== options.noReport,
        total_return: 0.17,
        spark: options.noSpark ? undefined : [1, 2, 1.5],
      })),
      next_cursor: options.cursor,
    });
  });
  await p.route('**/api/v1/backtests/*/*', async (r) => {
    const [raw, kind] = new URL(r.request().url()).pathname.split('/').slice(-2),
      id = Number(raw),
      job = jobs.find((j) => j.id === id);
    requests.push(raw + '/' + kind);
    if (options.intercept && (await options.intercept(id, kind, r))) return;
    const values = options.values || [100, 120, 90, 117];
    const equity_curve = values.map((v, i) => ({
      trade_date: options.dates?.[i] || date(i),
      total_asset: v * 10000,
      nav: v / 100,
      return_rate: v / 100 - 1,
      drawdown: 0,
    }));
    const report = {
      job_id: id,
      equity_curve,
      total_return: values.at(-1) / 100 - 1,
      annual_return: 0.1,
      volatility: 0,
      sharpe_ratio: 1,
      win_rate: 0,
      max_drawdown: options.dd ?? 0.25,
      ...options.report,
    };
    const benchmark = {
      job_id: id,
      strategy_id: 7,
      version_id: job.version_id,
      code: '000300.SH',
      initial_capital: 1000000,
      status: 'ok',
      points: equity_curve
        .map(({ trade_date }, i) => ({ trade_date, close: i === 0 ? 4000 : 4400 }))
        .filter((_, i) => !options.missing?.includes(i)),
      ...options.benchmark,
    };
    const payload = kind === 'report' ? { has_report: true, report } : benchmark;
    bytes += Buffer.byteLength(JSON.stringify(payload));
    return ok(r, payload);
  });
  const panel = p.locator('.strategy-trend'),
    rows = p.locator('.records tbody tr'),
    chart = panel.locator('svg.trend-plot'),
    mode = panel.getByLabel('叠加基线'),
    source = panel.getByRole('button', { name: /定位回测/ }),
    series = panel.locator('path.benchmark');
  const open = async () => {
    await p.goto('/strategies/7');
    if (!options.denied) await rows.first().waitFor();
  };
  await open();
  return { requests, panel, rows, chart, mode, source, series, open, bytes: () => bytes };
}
check('2.1', async (ctx) => {
  const { p } = ctx;
  const { panel, requests } = await fixture(ctx, { noSpark: true });
  assert.equal(await panel.count(), 1, 'missing spark must not hide #269');
  const toggle = panel.getByRole('button', { name: /资产走势/ });
  for (const width of [999, 1000]) {
    await p.locator('.strategy-detail').evaluate((el, w) => {
      el.style.width = w + 'px';
      el.style.maxWidth = 'none';
      el.style.padding = '0';
    }, width);
    await p.waitForFunction(
      (w) => document.querySelector('.strategy-trend button')?.ariaExpanded === String(w >= 1000),
      width,
    );
  }
  assert.equal(await panel.locator('a').getAttribute('href'), '/backtests/269');
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  assert(!requests.some((x) => !x.startsWith('269/')));
});
check('2.2', async (ctx) => {
  await ctx.p.setViewportSize({ width: 618, height: 665 });
  const { panel, requests, chart } = await fixture(ctx);
  assert.deepEqual(requests, []);
  await panel.getByRole('button', { name: /资产走势/ }).click();
  await ctx.p.locator('path.benchmark').waitFor();
  assert.deepEqual(requests, ['269/report', '269/benchmark']);
  await chart.waitFor();
});
check('2.3', async (ctx) => {
  const { p } = ctx;
  const { rows, panel, source } = await fixture(ctx, { noReport: 231 });
  const pick = rows.nth(2).locator('button');
  assert.equal(await pick.count(), 1, 'keyboard selection');
  for (const i of [1, 3, 4]) assert.equal(await rows.nth(i).locator('button').count(), 0);
  await pick.press('Space');
  await panel.locator('a[href="/backtests/243"]').waitFor();
  assert.equal(await panel.locator('.context').innerText(), 'v1');
  assert.equal(await p.locator('.records .trend-source').count(), 1);
  assert.equal(new URL(p.url()).search, '');
  await panel.getByText('回到最新').click();
  await panel.locator('a[href="/backtests/269"]').waitFor();
  await p.locator('.records .ant-pagination-next').click();
  await rows.first().click();
  await p.locator('.records .ant-pagination-prev').click();
  await source.click();
  await p.locator('.records .trend-source button:focus').waitFor();
  assert.match(await rows.first().innerText(), /#207/);
});
check('3.1', async (ctx) => {
  const { panel } = await fixture(ctx);
  await ctx.p.locator('path.benchmark').waitFor();
  for (const label of [
    '最高 120.00 万',
    '最低 90.00 万',
    '最大回撤 -25.00%',
    '最大涨幅 +30.00%',
    '期末 117.00 万',
    '-2.50%',
    '截至期末未收复',
  ])
    assert((await panel.textContent()).includes(label), label);
  await panel.getByText('最大回撤 -25.00%', { exact: true }).hover();
  await ctx.see('减少 30.00 万');
});
check('3.2', async (ctx) => {
  const { panel } = await fixture(ctx, { values: [120, 90, 119, 120], dates: [1, 4, 5, 7].map(date) });
  await ctx.p.locator('path.benchmark').waitFor();
  assert.match(await panel.textContent(), /3 天收复前高/);
  await panel.getByText('最大回撤 -25.00%', { exact: true }).hover();
  await ctx.see('历时 3 天');
  await ctx.see('2020-01-08');
});
check('3.3', async (ctx) => {
  const { panel, chart } = await fixture(ctx);
  await ctx.p.locator('path.benchmark').waitFor();
  assert.equal(await chart.count(), 1, 'keyboard plot');
  await chart.focus();
  await chart.press('ArrowLeft');
  await panel.getByRole('tooltip').getByText('2020-01-03').waitFor();
  await chart.press('Escape');
  assert.equal(await panel.getByRole('tooltip').count(), 0);
});
check('4.1', async (ctx) => {
  const { panel, mode, series, requests } = await fixture(ctx, { values: [103, 115], dd: 0 });
  await ctx.p.locator('path.benchmark').waitFor();
  assert.equal(await series.count(), 1, 'index path');
  assert.match(await panel.innerText(), /超额\s*\+5.00 个百分点/);
  await mode.selectOption('cash');
  await ctx.see('盈亏 +15.00 万');
  await mode.selectOption('off');
  assert.equal(await series.count(), 0);
  assert.deepEqual(requests, ['269/report', '269/benchmark']);
});
check('4.2', async (ctx) => {
  const { series, panel } = await fixture(ctx, { missing: [1, 3] });
  await series.waitFor({ state: 'attached' });
  assert.equal(await panel.locator('circle.isolated-price').count(), 2, 'isolated trading days');
  assert.equal(await series.count(), 1, 'broken line');
  assert.equal((await series.getAttribute('d')).match(/M/g).length, 2);
  assert.doesNotMatch(await panel.innerText(), /超额/);
});
for (const n of [242, 1697])
  check('5.1-' + n, async (ctx) => {
    const old = !!process.env.TREND_ORIGINAL;
    const strategyOnly = !!process.env.TREND_ONLY;
    const start = performance.now();
    const { panel, requests, series, bytes, rows, open } = await fixture(ctx, {
      size: 100,
      job: strategyOnly ? { benchmark: '' } : {},
      values: Array.from({ length: n }, (_, i) => 100 + i * 0.01),
      dd: 0,
    });
    const ready = old
      ? panel.locator('svg[role=img]').first()
      : strategyOnly
        ? panel.locator('.trend-plot')
        : series;
    await ready.waitFor();
    const times = [performance.now() - start];
    if (!old) {
      assert.deepEqual(requests, strategyOnly ? ['269/report'] : ['269/report', '269/benchmark']);
      await ready.waitFor();
    }
    for (let i = 1; i < 5; i++) {
      const before = performance.now();
      await open();
      await ready.waitFor();
      times.push(performance.now() - before);
    }
    const switches = [];
    if (!old)
      for (let i = 0; i < 6; i++) {
        const before = performance.now();
        await rows.nth(i % 2 ? 0 : 2).click();
        await panel.locator('a[href="/backtests/' + (i % 2 ? 269 : 243) + '"]').waitFor();
        await ready.waitFor();
        assert.equal(await ready.count(), 1);
        assert.match(
          await panel.locator('.trend-plot').getAttribute('aria-label'),
          i % 2 ? /#269 / : /#243 /,
        );
        switches.push(performance.now() - before);
      }
    if (!old) assert.equal(requests.length, 11 * (strategyOnly ? 1 : 2));
    console.log(JSON.stringify({ n, times, switches, bytes: bytes(), requests: requests.length }));
  });

check('gateway', async (ctx) => {
  const { series, panel } = await fixture(ctx, {
    values: [103, 115],
    dd: 0,
    benchmark: process.env.TREND_CONTRACT
      ? JSON.parse(readFileSync(process.env.TREND_CONTRACT, 'utf8')).data
      : undefined,
  });
  await series.waitFor();
  assert.match(await panel.innerText(), /超额\s*\+5.00 个百分点/);
});
const failure = (r, status) => r.fulfill({ status, json: { code: 50006, message: '模拟异常' } });
check('report-switch', async (ctx) => {
  const gate = Promise.withResolvers(),
    started = Promise.withResolvers();
  let fail = true;
  const { rows, panel, requests, series } = await fixture(ctx, {
    intercept: async (id, kind, r) => {
      if (kind === 'report' && id === 243) {
        started.resolve();
        await gate.promise;
      }
      if (kind === 'report' && id === 231 && fail) {
        await failure(r, 503);
        return true;
      }
    },
  });
  await series.waitFor();
  await rows.nth(2).click();
  await started.promise;
  await rows.nth(3).click();
  await ctx.see('仅展示采样数据');
  gate.resolve();
  assert.equal(await series.count(), 0);
  assert.match(await panel.innerText(), /#231/);
  fail = false;
  await ctx.btn('重试报告').click();
  await series.waitFor();
  assert.deepEqual(requests.slice(2), ['243/report', '231/report', '231/report', '231/benchmark']);
});
check('benchmark-retry', async (ctx) => {
  let reject = true;
  const { series, chart, requests } = await fixture(ctx, {
    intercept: async (id, kind, r) => {
      if (kind === 'benchmark' && reject) {
        await failure(r, 503);
        return true;
      }
    },
  });
  await ctx.see('指数行情暂不可用');
  assert.equal(await chart.count(), 1);
  reject = false;
  await ctx.btn('重试指数').click();
  await series.waitFor();
  assert.deepEqual(requests, ['269/report', '269/benchmark', '269/benchmark']);
});
check('close-market', async (ctx) => {
  const gate = Promise.withResolvers(),
    started = Promise.withResolvers();
  const { chart, series, mode, rows, requests } = await fixture(ctx, {
    intercept: async (id, kind) => {
      if (kind === 'benchmark') {
        started.resolve();
        await gate.promise;
      }
    },
  });
  await started.promise;
  await mode.selectOption('off');
  await rows.nth(2).click();
  gate.resolve();
  await chart.waitFor();
  assert.equal(await mode.inputValue(), 'off');
  assert.equal(await series.count(), 0);
  assert.deepEqual(requests, ['269/report', '269/benchmark', '243/report']);
});
for (const code of [403, 404, 'mismatch', 'report-id'])
  check('denial-' + code, async (ctx) => {
    const { panel, rows } = await fixture(ctx, {
      denied: true,
      intercept: async (id, kind, r) => {
        if (typeof code === 'string') return false;
        if (kind === (code === 403 ? 'report' : 'benchmark')) {
          await failure(r, code);
          return true;
        }
      },
      report: code === 'report-id' ? { job_id: 998 } : undefined,
      benchmark: code === 'mismatch' ? { version_id: 100 } : undefined,
    });
    await ctx.see('回测权限或身份已变化');
    assert.equal(await panel.count(), 0);
    assert.equal(await rows.count(), 0);
    assert.equal(await ctx.p.locator('.strategy-trend svg,.trend-plot,.comparison .mint').count(), 0);
  });
for (const [name, options, notice] of [
  ['range', { missing: [0] }, '首日缺少'],
  ['invalid', { job: { initial_capital: 0 } }, '缺少有效初始资金'],
  ['unsupported', { job: { benchmark: '399001' } }, '未指定沪深300'],
  ['mismatch', { dd: 0.12 }, '回撤口径不一致'],
  ['bad', { values: [120] }, '报告数据不足'],
])
  check('gap-' + name, async (ctx) => {
    const { panel, series, requests } = await fixture(ctx, options);
    await ctx.see(notice);
    if (name === 'mismatch') {
      assert.equal(await panel.locator('.recovery').count(), 0);
      assert.doesNotMatch(await panel.textContent(), /最大回撤 -25/);
    } else {
      assert.equal(await series.count(), 0);
      if (name !== 'range') assert.deepEqual(requests, ['269/report']);
    }
    assert.equal(await panel.locator('a').getAttribute('href'), '/backtests/269');
  });
const shape = Array.from(
  { length: 242 },
  (_, i) => 100 + i * 0.18 + 8 * Math.sin(i / 15) + 3 * Math.sin(i / 5),
);
for (const [name, values] of [
  ['normal', shape],
  ['flat', [100, 100, 100]],
  ['coincident', [120, 90, 119, 120]],
]) {
  check(
    'responsive-' + name,
    async (ctx) => {
      const { p } = ctx;
      let peak = 0,
        dd = 0;
      for (const v of values) {
        peak = Math.max(peak, v);
        dd = Math.max(dd, 1 - v / peak);
      }
      const { panel, chart, series } = await fixture(ctx, { values, dd });
      await panel.getByRole('button', { name: /资产走势/ }).tap();
      await series.waitFor();
      for (const width of [320, 375, 390, 550, 618, 768, 1095, 1440]) {
        await p.emulateMedia({ colorScheme: width % 2 ? 'light' : 'dark' });
        await p.setViewportSize({ width, height: 930 });
        await p.waitForFunction(() => {
          const el = document.querySelector('svg.trend-plot');
          return el && Math.abs(el.viewBox.baseVal.width - el.clientWidth) < 2;
        });
        const problems = await chart.evaluate((el) => {
          const errors = [];
          const rects = [...el.querySelectorAll('.annotation')].map((n) => n.getBoundingClientRect());
          const bounds = el.getBoundingClientRect();
          if (document.documentElement.scrollWidth > innerWidth + 1)
            errors.push('page overflow ' + document.documentElement.scrollWidth);
          for (const r of rects) {
            if (
              r.left < bounds.left - 1 ||
              r.right > bounds.right + 1 ||
              r.top < bounds.top ||
              r.bottom > bounds.bottom
            )
              errors.push('label outside');
            if (
              rects.some(
                (b) =>
                  b !== r &&
                  r.left < b.right &&
                  r.right > b.left &&
                  r.top < b.bottom - 1 &&
                  r.bottom > b.top + 1,
              )
            )
              errors.push('overlap');
          }
          return errors;
        });
        assert.deepEqual(problems, [], width + ' ' + problems);
        if (process.env.TREND_SHOTS && name === 'normal' && [320, 375, 1095, 1440].includes(width))
          await panel.screenshot({ path: process.env.TREND_SHOTS + width + '.png' });
      }
      if (name === 'normal') {
        await panel
          .getByText(/最大回撤 -/)
          .first()
          .tap();
        await ctx.see('历时');
      }
    },
    true,
  );
}

check('cancel-in-flight', async (ctx) => {
  const started = Promise.withResolvers(),
    gate = Promise.withResolvers();
  let canceled = false;
  ctx.p.on('requestfailed', (req) => {
    if (req.url().endsWith('/benchmark')) canceled = true;
  });
  const { mode, series } = await fixture(ctx, {
    intercept: async (id, kind) => {
      if (kind === 'benchmark') {
        started.resolve();
        await gate.promise;
      }
    },
  });
  await started.promise;
  await mode.selectOption('cash');
  await ctx.see('盈亏 +17.00 万');
  await ctx.p.waitForTimeout(100);
  gate.resolve();
  assert.equal(canceled, true, 'mode change aborts the market request');
  await ctx.p.waitForTimeout(80);
  assert.match(await series.getAttribute('d'), /^M/);
});
check('truncated-manual', async (ctx) => {
  const { panel, rows, requests } = await fixture(ctx, { cursor: 'more' });
  assert.equal(await panel.count(), 0);
  assert.deepEqual(requests, []);
  await rows.nth(2).click();
  await panel.locator('.trend-plot').waitFor();
  await panel.getByText('回到最新').click();
  await ctx.see('暂无可用走势');
  assert.equal(await panel.count(), 0);
});
check('first-and-last', async (ctx) => {
  const { chart, mode, series, panel, requests } = await fixture(ctx, { values: [103, 90], dd: 13 / 103 });
  await series.waitFor();
  await chart.focus();
  await chart.press('ArrowLeft');
  await panel.getByRole('tooltip').getByText('累计收益 +3.00%').waitFor();
  await mode.selectOption('cash');
  await ctx.see('盈亏 -10.00 万');
  await mode.selectOption('off');
  assert.equal(await series.count(), 0);
  assert.doesNotMatch(await panel.innerText(), /超额|盈亏/);
  assert.equal(requests.length, 2);
});
