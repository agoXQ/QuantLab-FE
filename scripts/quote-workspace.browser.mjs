import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const server = await createServer({ server: { host: '127.0.0.1', port: 5483 } });
await server.listen();
const browser = await chromium.launch();
after(async () => { await browser.close(); await server.close(); });

const stocks = Array.from({ length: 24 }, (_, i) => ({
  stock_code: String(600682 + i),
  stock_name: i === 11 ? '东百集团' : i === 12 ? '样例百货' : '股票' + (i + 1),
  exchange: 'SSE',
}));
const date = '2026-12-28';
const days = Array.from({ length: 239 }, (_, i) => {
  const trade_date = new Date(Date.parse(date) - (238 - i) * 86400000).toISOString().slice(0, 10);
  const close = +(10 + Math.sin(i / 7) + Math.cos(i * 1.9) / 3 + i / 90).toFixed(2);
  return {
    trade_date, close, pre_close: close - 0.1, open: close + Math.sin(i) / 3,
    high: close + 0.44, low: close - 0.5, volume: 1000000 * (20 + i % 19), amount: 490000000,
  };
});
const frames = p => p.evaluate(() => new Promise(done => {
  let count = 0;
  const frame = () => ++count === 8 ? done() : requestAnimationFrame(frame);
  requestAnimationFrame(frame);
}));
async function fixture(t, width = 656, height = 665, member = true) {
  const p = await browser.newPage({ viewport: { width, height }, hasTouch: true });
  const errors = [], calls = [];
  t.after(async () => {
    if (t.passed === false && process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/failed-' + width + '.png' });
    await p.close();
    assert.deepEqual(errors, []);
  });
  p.on('pageerror', err => errors.push(err.message));
  if (member) await p.addInitScript(() => localStorage.setItem('quantlab-auth', JSON.stringify({
    version: 0, state: { accessToken: 'fixture', userId: 9, isAuthenticated: true },
  })));
  await p.route('**/TrainingKLineChart.tsx*', async route => {
    const response = await route.fetch();
    const body = (await response.text()).replace('chartRef.current = chart;', 'chartRef.current = window.quoteChart = chart;');
    await route.fulfill({ response, body });
  });
  await p.route('**/api/v1/**', async route => {
    const { pathname: path, searchParams: q } = new URL(route.request().url());
    calls.push({ path, query: Object.fromEntries(q), method: route.request().method() });
    const send = data => route.fulfill({ json: { code: 0, data } });
    const code = path.match(/\/(\d{6})(?:\/|$)/)?.[1] ?? '600693';
    if (path.endsWith('/pattern-bars')) return route.fulfill({ status: 503, json: { code: 503, message: '样本不可用' } });
    if (path.endsWith('/securities')) {
      const size = Number(q.get('page_size') || 12);
      const anchor = stocks.findIndex(s => s.stock_code === q.get('anchor_code')) + 1;
      const position = anchor + Number(q.get('step') ?? 0);
      const page = anchor ? Math.ceil(position / size) : Number(q.get('page') || 1);
      return send({ items: stocks.slice((page - 1) * size, page * size), page, page_size: size, total: stocks.length,
        ...(anchor ? { location: { status: 'found', anchor_position: anchor, position } } : {}) });
    }
    if (path.includes('/securities/')) return send({ security: stocks.find(s => s.stock_code === code) });
    const symbol = code + '.SH';
    if (path.endsWith('/history')) return send({ source: 'daoshare', version: '42', chart_ready: true,
      instrument: { code: symbol, name: '股票' }, items: days.map(d => ({ ...d, code: symbol })) });
    if (path.endsWith('/series')) {
      const period = q.get('period'), adjustment = q.get('adjustment');
      const groups = Map.groupBy(days, d => {
        if (period === 'day') return d.trade_date;
        if (period === 'month') return d.trade_date.slice(0,8)+'01';
        const start = new Date(d.trade_date);
        start.setUTCDate(start.getUTCDate() - (start.getUTCDay()+6)%7);
        return start.toISOString().slice(0,10);
      });
      const items = [...groups].map(([period_start,group]) => {
        const d = group.at(-1);
        return {
          ...d, period_start, first_date:group[0].trade_date, open:group[0].open,
          high:Math.max(...group.map(b=>b.high)), low:Math.min(...group.map(b=>b.low)),
          volume:group.reduce((n,b)=>n+b.volume,0), amount:group.reduce((n,b)=>n+b.amount,0),
          raw_close:d.close, pre_close:null, pct_chg:null, amplitude:null, completion:'closed',
        };
      });
      return send({ code: symbol, source: 'daoshare', version: '42', effective_to: date, anchor_date: date,
        period, adjustment, items, next_before: null });
    }
    if (path.endsWith('/chart-context')) return send({ version: '42', rows: days.map(d => ({
      trade_date: d.trade_date, bar_close: d.close, values: { pre_close: 99, ma5: 55, ma20: 66, ma60: 77 },
    })) });
    return send({ items: [] });
  });
  p.setDefaultTimeout(12000);
  p.setDefaultNavigationTimeout(30000);
  await p.goto(server.resolvedUrls.local[0] + 'markets/600693?date=' + date);
  await p.waitForFunction(() => window.quoteChart?.panes().length === 2 && document.querySelector('.ql-board'));
  await frames(p);
  return { p, calls, button: name => p.getByRole('button', { name, exact: true }) };
}

async function measure(p) {
  await frames(p);
  return p.evaluate(() => {
    const chart = window.quoteChart;
    const header = document.querySelector('.ql-pane');
    const nav = document.querySelector('.mobile-nav')?.getBoundingClientRect();
    const panel = document.querySelector('.stock-quote-chart').getBoundingClientRect();
    const side = document.querySelector('.stock-board-content .stock-sidebar')?.getBoundingClientRect();
    const bottom = nav?.height ? nav.top : innerHeight;
    const axis = document.querySelector('.stock-chart-plot .tv-lightweight-charts').getBoundingClientRect().bottom;
    const heights = chart.panes().map((pane,i) => {
      const { top, bottom } = pane.priceScale('right').options().scaleMargins;
      const h = pane.getHeight();
      return h - Math.max(h * top, i ? header.offsetHeight : 0) - bottom * h;
    });
    return { heights, axis, bottom, width: panel.width, columns: side?.width > 0,
      aligned: !side?.width || Math.max(Math.abs(side.top - panel.top), Math.abs(side.bottom - panel.bottom)) <= 1,
      count: document.querySelectorAll('.stock-sidebar li').length,
      scroll: document.documentElement.scrollWidth > innerWidth,
      metrics: [...document.querySelectorAll('.ql-board dd')].filter(d => d.getBoundingClientRect().bottom <= bottom).length };
  });
}
test('5.1 visible plot heights exclude chrome and margins in both shells', async t => {
  for (const member of [true, false]) {
    const { p, button } = await fixture(t, 656, 665, member);
    const panes = async count => {
      const direct = button(count + ' 张副图');
      if (await direct.isVisible()) return direct.click();
      await button('指标库').click();
      await button('切换到 ' + count + ' 张副图').click();
      await p.locator('.ql-lib').waitFor({state:'hidden'});
    };
    let previous;
    for (const [width, height] of [[656,665],[360,740],[390,844],[1366,768],[1366,900],[1366,1080],[1440,900],[1920,1080]]) {
      await p.setViewportSize({ width, height });
      await frames(p);
      // A resize updates CSS before the asynchronously re-paged list arrives.
      if (width >= 1366) await p.waitForFunction(() => {
        const el = document.querySelector('.stock-sidebar-scroll');
        return el && Number(el.style.getPropertyValue('--visible-rows')) > 0 &&
          el.querySelectorAll('li').length === Number(el.style.getPropertyValue('--visible-rows'));
      });
      const m = await measure(p);
      const [main,vol] = m.heights;
      console.log({ member, viewport: [width,height], ...m });
      if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/quote-' + member + '-' + width + '-' + height + '.png' });
      assert.ok(main >= (width === 656 ? 230 : 220) && vol >= (width === 656 ? 88 : 80), JSON.stringify(m));
      assert.ok(m.axis <= m.bottom + 1 && !m.scroll && m.aligned && m.metrics === 8, JSON.stringify(m));
      if (width >= 1366) assert.ok(m.columns);
      if (width === 1366) {
        if (previous) assert.ok(main + vol > previous.heights[0] + previous.heights[1] && m.count > previous.count);
        previous = m;
      }
      if (width === 1366 || width < 500) {
        await panes(0);
        assert.ok((await measure(p)).heights[0] > main);
        await panes(4);
        await p.locator('.ql-pane').nth(3).scrollIntoViewIfNeeded();
        assert.equal((await measure(p)).scroll, false);
        await panes(1);
        await p.evaluate(() => { window.scrollTo(0,0); document.querySelector('.stock-quote-chart').scrollTop = 0; });
      }
    }
  }
});
test('2.5 volume and MACD follow the period, daily-only pane keeps its place', async t => {
  const { p, calls, button } = await fixture(t);
  await button('三图示例').click();
  await p.locator('.ql-pane').filter({ hasText: '5日% 55.00' }).waitFor();
  const requests = () => calls.filter(c => c.path.endsWith('/chart-context')).length;
  const before = requests();
  assert.equal(await button('周 K').count(), 1);
  await button('周 K').click();
  await p.locator('[data-indicator="breadth"]').getByText('仅日 K').waitFor();
  assert.equal(await p.locator('.ql-pane').count(), 3);
  assert.equal(await p.locator('.ql-board dd').nth(4).textContent(), '—');
  assert.equal(requests(), before);
  const macd = p.locator('[data-indicator="macd"]');
  assert.match(await macd.innerText(),/MACD -?\d/);
  assert.match(await p.locator('[data-indicator="volume"]').innerText(),/成交量 3000万/);
  await button('展开看板').click();
  assert.match(await p.locator('.ql-board').innerText(), /仅日 K/);
  await button('月 K').click();
  await p.locator('button[aria-label="月 K"][aria-pressed=true]').waitFor();
  const sum = days.filter(d => d.trade_date.startsWith('2026-12')).reduce((n,d)=>n+d.volume,0);
  const volume = new Intl.NumberFormat('zh-CN',{notation:'compact',maximumFractionDigits:2}).format(sum);
  assert.ok((await p.locator('[data-indicator="volume"]').innerText()).includes(volume));
  assert.match(await macd.innerText(),/MACD —/);
  await p.locator('[data-indicator="breadth"]').getByText('仅日 K').waitFor();
  assert.equal(requests(), before);
  await button('日 K').click();
  await p.locator('.ql-pane').filter({ hasText: '5日% 55.00' }).waitFor();
});
test('5.2 compact historical readout and details share the selected bar', async t => {
  const { p, button } = await fixture(t);
  assert.equal(await p.locator('.ql-board dd').count(), 8);
  assert.ok((await p.locator('.ql-board').boundingBox()).height < 84);
  const plot = await p.locator('.tv-lightweight-charts').boundingBox();
  await p.touchscreen.tap(plot.x + 118, plot.y + 80);
  const text = await p.locator('.ql-board strong').textContent();
  assert.ok(!text.includes(date));
  await button('展开看板').click();
  assert.equal(await p.locator('.ql-board dd').count(), 24);
  await button('收起看板').click();
  assert.equal(await p.locator('.ql-board strong').textContent(), text);
});
test('5.3 desktop direct actions, intermediate overflow, mobile sheet and cancel', async t => {
  const { p, button } = await fixture(t, 1366, 768);
  const action = name => p.getByText(name,{ exact:true }).first();
  for (const name of ['加入自选','公式选股','形态选股','预测走势']) assert.ok(await action(name).isVisible(),name);
  const full = await measure(p);
  await button('收起股票列表').click();
  assert.ok((await measure(p)).width > full.width);
  await button('展开股票列表').click();
  await p.setViewportSize({width: 520,height:665});
  await frames(p);
  assert.ok(await button('更多').isVisible() && await action('预测走势').isVisible());
  for (const width of [390,360]) {
    await p.setViewportSize({width,height:740});
    await frames(p);
    for (const name of ['股票列表','上一只','下一只','加入自选','更多']) assert.ok(await button(name).isVisible(),name);
    await button('更多').tap();
    const sheet = p.getByRole('dialog',{name:'更多操作'});
    await sheet.waitFor();
    for (const name of ['公式选股','形态选股','预测走势']) assert.ok(await sheet.getByText(name).isVisible());
    await p.keyboard.press('Escape');
    await sheet.waitFor({state:'hidden'});
    assert.equal(await button('更多').evaluate(el => el === document.activeElement), true);
    assert.ok(p.url().includes('600693'));
  }
});
test('5.4 touch lock, zoom and rotation preserve the visible range', async t => {
  const { p, button } = await fixture(t, 390, 844);
  await button('主图参数').tap();
  await p.getByLabel('MA 周期',{exact:true}).fill('13');
  await p.getByRole('dialog').locator('.ant-btn-primary').click();
  await button('周 K').tap();
  await p.locator('button[aria-label="周 K"][aria-pressed=true]').waitFor();
  await p.getByLabel('复权方式').selectOption('pre');
  await p.waitForFunction(() => document.querySelector('[aria-label="复权方式"]').value === 'pre');
  await frames(p);
  assert.equal(await button('放大').count(), 1);
  await button('放大').tap();
  const plot = await p.locator('.tv-lightweight-charts').boundingBox();
  await p.touchscreen.tap(plot.x + 215, plot.y + 65);
  const selected = await p.locator('.ql-board strong').innerText();
  assert.ok(!selected.includes(date));
  const range = () => p.evaluate(() => window.quoteChart.timeScale().getVisibleLogicalRange());
  const before = await range();
  for (const [width,height] of [[844,390],[1366,768],[390,844]]) {
    await p.setViewportSize({width,height});
    await frames(p);
    if (width === 1366) {
      await button('收起股票列表').click();
      await frames(p);
      await button('展开股票列表').click();
      await frames(p);
    }
    assert.match(await p.locator('.stock-quote-legend').innerText(), /MA13 \d/);
    assert.equal(await button('周 K').getAttribute('aria-pressed'), 'true');
    assert.equal(await p.getByLabel('复权方式').inputValue(),'pre');
    assert.match(p.url(), /600693\?date=2026-12-28/);
    const after = await range();
    assert.ok(Math.abs(after.to-before.to)<1 && Math.abs(after.from-before.from)<1, JSON.stringify([before,after]));
    assert.equal(await p.locator('.ql-board strong').innerText(), selected);
  }
  await button('回到最新').tap();
  await p.locator('.ql-board strong').filter({hasText:date}).waitFor();
});
test('5.5 same business actions and dates for the selected target', async t => {
  for (const width of [390,1366]) {
    const {p, button, calls} = await fixture(t, width, 844, false);
    assert.equal(await button('下一只').count(),1);
    await button('下一只').click();
    await p.getByRole('heading',{name:'样例百货'}).waitFor();
    await p.locator('.ql-board').waitFor();
    const open = async () => { if (width === 390) await button('更多').click(); };
    await open();
    assert.equal(calls.some(c=>c.path.endsWith('pattern-bars') || c.path.endsWith('/poll')),false);
    const href = await p.getByRole('link',{name:'公式选股',exact:true}).getAttribute('href');
    const target = new URL(href,p.url());
    assert.equal(target.searchParams.get('stocks'),'600694');
    assert.equal(target.searchParams.get('date'),date);
    await button('预测走势').click();
    await p.getByText('样例百货（600694）走势投票').waitFor();
    await p.keyboard.press('Escape');
    await p.getByRole('dialog').last().waitFor({state:'hidden'});
    await open();
    const request = p.waitForRequest(req=>req.url().includes('pattern-bars'));
    await button('形态选股').click();
    const r = await request;
    assert.match(decodeURIComponent(r.url()), /600694/);
    assert.match(decodeURIComponent(r.url()), /2026-12-28/);
  }
});

test('5.4 horizontal touch pans time without navigating, vertical touch scrolls to pane four', async t => {
  const {p,button} = await fixture(t,360,740);
  const client = await p.context().newCDPSession(p);
  const swipe = async (x,y,dx,dy) => {
    const dispatch = (type,touchPoints) => client.send('Input.dispatchTouchEvent',{type,touchPoints});
    await dispatch('touchStart',[{x,y}]);
    for (let i=1;i<=12;i++) await dispatch('touchMove',[{x:x+dx*i/12,y:y+dy*i/12}]);
    await dispatch('touchEnd',[]);
  };
  const range = () => p.evaluate(() => window.quoteChart.timeScale().getVisibleLogicalRange());
  const before = await range();
  await swipe(70,390,150,2);
  await frames(p);
  assert.ok((await range()).to < before.to-5);
  assert.match(p.url(),/600693/);
  await button('指标库').click();
  await button('切换到 4 张副图').click();
  await p.locator('.ql-lib').waitFor({state:'hidden'});
  const last = p.locator('.ql-pane').nth(3);
  await frames(p);
  const old = (await last.boundingBox()).y;
  const diagnostics = () => p.evaluate(() => {
    const viewport = document.querySelector('.stock-quote-chart');
    return [viewport.scrollTop, viewport.clientHeight, viewport.scrollHeight, window.quoteChart.panes().map(pane => pane.getHeight())];
  });
  console.log('before swipe',old, await diagnostics());
  await swipe(140,520,2,-250);
  await frames(p);
  console.log('after swipe', (await last.boundingBox()).y, await diagnostics());
  assert.ok((await last.boundingBox()).y < old-10);
  assert.ok((await last.boundingBox()).y < 660);
  assert.ok((await diagnostics())[3][0] >= 230);
  assert.match(p.url(),/600693/);
});

test('2.5 daily context conflict only refreshes the series on demand', async t => {
  const {p,calls,button} = await fixture(t);
  const historyCount = () => calls.filter(c=>c.path.endsWith('/history')).length;
  const initial = historyCount();
  let conflicts=0;
  await p.route('**/chart-context*', r => {
    conflicts++;
    return r.fulfill({status:409,json:{code:409,message:'包含旧版本'}});
  });
  await button('三图示例').click();
  await p.waitForFunction(() => !!document.querySelector('.ql-row [role=alert]'));
  await frames(p);
  assert.equal(historyCount(),initial);
  assert.equal(conflicts,1);
  await p.unroute('**/chart-context*');
  await button('刷新行情').click();
  await p.locator('.ql-pane').filter({hasText:'5日% 55.00'}).waitFor();
  assert.equal(historyCount(),initial+1);
});

test('2.4 initial and reset windows use about sixty bars independent of width', async t => {
  for (const width of [1366,360]) {
    const {p,button} = await fixture(t,width,768);
    const range = () => p.evaluate(() => window.quoteChart.timeScale().getVisibleLogicalRange());
    const check = async () => {
      await frames(p);
      const {from,to} = await range();
      assert.ok(Math.abs(to-from-59)<1 && Math.abs(to-(days.length-1))<1, JSON.stringify({width,from,to}));
    };
    await check();
    await button('放大').click();
    await frames(p);
    const zoomed = await range();
    assert.ok(zoomed.to - zoomed.from < 50);
    await button('回到最新').click();
    await check();
  }
});
