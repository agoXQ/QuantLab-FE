import assert from 'node:assert/strict';
import test from 'node:test';
const {chromium} = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const baseURL = process.env.QUANTLAB_BROWSER_URL || 'http://127.0.0.1:5173';
const friday = '2025-01-03';
const screen = '/formulas/screener';
for (const width of [1440,390]) test('screening calendar and execution date '+width, async () => {
  const browser = await chromium.launch({channel:process.env.PLAYWRIGHT_CHROME_CHANNEL || undefined});
  try {
    const page = await browser.newPage({baseURL, viewport:{width,height:940},timezoneId:'America/Los_Angeles'});
    await page.clock.setFixedTime(new Date('2025-01-04T17:00:00Z'));
    page.setDefaultTimeout(7000);
    await page.addInitScript(()=>localStorage.setItem('quantlab-auth', JSON.stringify({
      state:{accessToken:'fixture',refreshToken:'fixture',userId:71,isAuthenticated:true},version:0
    })));
    const requests=[];
    let fail=false;
    await page.route('**/api/v1/**', async route=>{
      const req=route.request();
      const path=new URL(req.url()).pathname;
      let data={items:[]};
      if(path.endsWith('/markets/calendar')){
        if(fail) return route.fulfill({status:503,json:{error:'unavailable'}});
        data.items=[{trade_date:friday,is_open:true},{tradeDate:'2025-01-02',isOpen:true},
          {trade_date:'2025-01-01',is_open:false},{trade_date:'2025-01-06',is_open:true}];
      }
      if(path.endsWith('/formulas/screen')){
        const body=req.postDataJSON();
        requests.push(body.as_of_date);
        data={plan_type:'FILTER',formula_profile:body.formula_profile,universe_size:1,
          items:[{stock_code:'600001.SH',stock_name:'样本证券',exchange:'SSE',selected:true}]};
      }
      await route.fulfill({json:{code:0,data}});
    });
    await page.goto(screen);
    const date=page.getByLabel('选股交易日',{exact:true});
    const run=page.getByLabel('开始选股',{exact:true});
    await date.waitFor();
    await page.waitForFunction(()=>document.querySelector('input[aria-label="选股交易日"]')?.value);
    assert.equal(await date.inputValue(),friday);
    await date.click();
    for(const day of ['01','04','05','06']){
      assert.match(await page.locator('td[title="2025-01-'+day+'"]').first().getAttribute('class'),/disabled/);
    }
    await date.press('Escape');
    await run.click();
    if(width===390) await page.getByText('更多信息',{exact:true}).first().click();
    const quote=page.getByRole('link',{name:'查看行情'}).first();
    await quote.waitFor({state:'attached'});
    assert.deepEqual(requests,[friday]);
    await date.click();
    await page.locator('td[title="2025-01-02"]').first().click();
    assert.equal(await date.inputValue(),'2025-01-02');
    if(width===390 && !await quote.isVisible()) await page.getByText('更多信息',{exact:true}).first().click();
    const href=await quote.getAttribute('href');
    assert.equal(new URL(href,baseURL).searchParams.get('date'),friday);
    const request=page.waitForRequest(r=>r.url().includes('/quotes/'));
    await quote.click();
    assert.equal(new URL((await request).url()).searchParams.get('date'),friday);
    await page.goto(screen+'?date=2025-01-04');
    await page.getByText('请选择有效交易日',{exact:true}).first().waitFor();
    assert.equal(await date.inputValue(),'');
    assert.ok(await run.isDisabled());
    fail=true;
    await page.goto(screen+'?date=2025-01-02');
    const retry=page.getByRole('button',{name:'重试日历'});
    await retry.waitFor();
    assert.ok(await run.isDisabled());
    fail=false;
    await retry.click();
    await page.waitForFunction(()=>document.querySelector('input[aria-label="选股交易日"]')?.value==='2025-01-02');
    await date.click();
    await page.locator('.ant-picker-header-prev-btn').first().click();
    await date.press('Escape');
    assert.equal(await date.inputValue(),'2025-01-02');
    await date.fill('2025-01-04');
    await date.press('Enter');
    assert.ok(await run.isDisabled());
    assert.deepEqual(requests,[friday]);
    await page.clock.setFixedTime(new Date('2025-01-05T17:00:00Z'));
    await page.goto(screen);
    await page.waitForFunction(()=>document.querySelector('input[aria-label="选股交易日"]')?.value==='2025-01-06');
    await page.route('**/formulas/screen',route=>route.fulfill({status:400,json:{reason:'INVALID_SCREEN_DATE',error:'日期失效'}}));
    await run.click();
    await page.getByText('请选择有效交易日',{exact:true}).first().waitFor();
    assert.equal(await date.inputValue(),'');
    assert.ok(await run.isDisabled());
  } finally {await browser.close();}
});
