/* global document, requestAnimationFrame */
module.exports = async function recovery(browser, fixture, stable, metrics, assert) {
  const ids = ['volume', 'margin'];
  const range = { from: 78, to: 148 };
  let mode = 'timeout';
  let releaseOld;
  async function context(route, bars) {
    const url = new URL(route.request().url());
    const groups = url.searchParams.get('groups');
    if (mode === 'timeout' || groups === 'board,margin') {
      const status = mode === 'timeout' ? 504 : 403;
      return route.fulfill({ status, json: { code: status, message: 'chart-context' } });
    }
    const stale = groups === 'chips';
    const rows =
      mode === 'empty'
        ? []
        : bars
            .filter((b) => !b.partial)
            .map(({ bar_index }, i) => ({
              bar_index,
              values: stale ? { winner: 95 } : { margin: i % 2 ? -40 : 40, balance: i % 2 ? 4800 : 5000 },
            }));
    const respond = () => route.fulfill({ json: { code: 0, data: { version: '1', rows } } });
    // Hold the old group until its replacement has rendered. No clock-based race.
    if (stale) releaseOld = respond;
    else await respond();
  }

  const { page, errors } = await fixture(browser, 656, 665, ids, 1, false, context);
  const margin = page.locator('.tw-canvas [data-indicator="margin"]');
  const button = (name) => page.getByRole('button', { name, exact: true });
  const retry = button('重试');
  async function replace(name) {
    await page.locator('.tw-canvas .ql-pane').nth(1).locator('button').first().click();
    await page.getByPlaceholder('搜索指标名称或代码').fill(name);
    await button('替换 ' + name).click();
    await page.locator('.ql-lib').waitFor({ state: 'hidden' });
    await page.mouse.move(1, 1);
  }

  async function checkRecovery(tall) {
    await margin.getByText('余额 5000.00', { exact: true }).waitFor();
    await stable(page);
    const m = await metrics(page);
    assert.ok(m.main >= 190 && m.panes.length === 2 && m.panes.every((p) => p.net >= 80), JSON.stringify(m));
    if (tall) assert.ok(m.panes[1].header >= 76);
    const state = await page.evaluate(async () => {
      const { mainChart, subChart } = globalThis;
      const pane = subChart.panes()[1];
      const headers = [...document.querySelectorAll('.tw-canvas .ql-pane')];
      const frames = [];
      for (let i = 0; i < 10; i++) {
        await new Promise(requestAnimationFrame);
        frames.push(
          headers.map((el, j) => {
            const h = el.getBoundingClientRect();
            const p = subChart.panes()[j].getHTMLElement().getBoundingClientRect();
            return [h.top, h.height, p.top, p.height];
          }),
        );
      }
      const axes = pane
        .getSeries()
        .filter((s) => s.options().visible)
        .map((s) => {
          const height = pane.getHeight();
          const id = s.options().priceScaleId ?? 'right';
          const { top, bottom } = s.priceScale().options().scaleMargins;
          const values = s
            .data()
            .map((p) => p.value)
            .filter(Number.isFinite);
          const extremes = [Math.min(...values), Math.max(...values)];
          return {
            id,
            extremes,
            pixels: extremes.map((n) => s.priceToCoordinate(n)),
            top: top * height,
            bottom: bottom * height,
          };
        });
      return {
        ids: headers.map((el) => el.dataset.indicator),
        axes,
        frames,
        ranges: [mainChart, subChart].map((c) => c.timeScale().getVisibleLogicalRange()),
      };
    });
    assert.deepEqual(state.ids, ids);
    for (const frame of state.frames) assert.deepEqual(frame, state.frames[0]);
    for (const { from, to } of state.ranges)
      assert.ok(
        Math.abs(from - range.from) < 0.1 && Math.abs(to - range.to) < 0.1,
        JSON.stringify(state.ranges),
      );
    assert.equal(state.axes.length, 2);
    assert.deepEqual(state.axes.find((a) => a.id === 'right')?.extremes, [-40, 40]);
    assert.deepEqual(state.axes.find((a) => a.id === 'balance')?.extremes, [4800, 5000]);
    const { height, header } = m.panes[1];
    for (const a of state.axes) {
      assert.ok(
        a.top >= Math.ceil(header) + 1.99 && a.bottom >= 2.99 && height - a.top - a.bottom >= 80,
        JSON.stringify(a),
      );
      assert.ok(
        a.pixels.every((y) => y >= header && y < height),
        JSON.stringify(a),
      );
    }
  }

  try {
    await page.getByText('查询超时，请重试').waitFor();
    await margin.evaluate((el) => {
      el.style.minHeight = '76px';
    });
    await page.setViewportSize({ width: 656, height: 620 });
    await stable(page);
    await page.evaluate((r) => globalThis.mainChart.timeScale().setVisibleLogicalRange(r), range);
    await stable(page);
    mode = 'ok';
    await retry.click();
    await checkRecovery(true);
    assert.equal(await retry.count(), 0);

    await button('看板').click();
    await button('展开看板').click();
    await page.getByText('无权查看附加行情').waitFor();
    assert.equal(await retry.count(), 0);
    mode = 'empty';
    await button('收起看板').click();
    await page.keyboard.press('Escape');
    await margin.getByText('暂无可见数据').waitFor();
    assert.match(await margin.innerText(), /净买入\s*—/);
    assert.match(await margin.innerText(), /余额\s*—/);
    await stable(page);
    assert.ok(
      await page.evaluate(() =>
        globalThis.subChart
          .panes()[1]
          .getSeries()
          .every((s) => !s.data().some((p) => Number.isFinite(p.value))),
      ),
      'missing data became a plotted value',
    );

    mode = 'ok';
    await replace('获利盘比例');
    await page.getByText('附加行情加载中…').waitFor();
    assert.equal(typeof releaseOld, 'function');
    await replace('融资资金动向');
    await margin.getByText('余额 5000.00', { exact: true }).waitFor();
    await releaseOld();
    await checkRecovery(false);
    assert.deepEqual(errors, []);
    console.log('training context timeout, retry, dual scales, denied, empty and stale response PASS');
  } finally {
    await page.close();
  }
};
