import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';

let browser, server;
before(async () => {
  server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
  await server.listen();
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

const latest = '2026-12-28';
const labels = { industry: '行业', concept: '概念', region: '地域', stock: '个股' };
const totals = { industry: [9, 10], concept: [23, 13], region: [11, 12], stock: [23, 23] };
function records(category, direction, total) {
  const sign = direction === 'inflow' ? 1 : -1;
  return Array.from({ length: total }, (_, index) => ({
    code: category === 'stock' ? `${String(index + 1).padStart(6, '0')}.SZ` : `BK${index + 1}`,
    name: labels[category] + (sign === 1 ? '入' : '出') + (index + 1),
    pct_chg: sign * 1.2,
    net_amount: sign * (total - index) * 1e8,
    net_amount_rate: null,
  }));
}

function ranking({ category, direction, date, page }, total = totals[category][direction === 'inflow' ? 0 : 1]) {
  return {
    category, direction, date, page, total, page_size: 10, status: 'complete', updated_at: null,
    items: records(category, direction, total).slice((page - 1) * 10, page * 10),
  };
}

async function openFunds(t, { width = 1280, getRanking = ranking, defaultDate = latest, origin, signedIn } = {}) {
  const page = await browser.newPage({ viewport: { width, height: width === 656 ? 665 : 900 } });
  if (signedIn) {
    await page.addInitScript(() => localStorage.setItem('quantlab-auth', JSON.stringify({
      state: { accessToken: 'fixture', userId: 71, isAuthenticated: true }, version: 0,
    })));
  }
  const requests = [], summaries = [], errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  page.setDefaultTimeout(10000);
  await page.route('**/api/v1/**', async route => {
    const { pathname, searchParams } = new URL(route.request().url());
    const date = searchParams.get('date') ?? defaultDate;
    let data = { items: [] };
    if (pathname.includes('/sectors/')) data = { date, members: [], history: [] };
    if (pathname.includes('/securities/')) data = { security: { stock_code: '000013', stock_name: '个股入13' } };
    if (origin && ['/api/v1/markets/funds', '/api/v1/markets/funds/rankings'].includes(pathname)) {
      const response = await route.fetch({ url: `${origin}${pathname}?${searchParams}` });
      await route.fulfill({ response });
      return;
    }
    if (pathname === '/api/v1/markets/funds') {
      summaries.push(date);
      data = {
        date, status: 'complete', market: date ? { net_amount: 12e8 } : null,
        trend: ['2026-12-24', latest].map(trade_date => ({ trade_date, net_amount: 1e8 })),
        groups: [{
          scope: 'moneyflow_ind_dc', category: '概念', status: 'complete',
          inflow: records('concept', 'inflow', 12), outflow: records('concept', 'outflow', 12),
        }],
      };
    } else if (pathname === '/api/v1/markets/funds/rankings') {
      const params = { ...Object.fromEntries(searchParams), page: Number(searchParams.get('page')) };
      requests.push(params);
      data = await getRanking(params);
      if (typeof data === 'number') {
        await route.fulfill({ status: data, json: { code: 50006, message: 'unavailable' } });
        return;
      }
    }
    await route.fulfill({ json: { code: 0, data } });
  });
  await page.goto(server.resolvedUrls.local[0] + 'markets/funds' + (origin ? '?date=' + latest : ''));
  await page.getByText('大盘主力资金', { exact: true }).waitFor();
  const panels = page.locator('.fund-rank-grid > section');
  const select = name => page.locator('.fund-rank-controls').getByText(name, { exact: true }).click();
  return { page, select, requests, summaries, incoming: panels.first(), outgoing: panels.last() };
}

const next = panel => panel.getByRole('button', { name: '下一页' });
const prev = panel => panel.getByRole('button', { name: '上一页' });
const link = (panel, name) => panel.getByRole('link', { name, exact: true });

for (const width of [1280, 656]) {
  test(`independent full rankings and layout at ${width}px`, async t => {
    const { page, select, requests, summaries, incoming, outgoing } = await openFunds(t, { width });
    await select('概念');
    await link(incoming, '概念入1').waitFor();
    assert.equal(await incoming.locator('header .market-muted').textContent(), '共 23 条');
    await outgoing.getByText('共 13 条').waitFor();
    const left = await incoming.boundingBox(), right = await outgoing.boundingBox();
    if (width === 656) assert.ok(right.y >= left.y + left.height);
    else assert.ok(right.x >= left.x + left.width);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    for (const panel of [incoming, outgoing]) {
      assert.equal(await panel.getByRole('link').count(), 10);
      assert.ok(await prev(panel).isDisabled());
      assert.ok(await panel.getByRole('group', { name: /榜分页/ }).evaluate(el => el.scrollWidth <= el.clientWidth));
    }

    const before = requests.length;
    await next(incoming).click();
    await link(incoming, '概念入13').waitFor();
    assert.deepEqual(requests.slice(before), [{ date: latest, category: 'concept', direction: 'inflow', page: 2 }]);
    assert.equal(await link(incoming, '概念入13').getAttribute('href'), '/markets/sectors/BK13?date=' + latest);
    assert.match(await incoming.innerText(), /\+1.20%/);
    assert.match(await incoming.innerText(), /\+11.00 亿/);
    await next(outgoing).click();
    await link(outgoing, '概念出13').waitFor();
    assert.equal(await outgoing.getByRole('link').count(), 3);
    assert.ok(await next(outgoing).isDisabled());
    assert.ok(await link(incoming, '概念入13').isVisible());
    if (width === 1280) {
      const [a, b] = await Promise.all([next(incoming).boundingBox(), next(outgoing).boundingBox()]);
      assert.equal(a.y, b.y, 'desktop pagers stay aligned on a partial last page');
    }
    await next(incoming).click();
    await link(incoming, '概念入23').waitFor();
    assert.equal(await incoming.getByRole('link').count(), 3);
    assert.ok(await next(incoming).isDisabled());
    await prev(incoming).click();
    await link(incoming, '概念入13').waitFor();
    assert.deepEqual(summaries, [latest]);
    assert.equal(await page.locator('.fund-trend-day').count(), 2);
  });
}

test('the signed-in mobile navigation leaves both pagers reachable', async t => {
  const { page, select, incoming, outgoing } = await openFunds(t, { width: 656, signedIn: true });
  await select('概念');
  await outgoing.getByText('共 13 条').waitFor();
  await incoming.getByText('共 23 条').waitFor();
  for (const panel of [incoming, outgoing]) {
    const anchor = panel === incoming ? page.locator('.fund-rank-controls') : outgoing;
    // Leave space for the header, clamping to the actual end of the document.
    await anchor.evaluate(el => window.scrollBy({ top: el.getBoundingClientRect().top - 62, behavior: 'instant' }));
    assert.ok(await next(panel).evaluate(button => {
      const box = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(box.x + box.width / 2, box.bottom - 2));
    }), `next page button should clear the fixed navigation on ${await panel.locator('h2').innerText()}`);
    await next(panel).click();
    await panel.getByText(/^2 \/ [23]$/).waitFor();
  }
});

test('category boundaries and separate page indices', async t => {
  const { select, incoming, outgoing } = await openFunds(t);
  await incoming.getByText('共 9 条').waitFor();
  await outgoing.getByText('共 10 条').waitFor();
  for (const panel of [incoming, outgoing]) assert.equal(await next(panel).count(), 0);
  await select('地域');
  for (const [panel, total] of [[incoming, 11], [outgoing, 12]]) {
    await panel.getByText(`共 ${total} 条`).waitFor();
    await next(panel).click();
    await panel.getByText('2 / 2').waitFor();
    assert.equal(await panel.getByRole('link').count(), total - 10);
  }
  await select('个股');
  await link(incoming, '个股入1').waitFor();
  await next(incoming).click();
  await link(incoming, '个股入13').waitFor();
  await next(outgoing).click();
  await link(outgoing, '个股出13').waitFor();
  await next(outgoing).click();
  await link(outgoing, '个股出23').waitFor();
  assert.equal(await link(incoming, '个股入13').getAttribute('href'), '/markets/000013?date=' + latest);
  assert.ok(await incoming.getByText('2 / 3').isVisible());
  assert.ok(await outgoing.getByText('3 / 3').isVisible());
});

if (process.env.FUND_RANKINGS_ORIGIN) test('database through gateway and gRPC', async t => {
  const { select, incoming, outgoing } = await openFunds(t, { origin: process.env.FUND_RANKINGS_ORIGIN, width: 656 });
  await select('概念');
  await incoming.getByText('共 23 条').waitFor();
  await outgoing.getByText('共 13 条').waitFor();
  await next(incoming).click();
  await link(incoming, '概念流入13').waitFor();
  await next(outgoing).click();
  await link(outgoing, '概念流出13').waitFor();
  assert.ok(await incoming.getByText('2 / 3').isVisible());
  assert.ok(await outgoing.getByText('2 / 2').isVisible());
});

test('only the failed direction retries its target page', async t => {
  let failing = true;
  const { promise, resolve } = Promise.withResolvers();
  const { select, requests, incoming, outgoing } = await openFunds(t, {
    getRanking: async p => {
      if (p.direction === 'outflow' && p.page === 2 && failing) {
        await promise;
        return 503;
      }
      return ranking(p);
    },
  });
  await select('概念');
  await next(outgoing).click();
  await outgoing.getByRole('status').waitFor();
  assert.equal(await link(outgoing, '概念出1').count(), 0);
  const retry = outgoing.getByRole('button', { name: /重\s*试/ });
  resolve();
  await retry.waitFor({ timeout: 4500 });
  assert.ok(await link(incoming, '概念入1').isVisible());
  assert.ok(await prev(outgoing).isEnabled());
  await next(incoming).click();
  await link(incoming, '概念入13').waitFor();
  failing = false;
  await retry.click();
  await link(outgoing, '概念出13').waitFor();
  assert.ok(await link(incoming, '概念入13').isVisible());
  const attempts = requests.filter(p => p.direction === 'outflow' && p.page === 2);
  assert.deepEqual(attempts, Array(3).fill({ date: latest, category: 'concept', direction: 'outflow', page: 2 }));
});

test('category and date switches discard late pages and keep the selected category', async t => {
  const categoryDelay = Promise.withResolvers(), dateDelay = Promise.withResolvers();
  const { page, select, requests, incoming, outgoing } = await openFunds(t, {
    getRanking: async p => {
      if (p.direction === 'outflow' && p.page === 2) {
        await (p.category === 'concept' ? categoryDelay : dateDelay).promise;
      }
      return ranking(p);
    },
  });
  await select('概念');
  await next(incoming).click();
  await link(incoming, '概念入13').waitFor();
  await next(outgoing).click();
  await outgoing.getByRole('status').waitFor();
  await select('个股');
  await link(incoming, '个股入1').waitFor();
  await link(outgoing, '个股出1').waitFor();
  categoryDelay.resolve();
  await page.waitForLoadState('networkidle');
  assert.ok(await link(outgoing, '个股出1').isVisible());

  await next(incoming).click();
  await link(incoming, '个股入13').waitFor();
  await next(outgoing).click();
  await outgoing.getByRole('status').waitFor();
  await page.getByLabel('交易日', { exact: true }).fill('2026-12-25');
  await link(incoming, '个股入1').waitFor();
  await link(outgoing, '个股出1').waitFor();
  dateDelay.resolve();
  await page.waitForLoadState('networkidle');
  assert.equal(await link(outgoing, '个股出1').getAttribute('href'), '/markets/000001?date=2026-12-25');

  await next(incoming).click();
  await link(incoming, '个股入13').waitFor();
  await page.getByRole('button', { name: /^2026-12-24，/ }).click();
  await link(incoming, '个股入1').waitFor();
  await link(outgoing, '个股出1').waitFor();
  assert.equal(await link(incoming, '个股入1').getAttribute('href'), '/markets/000001?date=2026-12-24');
  for (const date of ['2026-12-25', '2026-12-24']) {
    const first = requests.filter(p => p.date === date && p.category === 'stock' && p.page === 1);
    assert.deepEqual(first.map(p => p.direction).sort(), ['inflow', 'outflow']);
  }
});

test('missing trade date does not send ranking requests', async t => {
  const { page, requests } = await openFunds(t, { defaultDate: null });
  await page.getByText('当日资金数据尚未同步').waitFor();
  assert.deepEqual(requests, []);
});

test('distinguish unavailable batches from one-sided rankings and last good data', async t => {
  const { select, incoming, outgoing } = await openFunds(t, {
    getRanking: p => {
      if (p.category === 'industry') return { ...ranking(p, 0), status: 'missing' };
      if (p.category === 'stock') return { ...ranking(p), status: 'failed', updated_at: latest + 'T08:00:00Z' };
      const empty = p.category === 'region' ? 'outflow' : 'inflow';
      return ranking(p, p.direction === empty ? 0 : 14);
    },
  });
  for (const panel of [incoming, outgoing]) {
    await panel.getByText('当日资金数据尚未同步').waitFor();
    assert.doesNotMatch(await panel.innerText(), /共 0 条/);
  }
  for (const [name, empty, other, direction] of [
    ['概念', incoming, outgoing, '净流入'], ['地域', outgoing, incoming, '净流出'],
  ]) {
    await select(name);
    await empty.getByText(`当日无${direction}记录`).waitFor();
    assert.ok(await empty.getByText('共 0 条').isVisible());
    assert.equal(await next(empty).count(), 0);
    await next(other).click();
    await other.getByText('2 / 2').waitFor();
  }
  await select('个股');
  for (const panel of [incoming, outgoing]) {
    await panel.getByText('显示该交易日上次同步的数据').waitFor();
    assert.equal(await panel.getByRole('link').count(), 10);
  }
});

test('shrinking totals refetch the new last page, ignoring its old cached total', async t => {
  let total = 23;
  const { requests, incoming } = await openFunds(t, { getRanking: p => ranking(p, total) });
  await incoming.getByText('共 23 条').waitFor();
  await next(incoming).click();
  await incoming.getByText('2 / 3').waitFor();
  total = 13;
  await next(incoming).click();
  await incoming.getByText('共 13 条').waitFor();
  assert.ok(await incoming.getByText('2 / 2').isVisible());
  assert.deepEqual(requests.filter(p => p.direction === 'inflow').map(p => p.page), [1, 2, 3, 2]);
  assert.equal(await incoming.getByRole('link').count(), 3);
});

test('invalid arguments and mismatched responses never display zero or retry automatically', async t => {
  const { requests, incoming, outgoing } = await openFunds(t, {
    getRanking: p => p.direction === 'inflow' ? 400 : { ...ranking(p, 0), date: '2026-12-20' },
  });
  for (const panel of [incoming, outgoing]) {
    await panel.getByText('第 1 页加载失败').waitFor();
    assert.doesNotMatch(await panel.innerText(), /共 0 条/);
  }
  assert.equal(requests.length, 2);
});

test('later pages open details on the actual date and keep return links', async t => {
  const { page, select, incoming } = await openFunds(t, { width: 656 });
  for (const [kind, path] of [['概念', 'sectors/BK13'], ['个股', '000013']]) {
    await select(kind);
    await next(incoming).click();
    await link(incoming, kind + '入13').click();
    await page.waitForURL(`**/markets/${path}?date=${latest}`);
    await page.getByRole('link', { name: /返回资金流向/ }).click();
    await page.waitForURL('**/markets/funds');
  }
});
