import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { locatedPage } from './stock-location-fixture.mjs';
const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
await server.listen();
const browser = await chromium.launch();
after(async () => { await browser.close(); await server.close(); });

const to = '2025-03-31';
const dates = ['24','25','27','28','31'].map(d => '2025-03-' + d);
const rows = Array.from({length:90}, (_, i) => ({
  code:'000001.SZ', trade_date:new Date(Date.UTC(2025,0,1+i)).toISOString().slice(0,10),
  open:10,high:12,low:9,close:10,pre_close:10,volume:1000,amount:10000,
}));
const key = 'ql.stock.main.v1';
async function fixture(t, options = {}) {
  const page = await browser.newPage({viewport:{width:360,height:740}, hasTouch:true});
  const errors = [], calls = [];
  const mock = { ...options, singleError: undefined, seriesError: undefined, calendarError: undefined };
  const security = {stock_code:'000001',stock_name:'测试',exchange:'SZSE'};
  const catalogue = [security,{...security,stock_code:'000002',stock_name:'新股票'}];
  t.after(async () => { await page.close(); assert.deepEqual(errors,[]); });
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(8000);
  await page.route('**/api/v1/**', async route => {
    const {pathname:path, searchParams:q} = new URL(route.request().url());
    const send = data => route.fulfill({json:{code:0,data}});
    const fail = ([status, reason]) => route.fulfill({status,json:{code:status,reason,message:'2025-03-24 unavailable'}});
    const symbol = path.includes('/000002') ? '000002' : '000001';
    const code = symbol + '.SZ';
    calls.push({path,...Object.fromEntries(q)});
    if (path.endsWith('/securities')) return send(locatedPage(catalogue, q));
    if (path.includes('/securities/')) return send({security:catalogue.find(item=>item.stock_code===symbol)});
    if (path.endsWith('/history')) {
      if (mock.holdDaily) await mock.holdDaily;
      return send({items:rows.map(d=>({...d,code})),chart_ready:true,source:'daoshare',version:'123'});
    }
    if (path.endsWith('/chart-context')) return send({version:'123',rows:[]});
    if (path.endsWith('/series')) {
      if (mock.seriesError) return fail(mock.seriesError);
      const period = q.get('period'), adjustment = q.get('adjustment');
      const items = rows.slice(-60).filter(row => period === 'day' || (period === 'week' ?
        new Date(row.trade_date).getUTCDay()===1 : row.trade_date.endsWith('-31'))).map(row => ({
        ...row,close:adjustment==='post' ? 12 : adjustment==='pre' ? 9 : 10,
        raw_close:10,first_date:row.trade_date, completion:'open', pct_chg:null, amplitude:null,
        period_start:period === 'month' ? row.trade_date.slice(0,8)+'01' : row.trade_date,
      }));
      const result = {code,source:'daoshare',version:'123',anchor_date:to,effective_to:to,
        period,adjustment,items,next_before:null};
      if (mock.paged && period==='week') {
        if (q.has('before')) {
          if (mock.olderError) return fail(mock.olderError);
          const earlier = {...items[0], period_start:'2025-01-20',first_date:'2025-01-20',trade_date:'2025-01-24'};
          return send({...result, items:[earlier,items[0]],version:mock.olderVersion ?? '123'});
        }
        result.next_before=items[0].period_start;
      }
      return send(result);
    }
    if (path.endsWith('/intraday-sessions')) {
      if (mock.calendarError) return fail(mock.calendarError);
      return send({code,as_of:to,server_time:to+'T10:30:00+08:00',
        days:dates.map(date=>({date,suspended:date===dates[2]}))});
    }
    if (path.endsWith('/intraday')) {
      const date = q.get('date');
      if (mock.holdMinute && symbol==='000001') await mock.holdMinute;
      const failure = mock.singleError?.(date);
      if (failure) return fail(failure);
      return send({date,code,pre_close:null,items:date===dates[1] ? [] : [
        {time:'09:30',price:12,volume:10,amount:120},{time:'09:32',price:symbol==='000001'?11:22,volume:10,amount:110},
      ]});
    }
    return send({items:[]});
  });
  await page.goto(server.resolvedUrls.local[0]+'markets/000001?date='+to);
  await page.waitForSelector(mock.holdDaily ? '.quote-period' : '.ql-board',{timeout:30000});
  const button = name => page.getByRole('button', {name,exact:true});
  const select = page.getByLabel('复权方式');
  const minutes = () => calls.filter(c=>c.path.endsWith('/intraday')).map(c=>c.date);
  return {page, button, select, calls, mock, minutes};
}

test('2.4 original daily and all eight /series routes, same-stock failure retains last chart', async t => {
  const {page, button, select, calls, mock, minutes} = await fixture(t);
  const board = page.locator('.ql-board .ql-row strong');
  assert.equal(await button('日 K').getAttribute('aria-pressed'),'true');
  assert.equal(await select.inputValue(),'none');
  assert.ok(calls.some(c=>c.path.endsWith('/history') && c.chart==='true' && c.to===to));
  assert.doesNotMatch(await page.locator('body').innerText(),/20 日|60 日|120 日/);
  const combos = [['日 K','pre'],['日 K','post'],['周 K','post'],['周 K','pre'],
    ['周 K','none'],['月 K','none'],['月 K','post']];
  for (const [period,value] of combos) {
    if (await button(period).getAttribute('aria-pressed')!=='true') await button(period).click();
    else await select.selectOption(value);
    await page.waitForFunction(([period,value]) =>
      document.querySelector('.quote-period [aria-pressed=true]')?.textContent===period &&
      document.querySelector('select[aria-label=复权方式]')?.value===value,[period,value]);
    assert.match(await board.innerText(), value==='pre'?/9\.00/:value==='post'?/12\.00/:/10\.00/);
  }
  assert.equal(calls.filter(c=>c.path.endsWith('/series')).length,7);
  assert.equal((await page.locator('.ql-board').innerText()).includes('未完结'),true);
  mock.seriesError=[422,'FACTOR_UNAVAILABLE'];
  await select.selectOption('pre');
  await page.getByText(/复权因子不可用/).waitFor();
  assert.equal(await select.inputValue(),'post');
  assert.match(await board.innerText(),/12\.00/);
  mock.seriesError=undefined;
  await page.locator('.quote-error button').first().click();
  await page.waitForFunction(()=>document.querySelector('select[aria-label=复权方式]')?.value==='pre');
  assert.deepEqual(minutes(),[]);
  const seriesReads = calls.filter(c=>c.path.endsWith('/series'));
  assert.equal(seriesReads.length,9);
  assert.equal(new Set(seriesReads.map(c=>c.period + '/' + c.adjustment)).size,8);
  assert.match(await board.innerText(),/9\.00/);
  await button('周 K').click();
  await page.waitForFunction(()=>document.querySelector('.quote-period [aria-pressed=true]')?.textContent==='周 K');
  assert.equal(calls.filter(c=>c.path.endsWith('/series') && c.period==='week' && c.adjustment==='pre').length,1);
});
test('4.1 / 4.2 draft cancellation, field rejection, persistence, reset and denied storage', async t => {
  const {page,button}=await fixture(t);
  const dialog=page.getByRole('dialog');
  const saved=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
  const editor=()=>button('主图参数').click();
  const apply=()=>dialog.locator('.ant-btn-primary').click();
  await editor();
  const ma=dialog.getByLabel('MA 周期',{exact:true});
  assert.equal(await ma.inputValue(),'5,10,20,60');
  await ma.fill('5,13,5');
  await apply();
  await dialog.getByRole('alert').waitFor();
  assert.equal(await ma.inputValue(),'5,13,5');
  assert.equal(await saved(),null);
  await ma.fill('5,13,34');
  await apply();
  await dialog.waitFor({state:'detached'});
  assert.deepEqual((await saved()).ma,[5,13,34]);
  await button('EMA').click();
  await editor();
  await dialog.getByLabel('EMA 周期',{exact:true}).fill('8,21');
  await apply();
  await page.reload();
  await page.waitForSelector('.ql-board',{timeout:30000});
  assert.match(await page.locator('.stock-quote-legend').innerText(),/EMA8.*EMA21/s);
  await button('MA').click();
  assert.match(await page.locator('.stock-quote-legend').innerText(),/MA5.*MA13.*MA34/s);
  await editor();
  await dialog.getByText('恢复默认').click();
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  assert.deepEqual((await saved()).ma,[5,13,34]);
  await editor();
  await dialog.getByText('恢复默认').click();
  await apply();
  assert.deepEqual((await saved()).ma,[5,10,20,60]);
  assert.deepEqual((await saved()).ema,[8,21]);
  await button('BOLL').click();
  await editor();
  const multiple=dialog.getByLabel('BOLL 倍数',{exact:true});
  await multiple.fill('1.25');
  await apply();
  await dialog.getByRole('alert').waitFor();
  assert.equal((await saved()).boll.multiplier,2);
  await multiple.fill('2.5');
  await apply();
  assert.equal((await saved()).boll.multiplier,2.5);
  await page.evaluate(k=>{
    const set=Storage.prototype.setItem;
    Storage.prototype.setItem=function(name,value) {
      if(name===k) throw new Error('blocked');
      return set.call(this,name,value);
    };
  },key);
  await button('无').click();
  await page.getByText(/仅本页有效/).waitFor();
  assert.equal((await saved()).selected,'boll');
  assert.equal(await page.locator('.stock-quote-legend').innerText(),'');
});
test('3.3 / 3.4 360 px single and five share data, keep gaps, retry only timed-out day and resume pre-adjusted day',async t=>{
  const {page,button,select,calls,mock,minutes}=await fixture(t);
  assert.deepEqual(minutes(),[]);
  await select.selectOption('pre');
  await page.waitForFunction(()=>document.querySelector('select[aria-label=复权方式]')?.value==='pre');
  await button('分时').click();
  await page.getByText(/原始价格/).waitFor();
  assert.equal(await select.count(),0);
  await page.waitForFunction(()=>document.querySelector('.stock-intraday-readout')?.textContent.includes('09:32'));
  assert.match(await page.locator('.stock-intraday-readout').innerText(),/均价\s*—/);
  assert.deepEqual(minutes(),[to]);
  mock.singleError=day=>day===dates[3]?[504]:undefined;
  await button('五日分时').click();
  const retry=button('重试 '+dates[3]);
  await page.waitForFunction(()=>document.querySelectorAll('[data-session]').length===5 &&
    document.querySelectorAll('.quote-intraday-status button:enabled').length===1);
  assert.deepEqual(minutes(),[to,dates[3],dates[1],dates[0]]);
  assert.ok(calls.some(c=>c.path.endsWith('/intraday-sessions') && c.to===to));
  assert.deepEqual(await page.locator('[data-session]').evaluateAll(es=>es.map(el=>el.dataset.session)),dates);
  assert.match(await page.locator('.quote-intraday-status').innerText(),/无数据.*停牌.*请求超时.*有缺口/s);
  assert.equal(await page.locator('[data-line=price]').last().evaluate(el=>el.getAttribute('d').split('M').length-1),2);
  assert.ok(await page.locator('[data-session] text').evaluateAll(es=>es.every(el=>{
    const r=el.getBoundingClientRect();
    return r.left>=0 && r.right<=innerWidth;
  })));
  const plot=page.locator('.stock-intraday-plot');
  const selected=page.locator('.stock-intraday-readout');
  async function moveTo(dayIndex, slot) {
    await plot.evaluate((el, [dayIndex,slot])=>{
      const r=el.getBoundingClientRect();
      const x=el.querySelectorAll('[data-session] text')[0].getBBox();
      const width=(x.x+x.width/2)*2;
      el.dispatchEvent(new PointerEvent('pointerdown',{
        clientX:r.left+(dayIndex+slot/260)*width, clientY:r.top+45, pointerType:'touch', bubbles:true,
      }));
    },[dayIndex,slot]);
  }
  await moveTo(0,15);
  await selected.filter({hasText:'2025-03-24 09:30'}).waitFor();
  assert.match(await selected.innerText(), /均价\s*12.00/);
  await moveTo(2,15);
  await selected.filter({hasText:'2025-03-27'}).waitFor();
  assert.match(await selected.innerText(), /价格\s*—/);
  await moveTo(4,16);
  await selected.filter({hasText:'2025-03-31'}).waitFor();
  assert.match(await selected.innerText(), /价格\s*—/);
  await moveTo(4,15);
  await selected.filter({hasText:'2025-03-31 09:30'}).waitFor();
  assert.match(await selected.innerText(), /均价\s*12.00/);
  if (process.env.SHOTS) await page.screenshot({path:process.env.SHOTS+'/qlq-five-minute.png'});
  await plot.press('ArrowRight');
  await selected.filter({hasText:'2025-03-31 09:32'}).waitFor();
  await plot.press('Home');
  await selected.filter({hasText:'2025-03-24 09:30'}).waitFor();
  mock.singleError=undefined;
  await retry.click();
  await retry.waitFor({state:'detached'});
  assert.deepEqual(minutes(),[to,dates[3],dates[1],dates[0],dates[3]]);
  await button('返回日 K').click();
  await page.waitForSelector('.ql-board');
  assert.equal(await select.inputValue(),'pre');
  await button('五日分时').click();
  await page.waitForFunction(()=>document.querySelectorAll('[data-session]').length===5 &&
    !/等待中|加载中/.test(document.querySelector('.quote-intraday-status').textContent));
  assert.equal(minutes().length,5);
});
test('3.4 403, 429, missing calendar and timeout have independent recovery controls', async t=>{
  const {page,button,mock,minutes}=await fixture(t);
  mock.calendarError=[503,'CALENDAR_UNAVAILABLE'];
  await button('五日分时').click();
  await page.getByText(/交易日历不可用/).waitFor();
  assert.deepEqual(minutes(),[]);
  mock.calendarError=undefined;
  for (const [failure,message,retry] of [[[403],'权限不足',false],[[429,'CHART_BUDGET_EXHAUSTED'],'额度耗尽',false],
    [[429,'CHART_RATE_LIMITED'],'临时限流',true],[[429],'查询受限',true]]) {
    await button('返回日 K').click();
    mock.singleError=()=>failure;
    const before=minutes().length;
    await button('五日分时').click();
    await page.locator('[data-date="'+to+'"]',{hasText:message}).waitFor();
    assert.equal(minutes().length,before+1);
    assert.equal(await button('重试 '+to).count(),Number(retry));
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    assert.equal(minutes().length,before+1);
  }
});
test('2.4 pending raw day cannot displace later post-adjusted month and stock change drops the old chart', async t=>{
  const gate=Promise.withResolvers();
  t.after(()=>gate.resolve());
  const {page,button,select,mock,calls}=await fixture(t,{holdDaily:gate.promise});
  await button('月 K').click();
  await select.selectOption('post');
  await page.waitForFunction(()=>document.querySelector('.ql-board strong')?.textContent.includes('12.00'));
  gate.resolve();
  assert.ok(calls.some(c=>c.path.endsWith('/history')));
  assert.equal(await button('月 K').getAttribute('aria-pressed'),'true');
  mock.seriesError=[403];
  await button('下一只').click();
  await page.getByText(/无权查看该行情/).waitFor();
  assert.match(page.url(),/000002\?date=2025-03-31/);
  assert.equal(await page.locator('.ql-board').count(),0);
  assert.equal(await select.inputValue(),'post');
  assert.equal(await button('月 K').getAttribute('aria-pressed'),'true');
});
test('2.4 continuation carries fixed basis, conflict never merges, retry only reads the same earlier page', async t=>{
  const {page,button,select,mock,calls}=await fixture(t,{paged:true,olderVersion:'124'});
  await select.selectOption('pre');
  await page.waitForFunction(()=>document.querySelector('select[aria-label=复权方式]')?.value==='pre');
  await button('周 K').click();
  await page.waitForSelector('.stock-quote-footer button');
  const footer=page.locator('.stock-quote-footer');
  assert.match(await footer.innerText(),/不一致/);
  assert.match(await page.locator('.ql-board strong').innerText(),/9\.00/);
  mock.olderVersion='123';
  await button('重试加载更早行情').click();
  await page.locator('.stock-quote-footer button').first().waitFor({state:'detached'});
  const requests=calls.filter(c=>c.period==='week');
  assert.equal(requests.length,3);
  const [,first,second]=requests;
  assert.deepEqual(first,second);
  assert.equal(first.version,'123');
  assert.equal(first.to,to);
  assert.equal(first.effective_to,to);
  assert.equal(first.anchor_date,to);
  assert.equal(first.before,'2025-02-03');
});
test('3.4 selected historical day, separate five-day upper bound, switch during a pending minute',async t=>{
  const gate=Promise.withResolvers();
  t.after(()=>gate.resolve());
  const {page,button,select,mock,calls,minutes}=await fixture(t);
  await select.selectOption('pre');
  await page.waitForFunction(()=>document.querySelector('select[aria-label=复权方式]')?.value==='pre');
  const plot=page.locator('.stock-chart-plot');
  const board=page.locator('.ql-board strong');
  await plot.tap({position:{x:45,y:100}});
  await page.waitForFunction(()=>!document.querySelector('.ql-board strong').textContent.includes('2025-03-31'));
  const selected=(await board.innerText()).slice(0,10);
  await button('分时').click();
  await page.locator('.stock-intraday-readout',{hasText:'09:32'}).waitFor();
  assert.deepEqual(minutes(),[selected]);
  await button('返回日 K').click();
  assert.equal((await board.innerText()).slice(0,10),selected);
  mock.holdMinute=gate.promise;
  const pending=page.waitForRequest('**/quotes/000001/intraday?date='+to);
  await button('五日分时').click();
  await pending;
  await button('下一只').click();
  await page.waitForFunction(()=>document.querySelector('.stock-intraday-readout')?.textContent.includes('22.00') &&
    !/等待中|加载中/.test(document.querySelector('.quote-intraday-status').textContent));
  gate.resolve();
  assert.equal(await button('五日分时').getAttribute('aria-pressed'),'true');
  const calendars=calls.filter(c=>c.path.endsWith('intraday-sessions'));
  assert.deepEqual(calendars.map(c=>c.to),[to,to]);
  assert.equal(calls.filter(c=>c.path.endsWith('000001/intraday')).length,2);
  assert.equal(calls.filter(c=>c.path.endsWith('000002/intraday')).length,4);
  assert.doesNotMatch(await page.locator('.stock-intraday-readout').innerText(),/11\.00/);
});
