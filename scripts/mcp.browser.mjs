import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'vite'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright')
test('login return, mobile scopes, keyboard approval and refusal',async t=>{
 const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'})
 await server.listen()
 t.after(()=>server.close())
 const browser=await chromium.launch()
 t.after(()=>browser.close())
 const p=await browser.newPage({baseURL:server.resolvedUrls.local[0],viewport:{width:360,height:800}})
 p.setDefaultTimeout(8000)
 const decisions=[]
 await p.route('**/api/v1/**', async r=>{
 const req=r.request()
 let data={}
 if(req.url().includes('/mcp/consents/')){
 data={client_id:'example-client',account_hint:'***71',redirect_uri:'https://client.example/callback',scopes:['research:guide','strategy:write','backtest:run'],expires_at:new Date(Date.now()+600000).toISOString()}
 if(req.method()==='POST'){
 decisions.push(req.postDataJSON())
 data={redirect_uri:'https://client.example/callback?state=ok'}
 }
 }
 await r.fulfill({json:{code:0,data}})
 })
 await p.route('https://client.example/**',r=>r.fulfill({body:'done'}))
 await p.goto('/mcp/authorize/test')
 await p.waitForURL(/\/login\?next=/)
 assert.equal(new URL(p.url()).searchParams.get('next'),'/mcp/authorize/test')
 await p.addInitScript(()=>localStorage.setItem('quantlab-auth',JSON.stringify({state:{accessToken:'fixture',userId:71,isAuthenticated:true},version:0})))
 for(const approve of [true,false]){
 await p.goto('/mcp/authorize/test')
 await p.getByText('example-client').waitFor()
 assert.equal(await p.getByText('提交回测任务，消耗任务额度').count(),1)
 assert.ok(await p.getByRole('checkbox',{name:'资料与校验'}).isChecked())
 const run=p.getByRole('checkbox',{name:'回测执行'})
 assert.ok(!await run.isChecked())
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 if(approve){
 await p.getByRole('checkbox',{name:'策略写入'}).check()
 assert.equal(await p.getByText(/在客户端对话框/).count(),1)
 await run.focus();await p.keyboard.press('Space');await p.getByRole('spinbutton',{name:'任务上限'}).fill('2')}
 const button=p.getByRole('button',{name:approve?'同意授权':'拒绝授权'})
 await button.focus();await p.keyboard.press('Enter')
 await p.waitForURL('https://client.example/**')
 assert.equal(decisions.at(-1).approve,approve)
 assert.equal(decisions.at(-1).confirmation_version,approve?1:0)
 if(approve)assert.equal(decisions.at(-1).tasks,2)
 }
})

test('settings isolates clients and supports recovery and audit lookup',async t=>{
 const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'})
 await server.listen()
 t.after(()=>server.close())
 const browser=await chromium.launch()
 t.after(()=>browser.close())
 const p=await browser.newPage({baseURL:server.resolvedUrls.local[0],viewport:{width:360,height:800}})
 p.setDefaultTimeout(5000)
 await p.addInitScript(()=>localStorage.setItem('quantlab-auth',JSON.stringify({state:{accessToken:'fixture',userId:71,isAuthenticated:true},version:0})))
 let revoked=false,fail=true,usage=5
 await p.route('**/api/v1/**',async r=>{
 const url=new URL(r.request().url())
 let data={}
 if(url.pathname.endsWith('/users/71')) data={user:{id:71,username:'Test',status:1}}
 if(url.pathname.endsWith('/mcp/quota')) {
   if(usage<0)return r.fulfill({status:503})
   data={limit:20,used:usage,remaining:20-usage,source:'default'}
 }
 if(url.pathname.endsWith('/mcp/grants')){
 if(fail){fail=false;return r.fulfill({status:503})}
 data={items:['alice','bob'].map(id=>({client_id:id,grant_id:id,revoked:revoked&&id==='alice',task_limit:3,expires_at:'2035-01-01T00:00:00Z',scopes:['research:guide']}))}
 }
 if(url.pathname.endsWith('/mcp/grants/alice/revoke')){
 assert.equal(r.request().method(),'POST')
 revoked=true;data={revoked:true}
 }
 if(url.pathname.endsWith('/mcp/audit')) data={items:url.searchParams.get('filter')==='abc'?[{request_id:'abc',client_id:'bob',action:'formula_check',outcome:'ok',usage_delta:0,occurred_at:'2026-12-15T00:00:00Z'}]:[]}
 if(url.pathname.endsWith('/mcp/audit') && url.searchParams.get('filter')==='quota'){
   data={items:['consumed','refunded','released'].map((outcome,i)=>({
     request_id:outcome,client_id:'bob',action:'backtest_run',outcome,
     usage_delta:[1,-1,0][i],occurred_at:'2026-12-15T00:00:00Z'
   }))}
 }
 await r.fulfill({json:{code:0,data}})
 })
 await p.goto('/settings/mcp')
 await p.waitForURL('**/settings?tab=mcp')
 await p.getByRole('tab',{name:/MCP/}).waitFor()
 await p.getByRole('tab',{name:/个人资料/}).waitFor()
 const meter=p.getByRole('region',{name:'今日 MCP 回测额度'})
 await meter.waitFor()
 for(const n of ['20','5','15']) assert.equal(await meter.getByText(n,{exact:true}).count(),1)
 assert.equal(await p.getByLabel('注册邮箱').count(),0)
 usage=19
 await meter.getByLabel('刷新额度').click()
 await meter.getByText(/剩余额度不足/).waitFor()
 usage=20
 await meter.getByLabel('刷新额度').click()
 await meter.getByText(/今日额度已用尽/).waitFor()
 usage=-1
 await meter.getByLabel('刷新额度').click()
 await meter.getByText(/额度暂不可用/).waitFor()
 assert.equal(await meter.getByText('0',{exact:true}).count(),0)
 await p.getByRole('button',{name:'重新加载'}).click()
 await p.getByRole('button',{name:'撤销 alice'}).waitFor()
 assert.equal(await p.getByText('资料与校验',{exact:true}).count(),2)
 assert.notEqual(await p.locator('main').evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)')
 await p.getByRole('button',{name:'撤销 alice'}).click()
 await p.getByText(/已提交的回测/).waitFor()
 await p.getByRole('button',{name:'确认撤销'}).click()
 await p.getByText('已撤销').waitFor()
 assert.equal(revoked,true)
 assert.ok(await p.getByRole('button',{name:'撤销 bob'}).isEnabled())
 assert.equal(await p.getByPlaceholder('操作号、请求号或工具名').count(),1)
 await p.getByPlaceholder('操作号、请求号或工具名').fill('abc')
 await p.keyboard.press('Enter')
 await p.getByText('校验公式').waitFor()
 await p.getByText('技术详情').click()
 await p.getByText('formula_check').waitFor()
 await p.getByPlaceholder('操作号、请求号或工具名').fill('quota')
 await p.keyboard.press('Enter')
 for(const label of ['已扣额','消耗 1 次额度','已返还','返还 1 次额度','已释放']){
   await p.locator('.qa-event').getByText(label,{exact:true}).waitFor()
 }
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
})

test('save needs an explicit decision and immutable version review preserves drafts',async t=>{
 const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'})
 await server.listen()
 t.after(()=>server.close())
 const browser=await chromium.launch()
 t.after(()=>browser.close())
 const p=await browser.newPage({baseURL:server.resolvedUrls.local[0],viewport:{width:360,height:800}})
 p.setDefaultTimeout(5000)
 const posts=[]
 const preview={draft:{title:'示范',formula_text:'CLOSE > 5'},target:{mode:'copy',source_strategy_id:'8',source_version_id:'9',expected_current_id:'10'},sources:{selection:'user',ranking:'default',buy:'user',sell:'user',position:'user',rebalance:'disabled',risk:'disabled'},diff:[{field:'formula_text',before:'CLOSE > 4',after:'CLOSE > 5'}]}
 await p.route('**/api/v1/**',async r=>{
 const req=r.request(),path=new URL(req.url()).pathname
 let data={}
 if(path.includes('/mcp/intents/')){
 data={client_id:'test-writer',digest:'summary',state:'awaiting_confirmation',expires_at:new Date(Date.now()+60000).toISOString(),preview_json:JSON.stringify(preview)}
 if(req.method()==='POST'){
 posts.push(req.postDataJSON())
 data.state='rejected'
 data.reason=posts.at(-1).approve?'BASE_CHANGED':'DECLINED'
 }
 }
 if(path.endsWith('/strategies/versions/91'))data={version:{id:91,strategy_id:81,can_view_formula:true,formula_text:'CLOSE > 5'}}
 await r.fulfill({json:{code:0,data}})
 })
 await p.goto('/mcp/confirm/test')
 await p.waitForURL(/\/login\?next=/)
 assert.equal(new URL(p.url()).searchParams.get('next'),'/mcp/confirm/test')
 await p.addInitScript(()=>localStorage.setItem('quantlab-auth',JSON.stringify({state:{accessToken:'fixture',userId:71,isAuthenticated:true},version:0})))
 for(const approve of [false,true]){
 await p.goto('/mcp/confirm/test')
 await p.getByText(/test-writer/).waitFor()
 await p.getByText(/CLOSE > 4/).first().waitFor()
 assert.equal(await p.getByText('1 项变更').count(),1)
 assert.ok(await p.getByText('新值 CLOSE > 5',{exact:true}).isVisible())
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 const button=p.getByRole('button',{name:approve?'确认保存':'拒绝保存'})
 await button.evaluate(el=>{el.click();el.click()})
 await p.getByText(approve?/版本已变化/:/已拒绝/).waitFor()
 assert.deepEqual(posts.at(-1),{approve,digest:'summary'})
 }
 assert.equal(posts.length,2)
 await p.evaluate(async()=>{
 const {putDraft}=await import('/src/features/research/editor/draftDb.ts')
 await putDraft({userId:71,draftId:'draft-81',strategyId:81,revision:0,epoch:0,fields:{title:'unsaved'}})
 })
 await p.goto('/strategies/81/edit?version_id=91')
 await p.getByText(/CLOSE > 5/).first().waitFor()
 assert.equal(await p.locator('textarea').count(),0)
 assert.equal(await p.evaluate(async()=>{const {listDrafts}=await import('/src/features/research/editor/draftDb.ts');return (await listDrafts(71))[0].fields.title}),'unsaved')
})
test('MCP task link distinguishes dispatch from completion',async t=>{
 const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'})
 await server.listen()
 t.after(()=>server.close())
 const browser=await chromium.launch()
 t.after(()=>browser.close())
 const p=await browser.newPage({baseURL:server.resolvedUrls.local[0]})
 p.setDefaultTimeout(5000)
 await p.addInitScript(()=>localStorage.setItem('quantlab-auth',JSON.stringify({state:{accessToken:'fixture',userId:71,isAuthenticated:true},version:0})))
 let status='CREATED'
 await p.route('**/api/v1/**',r=>r.fulfill({json:{code:0,data:{job:{mcp_charged:true,quota_status:status==='CREATED'?'held':'released',scheduling:{stage:'QUEUED',queue_position:1},id:21,version_id:15,strategy_id:8,status,formula_profile:'tdx_daily_v1'},config:{}}}}))
 await p.goto('/backtests/21?source=mcp')
 await p.getByText(/排队第 1 位.*排队中/).first().waitFor()
 await p.getByText('已预占 1 次回测额度',{exact:true}).waitFor()
 status='FAILED'
 await p.getByText('FAILED',{exact:true}).first().waitFor()
 await p.getByText('预占额度已释放，本次未扣额',{exact:true}).waitFor()
})
test('historical report gaps never render placeholder zeros as results',async t=>{
 const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'})
 await server.listen()
 t.after(()=>server.close())
 const browser=await chromium.launch()
 t.after(()=>browser.close())
 const p=await browser.newPage({baseURL:server.resolvedUrls.local[0]})
 p.setDefaultTimeout(5000)
 await p.addInitScript(()=>localStorage.setItem('quantlab-auth',JSON.stringify({state:{accessToken:'fixture',userId:71,isAuthenticated:true},version:0})))
 await p.route('**/api/v1/**',r=>r.fulfill({json:{code:0,data:{job:{id:21,version_id:15,strategy_id:8,status:'COMPLETED',formula_profile:'tdx_daily_v1'},config:{},has_report:false,report:{job_id:21,annual_return:0},items:[]}}}))
 await p.goto('/backtests/21')
 await p.getByText(/报告数据不可用/).first().waitFor()
 assert.equal(await p.getByText('线性年化收益率',{exact:true}).count(),0)
})
test('public MCP guide, verified download and version rollback',async t=>{
 const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'})
 await server.listen()
 t.after(()=>server.close())
 const browser=await chromium.launch()
 t.after(()=>browser.close())
 const p=await browser.newPage({baseURL:server.resolvedUrls.local[0],viewport:{width:360,height:800}})
 p.setDefaultTimeout(4500)
 await p.goto('/mcp')
 await p.getByRole('heading',{name:'接入 QuantLab MCP'}).waitFor()
 await p.getByText(/backtest_report/).first().waitFor()
 assert.ok(await p.getByText(/不支持.*网页确认/).count())
 assert.equal(await p.getByRole('link',{name:/下载 .*ZIP/}).count(),6)
 const link=p.getByRole('link',{name:'下载 整包 ZIP'})
 await link.focus()
 const [download]=await Promise.all([p.waitForEvent('download'),p.keyboard.press('Enter')])
 const {readFileSync}=await import('node:fs')
 const {createHash}=await import('node:crypto')
 const digest=createHash('sha256').update(readFileSync(await download.path())).digest('hex')
 await p.getByText(digest,{exact:true}).waitFor()
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 const version=await p.getByLabel('发行版本').inputValue()
 await p.route('**/skills/releases.json',r=>r.fulfill({json:{current:version,versions:[version,'0.9.0']}}))
 await p.route('**/skills/0.9.0/manifest.json',async r=>{
  const data=await (await p.request.get('/skills/'+version+'/manifest.json')).json()
  await r.fulfill({json:{...data,version:'0.9.0'}})
 })
 await p.reload()
 await p.getByLabel('发行版本').selectOption('0.9.0')
 await p.getByText(/正在查看历史版本/).waitFor()
 await p.locator('a[href^="/skills/0.9.0/"][download]').first().waitFor()
 await p.route('**/skills/0.9.0/manifest.json',async r=>{
  const data=await (await p.request.get('/skills/'+version+'/manifest.json')).json()
  data.packages[0].file='../untrusted.zip'
  await r.fulfill({json:{...data,version:'0.9.0'}})
 })
 await p.reload()
 await p.getByLabel('发行版本').selectOption('0.9.0')
 await p.getByRole('alert').filter({hasText:/清单不可用/}).waitFor()
 assert.equal(await p.locator('a[download]').count(),0)
 await p.route('**/skills/releases.json',r=>r.fulfill({status:404}))
 await p.reload()
 await p.getByRole('alert').filter({hasText:/清单不可用/}).waitFor()
 await p.getByText(/backtest_report/).first().waitFor()
 assert.ok(await p.getByText(/不支持.*网页确认/).count())
})
test('skill switch leaves the tools guide usable',async t=>{
 const server=await createServer({define:{'import.meta.env.VITE_SKILLS_RELEASE':'"false"'},server:{host:'127.0.0.1',port:0},logLevel:'error'})
 await server.listen()
 t.after(()=>server.close())
 const browser=await chromium.launch()
 t.after(()=>browser.close())
 const p=await browser.newPage({baseURL:server.resolvedUrls.local[0]})
 const requests=[]
 p.on('request',req=>{if(req.url().includes('/skills/')) requests.push(req.url())})
 await p.goto('/mcp')
 await p.getByText(/backtest_report/).first().waitFor({timeout:5000})
 assert.equal(await p.locator('#downloads').count(),0)
 assert.deepEqual(requests,[])
})

test('admin finds a quota by email and confirms reset on mobile',async t=>{
 const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'})
 await server.listen()
 t.after(()=>server.close())
 const browser=await chromium.launch()
 t.after(()=>browser.close())
 const p=await browser.newPage({baseURL:server.resolvedUrls.local[0],viewport:{width:360,height:800}})
 p.setDefaultTimeout(5000)
 await p.addInitScript(()=>localStorage.setItem('quantlab-auth',JSON.stringify({state:{accessToken:'fixture',userId:71,isAuthenticated:true},version:0})))
 const writes=[]
 let admin=true
 await p.route('**/api/v1/**',async r=>{
 const req=r.request(),url=new URL(req.url())
 let data={items:[]}
 if(url.pathname.endsWith('/quota-admin')) data={enabled:admin}
 if(url.pathname.includes('/quota-admin/')){
 assert.equal(req.method(),'POST')
 assert(!url.search)
 assert.equal(req.postDataJSON().email,'test@example.com')
 if(url.pathname.endsWith('/update')) writes.push(req.postDataJSON())
 data={id:'9223372036854775806',limit:writes.length?20:45,used:8,remaining:writes.length?12:37,source:writes.length?'default':'custom',version:'4',hint:'t***@example.com'}
 }
 await r.fulfill({json:{code:0,data}})
 })
 await p.goto('/admin')
 await p.locator('nav').getByRole('link',{name:/MCP 回测额度/}).click()
 await p.waitForURL('**/admin/mcp')
 await p.getByLabel('注册邮箱').fill('Test@example.com')
 await p.getByRole('button',{name:'查询账号'}).click()
 await p.getByText('t***@example.com',{exact:false}).first().waitFor()
 await p.getByLabel('调整原因').fill('恢复标准额度')
 await p.getByRole('button',{name:'恢复默认'}).click()
 assert.equal(writes.length,0)
 await p.getByRole('button',{name:'确认调整'}).click()
 await p.getByText('额度已更新').waitFor()
 assert.equal(writes.length,1)
 assert.equal(writes[0].id,'9223372036854775806')
 assert.equal(writes[0].mode,'reset')
 assert.equal(writes[0].version,'4')
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth))
 admin=false
 await p.reload()
 await p.getByText('无权访问管理后台').waitFor()
 await p.goto('/admin')
 await p.getByText('无权访问管理后台').waitFor()
 assert.equal(await p.getByLabel('注册邮箱').count(),0)
})
